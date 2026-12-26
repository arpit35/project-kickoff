# People cannot sign in

Keycloak shows the sign-in page, checks the password and gives out tokens. The API checks each token with keys it fetched from Keycloak. Whoever is signed in stays so for some minutes when Keycloak is away; then every action fails.

- **Dashboard:** Keycloak counts on port 9000 inside Docker's network, under `/metrics`: `keycloak_user_events_total` with `event="login"`, and `error` empty when it worked
- **Logs:** `docker compose logs keycloak --since 30m`. A failed sign-in is a line `type="LOGIN_ERROR"`. It holds the address and often the name of a person: count such lines, and do not copy them anywhere
- **Depends on:** its database, email for a forgotten password, the clock

## Many sign-ins fail

**Alert:** many failures within minutes, and more than half of all attempts.

**Impact:** nobody new gets in; or somebody is trying stolen passwords, and then accounts are at risk.

### First checks

1. Does it work at all? On the local stack: `node infra/docker/keycloak/sign-in-check.mjs`. On a server sign in with the account made for this, in a private window.
2. Is it running, and does it find its database? `docker compose --profile auth ps keycloak`, and `docker compose logs keycloak --tail 50`.
3. What fails? The reasons, counted:

   ```bash
   docker compose logs keycloak --since 30m | grep LOGIN_ERROR | grep -o 'error="[^"]*"' | sort | uniq -c
   ```

### What to do

- **Keycloak does not answer, or says 500:** when its database was away, it finds it again within seconds. That is what the two files in `infra/docker/keycloak/conf/` are for, and production needs the same settings. Otherwise start it again; people who are signed in stay so.
- **`invalid_redirect_uri`, since a release:** the app has a new address that the client `web` does not list. Go back with the release, or add the whole address to the client, without a star, in the console and in `app-realm.json`.
- **`invalid_user_credentials`, a few accounts:** people who mistype. After some failures an account has to wait (`failureFactor` and `maxFailureWaitSeconds` in `app-realm.json`). Sooner: the switch "Temporarily locked" on the person's page in the console.
- **`invalid_user_credentials`, many accounts, one or two attempts each:** somebody tries a list of passwords stolen elsewhere. The lock of a single account does not stop that. Limit the sign-in page by address in front of Keycloak, and look for successes in the same minutes:
  those accounts get signed out and a new password. When there is one, it is an [incident](incident-template.md), and the law may want it reported within days: tell the owner now.
- **Sign-in works, and every action after it says 401:**
  - The clocks differ: `docker compose exec api date -u` against `date -u` on the host and on Keycloak's. More than some seconds, and a new token is "not valid yet". On a laptop that slept, a restart of Docker sets it right (the owner's yes).
  - The API does not know the key: Keycloak changed its keys, and the API still holds the old ones. It has to fetch them again when it meets an unknown key. Until that is mended, start the API again.
  - The issuer differs by a letter: `OIDC_ISSUER` has to be exactly what the browser's address bar shows before `/protocol/`.
- **The email for a new password never comes:** the mail service, and its log. Sign-in itself is fine.

### When it is over

`sign-in-check.mjs` or the account made for this signs in, and the share of failures is back where it was. Whoever could not get in is told that it works again.
