-- The app's database and its roles. The image runs this once, on the first start of an empty volume. The passwords come
-- from the container's environment, so none is in this file or on a command line.
--
--   migrator   owns the tables and may change them: the migrate job
--   app        reads and writes rows, and can never change a table: the API and the workers
--   backup     reads every row of every database, and can change nothing: infra/docker/backup/
--   monitor    reads the server's own numbers and no row: the collector of the observability module

\set ON_ERROR_STOP on

\set migrator_password ''
\set app_password ''
\set backup_password ''
\set monitor_password ''
\getenv migrator_password MIGRATOR_DB_PASSWORD
\getenv app_password APP_DB_PASSWORD
\getenv backup_password BACKUP_DB_PASSWORD
\getenv monitor_password MONITOR_DB_PASSWORD

-- Postgres would make a role without a password from an empty one. Stop before anything exists.
select '' in (:'migrator_password', :'app_password', :'backup_password', :'monitor_password') as missing \gset
\if :missing
  \warn 'MIGRATOR_DB_PASSWORD, APP_DB_PASSWORD, BACKUP_DB_PASSWORD or MONITOR_DB_PASSWORD is empty: run node infra/docker/init-env.mjs, then remove the volume'
  select 1 / 0;
\endif

create role migrator login password :'migrator_password';
create role app login password :'app_password';
-- bypassrls: a table that shows each customer their own rows only is copied whole.
create role backup login bypassrls password :'backup_password' in role pg_read_all_data;
alter role backup set default_transaction_read_only = on;
create role monitor login password :'monitor_password' in role pg_monitor;

-- A query that hangs or a transaction that was forgotten ends by itself, instead of holding a connection.
alter role app set statement_timeout = '5s';
alter role app set lock_timeout = '2s';
alter role app set idle_in_transaction_session_timeout = '30s';
-- None of these for migrator. Its job first waits for its turn, behind another deploy, and only then sets a short
-- lock_timeout for itself (infra/docker/README.md, "What the app has to bring").

create database app owner migrator;
revoke all on database app from public;
grant connect on database app to app, backup, monitor;

\connect app
alter schema public owner to migrator;
revoke all on schema public from public;
grant usage on schema public to app;
-- Which statements cost the most time. compose.yaml loads the part of the server that counts them.
create extension pg_stat_statements with schema public;
grant usage on schema public to monitor;
alter default privileges for role migrator in schema public
  grant select, insert, update, delete on tables to app;
alter default privileges for role migrator in schema public
  grant usage, select on sequences to app;
