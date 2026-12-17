# MemPalace read-only GET API

Base URL: `https://mempalace.95-217-191-37.sslip.io`

All endpoints are `GET`, read-only, and take `token=<token>` in the query string.
A missing, wrong or expired token returns **`200` with an empty body**.

## Endpoints

| Endpoint | Parameters | Returns |
|---|---|---|
| `/healthz` | none (no token) | `{"ok": true}` |
| `/api/status` | `token` | Palace totals and per-wing counts |
| `/api/wings` | `token` | Wings with drawer counts |
| `/api/search` | `token`, `q` (required), `wing` (default `projects`), `room`, `limit` (default 5) | Search hits (text fragments) |
| `/api/drawers` | `token`, `wing` (default `projects`), `room`, `limit` (default 20), `offset` (default 0) | Paged list with `content_preview` |
| `/api/drawers/{id}` | `token` | One drawer in full: `drawer_id`, `content`, `wing`, `room`, `hall`, `metadata` |

### Write endpoints (write token only)

| Endpoint | Parameters | Returns |
|---|---|---|
| `/api/write/add` | `token`, `wing`, `room`, `content` (all required), `hall` | `{"success": true, "drawer_id": …}` |
| `/api/write/update/{id}` | `token`, `content` (required) | `{"success": true, "drawer_id": …}` |

Writes are allowed only in wings listed in `MEMPALACE_CONTEXT_WINGS` (now `projects`); other wings return `403`.
`content` is limited to 20000 characters and must be URL-encoded. Entries are marked `added_by=http-api`.
There is no delete endpoint on purpose. A read token does not work on `/api/write/*`, and a write token does not work on read endpoints.

Errors (valid token): `400` bad or missing parameter, `404` drawer not found, `403` access denied.

## Examples

```bash
curl "$BASE/api/status?token=$TOKEN"
curl "$BASE/api/search?token=$TOKEN&q=caddy&limit=3"
curl "$BASE/api/drawers?token=$TOKEN&room=overview&limit=10&offset=0"
curl "$BASE/api/drawers/$DRAWER_ID?token=$TOKEN"
```

## Token

Read token format: `<expiry-unix>.<hmac-sha256>`; write token: `w.<expiry-unix>.<hmac-sha256>`, signed with `MEMPALACE_HTTP_QUERY_SECRET`.
Default lifetime 3 hours, allowed 1 to 24 hours. No restart is needed to issue one.
Only `alexdozer` and `root` can run the utility.

```bash
ssh hetzner /opt/services/mem-palace/bin/mem-palace token       # 3 hours
ssh hetzner /opt/services/mem-palace/bin/mem-palace token 24    # 24 hours
ssh hetzner /opt/services/mem-palace/bin/mem-palace token -w    # WRITE token, 3 hours
ssh hetzner /opt/services/mem-palace/bin/mem-palace token -w 8  # WRITE token, 8 hours
```

It prints the token, the expiry time and a ready example URL. Run it again when the token expires.
To revoke every issued token at once, change `MEMPALACE_HTTP_QUERY_SECRET` in
`mempalace-common-http.env` and run `bin/mem-palace restart`.

The MCP endpoint `POST /mcp` is separate and uses `Authorization: Bearer <MEMPALACE_HTTP_BEARER_TOKEN>`.
