-- Keycloak's own database, which nobody else can open. Without sign-in, delete this file, the service `keycloak` and
-- KEYCLOAK_DB_PASSWORD.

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
