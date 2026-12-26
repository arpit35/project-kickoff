"""Alembic's environment. Copied to `backend/libs/db/src/db/migrations/` by the first migration's
slice, with `script.py.mako` beside it.

A migration runs while the release before it answers people. Alembic's own template sets no limits,
so one `ALTER TABLE` that waits for a lock makes every query behind it wait too. Here:

- two migrate jobs take turns, and the second finds nothing left to do;
- a statement waits 2 s for a lock and then fails, which is a deploy to repeat, not an outage;
- it runs 60 s at most. Filling a large column is a job, not a migration;
- each migration has a transaction of its own, so that one can leave it to build an index
  concurrently, and a run that fails half-way has a clean end.

The command `migrate` hands over the address with its driver: `config.attributes["url"]`. Not as
`sqlalchemy.url`, where a `%` in a password is read as a sign of the settings file. It leads
straight to Postgres, because a pooler between the two may give the lock to another connection.
"""

from typing import Final

from alembic import context
from sqlalchemy import Connection, create_engine, pool

from db.models import Base

#: Any number, as long as it stays the same in every release.
MIGRATION_LOCK: Final = 1
LOCK_TIMEOUT: Final = "2s"
STATEMENT_TIMEOUT: Final = "60s"


def migrate(connection: Connection) -> None:
    # The wait for the turn comes first: it may last longer than the limits that follow.
    connection.exec_driver_sql(f"SELECT pg_advisory_lock({MIGRATION_LOCK})")
    connection.exec_driver_sql(f"SET lock_timeout = '{LOCK_TIMEOUT}'")
    connection.exec_driver_sql(f"SET statement_timeout = '{STATEMENT_TIMEOUT}'")
    # The lock and the limits belong to the connection and outlive this. Without it all migrations
    # would run inside the transaction that these three lines began.
    connection.commit()
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        transaction_per_migration=True,
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def main() -> None:
    url: object = context.config.attributes.get("url")
    if context.is_offline_mode() or not isinstance(url, str):
        msg = "run the command `migrate`: it says which database"
        raise RuntimeError(msg)
    # An error quotes the values of its statement otherwise, and they reach the log.
    engine = create_engine(url, poolclass=pool.NullPool, hide_parameters=True)
    with engine.connect() as connection:
        migrate(connection)


main()
