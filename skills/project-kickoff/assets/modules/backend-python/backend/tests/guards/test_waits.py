"""A test waits for a state, and for as long as `tests/helpers/limits.py` says.

A pause is too short on a busy computer and too long on every other. A limit of its own turns good
tests red whenever something else runs. This reads the source of every test and helper. A number
that belongs to the code under test, and is no wait of the test, says so in the same line:
`# no wait of the test: <why>`.
"""

import ast
import runpy
from collections.abc import Iterator
from pathlib import Path
from typing import Final

import pytest

from tests.helpers import limits

BACKEND: Final = Path(__file__).resolve().parents[2]
EXCUSE: Final = "# no wait of the test: "
PAUSES: Final = {"time.sleep", "asyncio.sleep", "anyio.sleep", "trio.sleep", "sleep"}
#: What takes its limit as a plain argument, and which one.
LIMITED: Final = {
    "asyncio.wait_for": 1,
    "asyncio.timeout": 0,
    "anyio.fail_after": 0,
    "anyio.move_on_after": 0,
    "pytest.mark.timeout": 0,
}


def is_number(node: ast.expr) -> bool:
    """Whether a number is written out here, also as `5 * 60`. Zero waits for nothing."""
    if isinstance(node, ast.BinOp):
        return is_number(node.left) and is_number(node.right)
    return isinstance(node, ast.Constant) and isinstance(node.value, int | float) and node.value > 0


def own_waits(source: str) -> Iterator[tuple[int, str]]:
    """Each line with a pause or a limit of its own, and what is wrong with it."""
    lines = source.splitlines()
    for call in (node for node in ast.walk(ast.parse(source)) if isinstance(node, ast.Call)):
        name = ast.unparse(call.func)
        at = LIMITED.get(name)
        given = {word.arg: word.value for word in call.keywords if word.arg}
        limited = [value for word, value in given.items() if word.endswith("timeout")]
        if at is not None and len(call.args) > at:
            limited.append(call.args[at])
        if EXCUSE in lines[call.lineno - 1] or EXCUSE in lines[(call.end_lineno or 1) - 1]:
            continue
        if name in PAUSES and call.args and ast.unparse(call.args[0]) != "0":
            yield call.lineno, "a pause; wait for the state with `until` of tests/helpers/limits.py"
        elif any(is_number(value) for value in limited):
            yield call.lineno, "a limit of its own; take one of tests/helpers/limits.py"


def sources() -> list[Path]:
    folders = [BACKEND / "tests", *BACKEND.glob("*/*/tests")]
    kept = {Path(limits.__file__), BACKEND / "tests" / "perf"}
    files = (file for folder in folders for file in folder.rglob("*.py"))
    return sorted(file for file in files if not kept & {file, *file.parents})


def test_no_test_has_a_pause_or_a_limit_of_its_own() -> None:
    files = sources()
    assert Path(__file__) in files
    found = [
        f"{file.relative_to(BACKEND).as_posix()}:{line}: {problem}"
        for file in files
        for line, problem in own_waits(file.read_text(encoding="utf-8"))
    ]
    assert found == []


@pytest.mark.parametrize(
    "line",
    [
        "time.sleep(0.2)",
        "await asyncio.sleep(1)",
        "time.sleep(delay)",
        "httpx.get(url, timeout=5)",
        "subprocess.run(command, timeout=2 * 60)",
        "Client(connect_timeout=0.5)",
        "await asyncio.wait_for(job, 3)",
        "await asyncio.wait_for(job, timeout=3)",
        "pytest.mark.timeout(30)",
    ],
)
def test_the_guard_sees(line: str) -> None:
    assert [at for at, _ in own_waits(f"async def test_it():\n    {line}\n")] == [2]


@pytest.mark.parametrize(
    "line",
    [
        "await asyncio.sleep(0)",
        "httpx.get(url, timeout=STATE_SECONDS)",
        "queue.get(timeout=0)",
        "settings = Settings(timeout=0.1)  # no wait of the test: what the client is given",
        "assert answer.timeout == 5",
    ],
)
def test_the_guard_lets_pass(line: str) -> None:
    assert list(own_waits(f"async def test_it():\n    {line}\n")) == []


@pytest.mark.parametrize(("asked", "seconds"), [("", 180), ("0", 180), ("1", 30)])
def test_only_a_run_by_hand_that_asks_for_it_waits_shortly(
    monkeypatch: pytest.MonkeyPatch, asked: str, seconds: int
) -> None:
    monkeypatch.setenv("SHORT_WAITS", asked)
    read = runpy.run_path(limits.__file__)
    # A container takes as long as it takes.
    assert (read["STATE_SECONDS"], read["PROGRAM_SECONDS"]) == (seconds, 1800)


def test_a_wait_ends_when_the_state_is_there() -> None:
    answers = iter([None, None, "ready"])
    assert limits.until(lambda: next(answers), "the service") == "ready"


def test_a_wait_ends_at_once_for_what_is_gone_and_gives_up_on_what_never_comes() -> None:
    with pytest.raises(AssertionError, match="the service: it ended before it was there"):
        limits.until(lambda: None, "the service", has_ended=lambda: True)
    with pytest.raises(AssertionError, match="the service: not there after 0 s"):
        limits.until(lambda: None, "the service", seconds=0)
