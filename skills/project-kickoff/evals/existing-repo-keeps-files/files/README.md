# snip

Short links for our team. `snip.internal/abc` goes to the long address.

## Run it

```bash
node src/server.js        # port 4080, data in links.db
node --test
```

## API

- `POST /links` with `{ "url": "https://…" }` answers `{ "code": "k3f9a" }`
- `GET /:code` redirects with a 302, or answers 404

Links never expire. Ask in the #tools channel before you delete one.
