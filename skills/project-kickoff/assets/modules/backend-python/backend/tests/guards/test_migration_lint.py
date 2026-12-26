"""The migrations of this project keep the rules of `migration_lint`, and the lint sees a break."""

from pathlib import Path
from typing import Final

import pytest

from tests.guards.migration_lint import lint, lint_source

BACKEND: Final = Path(__file__).resolve().parents[2]
NEW_TABLE: Final = 'op.create_table("runs", sa.Column("id", sa.Integer()))\n'
CONCURRENT: Final = 'op.create_index("ix", "runs", ["a"], postgresql_concurrently=True)'


def migration(
    upgrade: str,
    *,
    phase: str = "expand",
    downgrade: str = "op.f()",
    at: str = "2",
    after: str = "1",
) -> str:
    body = "\n    ".join(upgrade.splitlines())
    return f"""
revision: Final = "{at}"
down_revision: Final[str | None] = {repr(after) if after else None}
phase: Final = "{phase}"
def upgrade() -> None:
    {body}
def downgrade() -> None:
    {downgrade}
"""


def rules(source: str) -> list[str]:
    return [problem.rule for problem in lint_source(Path("a.py"), source)]


def test_every_migration_keeps_the_rules() -> None:
    count, found = lint(BACKEND)
    if not count:
        pytest.skip("there is no migration yet")
    lines = [f"{p.path.relative_to(BACKEND)}:{p.line}: {p.rule}: {p.message}" for p in found]
    assert lines == []


@pytest.mark.parametrize(
    ("rule", "upgrade"),
    [
        ("plain-index", 'op.create_index("ix", "runs", ["a"])'),
        ("plain-index", 'op.execute("CREATE UNIQUE INDEX IF NOT EXISTS ix ON ONLY app.runs (a)")'),
        ("plain-index", 'op.execute(sa.text(f"CREATE INDEX ix ON {TABLE} (a)"))'),
        ("plain-index", 'op.create_unique_constraint("uq", "runs", ["a"])'),
        ("plain-index", 'op.execute("ALTER TABLE runs ADD CONSTRAINT uq UNIQUE (a)")'),
        ("index-in-transaction", CONCURRENT),
        ("index-in-transaction", 'op.execute("CREATE INDEX CONCURRENTLY ix ON runs (a)")'),
        ("type-change", 'op.alter_column("runs", "a", type_=sa.Text())'),
        ("type-change", 'op.execute("ALTER TABLE runs ALTER a SET DATA TYPE bigint")'),
        ("not-null", 'op.add_column("runs", sa.Column("a", sa.Text(), nullable=False))'),
        ("not-null", 'op.alter_column("runs", "a", nullable=False)'),
        ("not-null", 'op.execute("ALTER TABLE runs ALTER COLUMN a SET NOT NULL")'),
        ("contract-in-expand", 'op.drop_column("runs", "a")'),
        ("contract-in-expand", 'op.alter_column("runs", "a", new_column_name="b")'),
        ("contract-in-expand", 'op.execute("ALTER TABLE runs RENAME TO jobs")'),
        ("unreadable", 'with op.batch_alter_table("runs") as batch:\n    batch.drop_column("a")'),
    ],
)
def test_refuses(rule: str, upgrade: str) -> None:
    assert rules(migration(upgrade)) == [rule]


@pytest.mark.parametrize(
    "upgrade",
    [
        NEW_TABLE + 'op.create_index("ix", "runs", ["id"])',
        NEW_TABLE + 'op.create_primary_key("pk", "runs", ["id"])',
        f"with op.get_context().autocommit_block():\n    {CONCURRENT}",
        'op.execute("ALTER TABLE runs ADD CONSTRAINT uq UNIQUE USING INDEX ix")',
        'op.add_column("runs", sa.Column("a", sa.Text(), nullable=False, server_default="x"))',
        'op.alter_column("runs", "a", type_=sa.Text())  # migration-lint: allow type-change -- ok',
    ],
)
def test_allows(upgrade: str) -> None:
    assert rules(migration(upgrade)) == []


def test_a_waiver_without_a_reason_or_for_another_rule_waives_nothing() -> None:
    line = 'op.alter_column("runs", "a", type_=sa.Text())  # migration-lint: allow '
    assert rules(migration(line + "type-change")) == ["type-change"]
    assert rules(migration(line + "plain-index -- small")) == ["type-change"]


def test_a_removal_is_a_contract_and_a_missing_way_back_is_explained() -> None:
    assert rules(migration('op.drop_table("runs")', phase="contract")) == []
    assert rules(migration(NEW_TABLE, phase="later")) == ["phase"]
    assert rules(migration(NEW_TABLE).replace("def upgrade", "def up")) == ["unreadable"]
    assert rules(migration(NEW_TABLE, downgrade="pass")) == ["downgrade"]
    assert rules('forward_fix = "restore it"\n' + migration(NEW_TABLE, downgrade="pass")) == []


def test_the_history_has_one_end_and_its_environment_sets_the_limits(tmp_path: Path) -> None:
    folder = tmp_path / "libs/db/src/db/migrations"
    (folder / "versions").mkdir(parents=True)
    for at, after in (("1", ""), ("2", "1"), ("3", "1")):
        source = migration(NEW_TABLE, at=at, after=after)
        (folder / f"versions/{at}.py").write_text(source, encoding="utf-8")
    (folder / "env.py").write_text("context.configure(connection)", encoding="utf-8")
    count, found = lint(tmp_path)
    assert (count, sorted(p.rule for p in found)) == (3, ["env", "env", "heads"])
