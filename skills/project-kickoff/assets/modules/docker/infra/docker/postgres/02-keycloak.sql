-- Keycloak's own database, which nobody but the backup can open. Without sign-in, delete this file, the service
-- `keycloak`, KEYCLOAK_DB_PASSWORD and the database's entry in infra/docker/backup/policy.json.

\set ON_ERROR_STOP on

\set keycloak_password ''
\getenv keycloak_password KEYCLOAK_DB_PASSWORD
select :'keycloak_password' = '' as missing \gset
\if :missing
  \warn 'KEYCLOAK_DB_PASSWORD is empty: run node infra/docker/init-env.mjs, then remove the volume'
  select 1 / 0;
\endif

create role keycloak login password :'keycloak_password';
create database keycloak owner keycloak;
revoke all on database keycloak from public;
grant connect on database keycloak to backup;
