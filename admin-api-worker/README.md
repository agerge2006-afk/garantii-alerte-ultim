# Admin API Preview — D1 integration (not deployed)

This isolated branch contains a candidate Worker implementation for `admin-api-preview-test`.
It is source-only: no workflow in this branch deploys the Worker, and Production is not targeted.

## Runtime bindings
- `ADMIN_PASSWORD` (secret)
- `ADMIN_TOKEN` (secret used to sign the administrator session)
- `PRO_DB` (D1 database `garantii-alerte-pro-preview`)

The D1 schema must already contain `pro_licenses` and `pro_license_events`.

## Session routes
- `POST /admin/login` — JSON `{ "password": "..." }`, sets an HttpOnly session cookie.
- `GET /admin/status` and `GET /admin/session` — check the cookie session.
- `POST /admin/logout` — clears the session.
- `GET /admin/protected-check` — protected session check.

## D1 administration routes (all require the administrator session)
- `GET /admin/dashboard` — license counts and event count.
- `GET /admin/pro/licenses` — up to 200 licenses; plaintext codes and hashes are never listed.
- `POST /admin/pro/licenses` — creates a random `PRO-XXXX-XXXX` code that satisfies the existing ASCII modulo-7 rule. The plaintext code is returned once; only SHA-256 and a masked hint are stored.
- `POST /admin/pro/licenses/:id/revoke` — revokes an issued or active license.
- `POST /admin/pro/licenses/:id/reset-device` — clears the device binding for an active license so it can be activated on another phone; the paid license remains active. The reset is recorded in the existing `checked` event type with explanatory details.
- `GET /admin/pro/events` — up to 200 technical events.

## Important integration boundary
The existing website/Android UI still points to the separate legacy Worker
`garantii-admin-api.agerge2006.workers.dev`. This candidate Worker is not yet wired to that UI.
The preview UI must be updated to use this Worker and an exact allowed CORS origin before end-to-end testing.
The PRO Worker Preview candidate implements public activation and server-side checking. It requires the Preview-only D1 migration that adds `device_hash` and `last_checked_at`. The app must persist a random installation UUID and the signed activation token in private app storage; no hardware identifier is used.

## Security notes
- Only the Preview Admin UI origin is allowed by CORS.
- Session cookies are HttpOnly, Secure, SameSite=Strict, and eight hours long.
- License hashes are SHA-256; full license codes are returned only at issuance.
- This source must not be deployed until Preview UI origin, cookie behavior, schema, and end-to-end tests are verified.
