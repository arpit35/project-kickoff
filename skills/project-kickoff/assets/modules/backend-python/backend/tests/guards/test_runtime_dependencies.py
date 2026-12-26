"""Every package that a member of the workspace imports is one that its image installs.

The tests run in one environment that has everything. The image installs only what one app declares
(`uv sync --no-dev --package <app>`). So a package that only the dev group or another member brings
passes every test and is missing in the container; when the import stands inside a function, even a
smoke test does not see it. This reads the source of each member and asks for each import whether
the member's own dependencies bring it, directly or through another package.
"""

import ast
import sys
import tomllib
from collections.abc import Iterator
from functools import cache
from importlib.metadata import distribution, packages_distributions
from pathlib import Path
from typing import Any, Final

import pytest
from packaging.requirements import Requirement
from packaging.utils import NormalizedName, canonicalize_name

BACKEND: Final = Path(__file__).resolve().parents[2]


def manifest(folder: Path) -> dict[str, Any]:
    return tomllib.loads((folder / "pyproject.toml").read_text(encoding="utf-8"))


def members(root: Path) -> dict[str, Path]:
    """Each member's name and folder. Without a workspace the root is the only one."""
    workspace: dict[str, Any] = manifest(root).get("tool", {}).get("uv", {}).get("workspace", {})
    patterns: list[str] = workspace.get("members", [])
    folders = [f for p in patterns for f in sorted(root.glob(p)) if (f / "src").is_dir()]
    if not patterns and (root / "src").is_dir():
        folders = [root]
    return {str(manifest(f)["project"]["name"]): f for f in folders}


MEMBERS: Final = members(BACKEND)


@cache
def owners() -> dict[str, set[NormalizedName]]:
    """Which distributions bring a module. Ours are installed as links, which name no module."""
    found = {m: {canonicalize_name(d) for d in ds} for m, ds in packages_distributions().items()}
    for name, folder in MEMBERS.items():
        for package in (folder / "src").iterdir():
            found.setdefault(package.stem, set()).add(canonicalize_name(name))
    return found


def runtime_closure(name: str) -> set[NormalizedName]:
    """The distribution and everything its runtime requirements bring, extras followed."""
    seen: dict[NormalizedName, frozenset[str]] = {}
    waiting: list[tuple[NormalizedName, frozenset[str]]] = [(canonicalize_name(name), frozenset())]
    while waiting:
        current, extras = waiting.pop()
        known = seen.get(current)
        if known is not None and extras <= known:
            continue
        seen[current] = active = (known or frozenset()) | extras
        for text in distribution(current).requires or []:
            needed = Requirement(text)
            if needed.marker is None or any(
                needed.marker.evaluate({"extra": extra}) for extra in active | {""}
            ):
                waiting.append((canonicalize_name(needed.name), frozenset(needed.extras)))
    return set(seen)


def imported(tree: ast.AST) -> Iterator[str]:
    """The top-level modules a file imports when it runs, wherever in it the import stands."""
    waiting = [tree]
    while waiting:
        node = waiting.pop()
        if isinstance(node, ast.Import):
            yield from (alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            yield node.module.split(".")[0]
        elif isinstance(node, ast.If) and ast.unparse(node.test).endswith("TYPE_CHECKING"):
            waiting.extend(node.orelse)
        else:
            waiting.extend(ast.iter_child_nodes(node))


def test_finds_the_members() -> None:
    assert MEMBERS, "no workspace member has a src/ folder, so nothing would be checked"


@pytest.mark.parametrize("name", MEMBERS)
def test_a_member_declares_what_it_imports(name: str) -> None:
    folder = MEMBERS[name]
    provided = runtime_closure(name)
    undeclared = sorted(
        {
            f"{module} ({path.relative_to(BACKEND).as_posix()})"
            for path in (folder / "src").rglob("*.py")
            for module in imported(ast.parse(path.read_text(encoding="utf-8")))
            if module not in sys.stdlib_module_names and not owners().get(module, set()) & provided
        }
    )
    assert undeclared == [], f"{name} imports what its image does not install: add it to {name}"


def test_sees_an_import_in_a_function_and_leaves_out_one_for_types() -> None:
    source = """
from typing import TYPE_CHECKING
if TYPE_CHECKING:
    import only_for_types
else:
    import otherwise
def send():
    from mail.client import Client
"""
    assert set(imported(ast.parse(source))) == {"typing", "otherwise", "mail"}
