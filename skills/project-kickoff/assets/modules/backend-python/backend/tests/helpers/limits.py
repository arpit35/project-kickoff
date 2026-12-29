"""How long a test waits before what it waits for counts as hung.

A wait ends the moment what it waits for is there. So a long limit costs nothing until something is
broken, and a short one says only how busy the computer is: beside other work, good tests run out of
it by the dozen. Every test takes its limits from here, and `tests/guards/test_waits.py` refuses one
of its own. Suites that measure time (`tests/perf/`) are the exception: they keep their own limits
and run alone, in a quiet step.

A test that is truly red costs its whole wait. Whoever expects red, or looks for a cause, runs the
file by hand with SHORT_WAITS=1. A red test under it proves nothing by itself, because a busy
computer fails short waits too; run it again without. A green one is as good as any. The checks of
the project and CI ignore the variable.
"""

import os
import time
from collections.abc import Callable
from typing import Final

#: A program outside of this process: a container, a server, a command. What has ended is told at
#: once (`has_ended`), so that nobody waits this long for something that is gone.
PROGRAM_SECONDS: Final = 1800.0
#: A state of what runs: an answer, the status of a job, a message, a lock.
STATE_SECONDS: Final = 30.0 if os.environ.get("SHORT_WAITS") == "1" else 180.0
LOOK_SECONDS: Final = 0.05


def until[T](
    look: Callable[[], T | None],
    what: str,
    *,
    seconds: float = STATE_SECONDS,
    has_ended: Callable[[], bool] = lambda: False,
) -> T:
    """Looks again and again until `look` gives something true, and gives that.

    `what` names it when it never comes. `has_ended` says that it cannot come any more, for example
    because the container is gone.
    """
    end = time.monotonic() + seconds
    while True:
        if found := look():
            return found
        if has_ended():
            raise AssertionError(f"{what}: it ended before it was there")
        if time.monotonic() > end:
            raise AssertionError(f"{what}: not there after {seconds:g} s")
        time.sleep(LOOK_SECONDS)
