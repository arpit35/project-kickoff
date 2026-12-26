"""${message}

Revision ${up_revision}, after ${down_revision | comma,n}. Created ${create_date}.
"""

from collections.abc import Sequence
from typing import Final

import sqlalchemy as sa
from alembic import op
${imports if imports else ""}
revision: Final = ${repr(up_revision)}
down_revision: Final[str | Sequence[str] | None] = ${repr(down_revision)}
branch_labels: Final[str | Sequence[str] | None] = ${repr(branch_labels)}
depends_on: Final[str | Sequence[str] | None] = ${repr(depends_on)}
#: "expand" adds and is safe while the release before it runs; "contract" removes what no running
#: release reads any more. tests/guards/migration_lint.py holds each to its rules.
phase: Final = "expand"


def upgrade() -> None:
    ${upgrades if upgrades else "pass"}


def downgrade() -> None:
    ${downgrades if downgrades else "pass"}
