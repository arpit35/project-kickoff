-- The app's database and its roles. The image runs this once, on the first start of an empty volume. The passwords come
-- from the container's environment, so none is in this file or on a command line.
--
--   migrator   owns the tables and may change them: the migrate job
--   app        reads and writes rows, and can never change a table: the API and the workers

\set ON_ERROR_STOP on

\set migrator_password ''
\set app_password ''
\getenv migrator_password MIGRATOR_DB_PASSWORD
\getenv app_password APP_DB_PASSWORD

-- Postgres would make a role without a password from an empty one. Stop before anything exists.
select :'migrator_password' = '' or :'app_password' = '' as missing \gset
\if :missing
  \warn 'MIGRATOR_DB_PASSWORD or APP_DB_PASSWORD is empty: run node infra/docker/init-env.mjs, then remove the volume'
  select 1 / 0;
\endif

create role migrator login password :'migrator_password';
create role app login password :'app_password';

-- A query that hangs or a transaction that was forgotten ends by itself, instead of holding a connection.
alter role app set statement_timeout = '5s';
alter role app set lock_timeout = '2s';
alter role app set idle_in_transaction_session_timeout = '30s';

create database app owner migrator;
revoke all on database app from public;
grant connect on database app to app;

\connect app
alter schema public owner to migrator;
revoke all on schema public from public;
grant usage on schema public to app;
alter default privileges for role migrator in schema public
  grant select, insert, update, delete on tables to app;
alter default privileges for role migrator in schema public
  grant usage, select on sequences to app;
