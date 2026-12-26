"""The rules that a migration follows, read from its source; nothing is imported or run.

A migration runs while the release before it still answers people. So `upgrade()` may take no lock
that blocks them and take away nothing that this release reads. The rules:

- `phase`: the file says `phase = "expand"` (adds) or `"contract"` (removes, in a later release).
- `plain-index`: an index, a unique or a primary key on a table that is already there blocks its
  writes while it is built. Build the index concurrently; add a key with USING INDEX.
- `index-in-transaction`: Postgres refuses a concurrent build outside of
  `with op.get_context().autocommit_block():`.
- `type-change`: rewrites the table under a lock. Add a column, copy, switch, remove the old one.
- `not-null`: a new column without a server default fails on every row that is there; setting it on
  an old column breaks a release that still leaves it empty, so that waits for "contract".
- `contract-in-expand`: drops and renames wait until no running release reads the old name.
- `downgrade`: it is written, or `forward_fix = "..."` says what to do instead.
- `heads`: one newest revision. The second of two that share a parent is put behind the first.
- `env`: `env.py` sets a `lock_timeout` and one transaction for each migration.
- `unreadable`: no `upgrade()`, or operations this cannot read (`batch_alter_table`).

SQL is read from a string, an f-string and `text(...)`. SQL that a function of yours returns, and
calls outside of `upgrade()`, are not seen. A line may be let through, with its reason:

    op.alter_column("t", "c", type_=sa.Text())  # migration-lint: allow type-change -- no rewrite
"""

import ast
import re
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Final

WAIVER: Final = re.compile(r"#\s*migration-lint:\s*allow\s+([a-z-]+)\s+--\s*\S")
SQL_INDEX: Final = re.compile(
    r"\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?P<concurrently>CONCURRENTLY\s+)?"
    r"(?:IF\s+NOT\s+EXISTS\s+)?\S+\s+ON\s+(?:ONLY\s+)?(?P<table>[\w.\"]+)",
    re.IGNORECASE,
)
SQL_KEY: Final = re.compile(
    r"\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?P<table>[\w.\"]+)\s+"
    r"ADD\s+(?:CONSTRAINT\s+\S+\s+)?(?:UNIQUE|PRIMARY\s+KEY)\b(?!\s+USING\s+INDEX\b)",
    re.IGNORECASE,
)
SQL_TYPE: Final = re.compile(
    r"\bALTER\s+(?:COLUMN\s+)?(?!TABLE\b)\S+\s+(?:SET\s+DATA\s+)?TYPE\b", re.IGNORECASE
)
SQL_NOT_NULL: Final = re.compile(r"\bSET\s+NOT\s+NULL\b", re.IGNORECASE)
SQL_CONTRACT: Final = re.compile(
    r"\bDROP\s+(?:TABLE|COLUMN|INDEX|VIEW|TYPE|SCHEMA)\b|\bRENAME\s+(?:COLUMN\s+|TO\b)",
    re.IGNORECASE,
)
KEY_OPS: Final = {"create_unique_constraint", "create_primary_key"}
CONTRACT_OPS: Final = {f"drop_{what}" for what in ("table", "column", "index", "constraint")}


@dataclass(frozen=True, slots=True)
class Problem:
    """A broken rule at a line of a file."""

    path: Path
    line: int
    rule: str
    message: str


def text_of(node: ast.AST | None) -> str | None:
    """A string or an f-string; what is filled in stands for a table that is already there."""
    if isinstance(node, ast.Constant):
        return node.value if isinstance(node.value, str) else None
    if isinstance(node, ast.JoinedStr):
        return "".join(text_of(part) or "__filled_in__" for part in node.values)
    if isinstance(node, ast.Call) and node.args and ast.unparse(node.func).endswith("text"):
        return text_of(node.args[0])
    return None


def argument(call: ast.Call, name: str, position: int | None = None) -> ast.expr | None:
    if position is not None and len(call.args) > position:
        return call.args[position]
    return next((k.value for k in call.keywords if k.arg == name), None)


def is_literal(node: ast.expr | None, value: bool) -> bool:
    return isinstance(node, ast.Constant) and node.value is value


def strings(tree: ast.Module, name: str) -> list[str] | None:
    """The strings in what the module sets `name` to, or None when it does not set it."""
    for node in tree.body:
        if isinstance(node, ast.Assign):
            targets, value = node.targets, node.value
        elif isinstance(node, ast.AnnAssign) and node.value is not None:
            targets, value = [node.target], node.value
        else:
            continue
        if any(isinstance(t, ast.Name) and t.id == name for t in targets):
            return [text for part in ast.walk(value) if (text := text_of(part))]
    return None


def function(tree: ast.Module, name: str) -> ast.FunctionDef | None:
    return next((n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == name), None)


class Upgrade:
    """What one `upgrade()` does, as (line, rule, message)."""

    def __init__(self, body: ast.FunctionDef, *, contract: bool) -> None:
        self.contract = contract
        self.calls: list[tuple[str, ast.Call]] = [
            (node.func.attr, node)
            for node in ast.walk(body)
            if isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and ast.unparse(node.func.value) == "op"
        ]
        self.created = {
            text_of(argument(call, "table_name", 0))
            for name, call in self.calls
            if name == "create_table"
        }
        self.outside_transaction = {
            line
            for node in ast.walk(body)
            if isinstance(node, ast.With)
            and any("autocommit_block" in ast.unparse(i.context_expr) for i in node.items)
            for line in range(node.lineno, (node.end_lineno or node.lineno) + 1)
        }

    def problems(self) -> Iterator[tuple[ast.Call, str, str]]:
        for name, call in self.calls:
            for rule, message in self.of_call(name, call):
                yield call, rule, message

    def of_call(self, name: str, call: ast.Call) -> Iterator[tuple[str, str]]:
        if name == "create_index":
            concurrently = is_literal(argument(call, "postgresql_concurrently"), value=True)
            yield from self.index(call, text_of(argument(call, "table_name", 1)), concurrently)
        elif name in KEY_OPS:
            yield from self.key(text_of(argument(call, "table_name", 1)))
        elif name == "add_column":
            column = argument(call, "column", 1)
            if (
                text_of(argument(call, "table_name", 0)) not in self.created
                and isinstance(column, ast.Call)
                and is_literal(argument(column, "nullable"), value=False)
                and argument(column, "server_default") is None
            ):
                yield "not-null", "a new column that is never empty needs a server_default"
        elif name == "alter_column":
            if argument(call, "type_") is not None:
                yield "type-change", "a new type rewrites the table"
            if is_literal(argument(call, "nullable"), value=False):
                yield from self.not_null()
            if argument(call, "new_column_name") is not None:
                yield from self.removal("a rename")
        elif name in CONTRACT_OPS or name == "rename_table":
            yield from self.removal(f"op.{name}")
        elif name == "batch_alter_table":
            yield "unreadable", "write the operations as op.<name>(...), so that they are checked"
        elif name == "execute":
            yield from self.of_sql(call, text_of(argument(call, "sqltext", 0)) or "")

    def of_sql(self, call: ast.Call, sql: str) -> Iterator[tuple[str, str]]:
        for found in SQL_INDEX.finditer(sql):
            yield from self.index(call, plain(found["table"]), bool(found["concurrently"]))
        for found in SQL_KEY.finditer(sql):
            yield from self.key(plain(found["table"]))
        if SQL_TYPE.search(sql):
            yield "type-change", "a new type rewrites the table"
        if SQL_NOT_NULL.search(sql):
            yield from self.not_null()
        if SQL_CONTRACT.search(sql):
            yield from self.removal("a drop or a rename")

    def index(
        self, call: ast.Call, table: str | None, concurrently: bool
    ) -> Iterator[tuple[str, str]]:
        if not concurrently and table not in self.created:
            yield "plain-index", f"{table} is already there: build its index concurrently"
        if concurrently and call.lineno not in self.outside_transaction:
            yield "index-in-transaction", "a concurrent build runs in an autocommit_block()"

    def key(self, table: str | None) -> Iterator[tuple[str, str]]:
        if table not in self.created:
            yield "plain-index", f"{table} is already there: add the key USING INDEX"

    def not_null(self) -> Iterator[tuple[str, str]]:
        if not self.contract:
            yield "not-null", "the running release may still leave the column empty"

    def removal(self, what: str) -> Iterator[tuple[str, str]]:
        if not self.contract:
            yield "contract-in-expand", f"{what} belongs in a contract migration, one release later"


def plain(table: str) -> str:
    return table.replace('"', "").split(".")[-1]


def lint_source(path: Path, source: str) -> list[Problem]:
    """The problems of one migration."""
    tree = ast.parse(source, filename=str(path))
    lines = source.splitlines()
    found: list[Problem] = []
    phase = strings(tree, "phase")
    if phase not in (["expand"], ["contract"]):
        found.append(Problem(path, 1, "phase", 'say phase = "expand" or phase = "contract"'))
    upgrade = function(tree, "upgrade")
    if upgrade is None:
        found.append(Problem(path, 1, "unreadable", "there is no upgrade()"))
    else:
        for call, rule, message in Upgrade(upgrade, contract=phase == ["contract"]).problems():
            own = lines[call.lineno - 1 : call.end_lineno]
            if rule not in {m[1] for line in own for m in WAIVER.finditer(line)}:
                found.append(Problem(path, call.lineno, rule, message))
    downgrade = function(tree, "downgrade")
    written = downgrade is not None and not all(
        isinstance(n, ast.Pass) or (isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant))
        for n in downgrade.body
    )
    if not written and not strings(tree, "forward_fix"):
        found.append(Problem(path, 1, "downgrade", "write it, or say in forward_fix what to do"))
    return found


def lint(backend: Path) -> tuple[int, list[Problem]]:
    """How many migrations there are below `apps/` and `libs/`, and what is wrong with them."""
    found: list[Problem] = []
    names: dict[str, str] = {}
    behind: set[str] = set()
    for path in (f for part in ("apps", "libs") for f in sorted((backend / part).rglob("*.py"))):
        source = path.read_text(encoding="utf-8")
        if path.name == "env.py" and "context.configure" in source:
            for word in ("lock_timeout", "transaction_per_migration=True"):
                if word not in source:
                    found.append(Problem(path, 1, "env", f"does not set {word}"))
        tree = ast.parse(source) if "down_revision" in source else None
        if tree is None or (before := strings(tree, "down_revision")) is None:
            continue
        found += lint_source(path, source)
        behind.update(before)
        for revision in strings(tree, "revision") or [path.stem]:
            if revision in names:
                found.append(Problem(path, 1, "heads", f"has the ID of {names[revision]}"))
            names[revision] = path.name
    if len(heads := [name for revision, name in names.items() if revision not in behind]) > 1:
        found.append(Problem(backend, 1, "heads", f"more than one: {', '.join(heads)}"))
    return len(names), found
