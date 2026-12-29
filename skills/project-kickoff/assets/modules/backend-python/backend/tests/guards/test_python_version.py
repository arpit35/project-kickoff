"""One Python for the tests, a developer's computer, CI and the images.

Patch releases differ in more than fixes, so what one of them shows says nothing about the other.
uv looks for a `.python-version` in the folder of the project that it runs and in none above it:
with the file in the root alone it takes whichever Python the computer has.
`infra/docker/compose-lint.mjs` holds the images to the same file.
"""

import platform
from pathlib import Path
from typing import Final

PIN: Final = Path(__file__).resolve().parents[2] / ".python-version"


def test_these_tests_run_on_the_pinned_python() -> None:
    assert PIN.is_file(), "write the exact version, such as 3.14.11, into backend/.python-version"
    pinned = PIN.read_text(encoding="utf-8").strip()
    assert platform.python_version() == pinned, (
        "backend/.python-version names the exact version; `uv sync` makes the environment with it"
    )
