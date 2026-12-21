# PRO Worker — isolated Preview rebuild

This folder is a source-only reconstruction. It does not deploy automatically and does not change the live application, the active Stripe Payment Link, or Production.

## Preview target

- Worker: `garantii-pro-worker-preview`
- D1 binding: `PRO_DB`
- Database: `garantii-alerte-pro-preview`
- D1 ID: `76f20cd6-6cc5-439f-a88f-10aa41007cee`

## Secrets and variables required before any Preview deployment

Cloudflare Worker secrets:
- `STRIPE_WEBHOOK_SECRET`: webhook signing secret for the Preview endpoint.
- `PRO_LICENSE_SECRET`: high-entropy secret used to encrypt the recoverable PRO code and sign activation tokens.

Cloudflare Worker variables (not secrets):
- `STRIPE_PAYMENT_LINK_ID`: exact Stripe Payment Link ID (`plink_...`) belonging to the existing 19.99 RON link.
- `STRIPE_PAYMENT_LINK_URL`: exact existing `https://buy.stripe.com/...` URL.

The old Checkout Session creation flow and `STRIPE_SECRET_KEY` are not used in this Payment Link + webhook design. Never commit signing secrets to GitHub or expose them to the browser.

## Payment flow

1. The app calls `POST /create-payment-link` with its local payment reference.
2. The Worker creates a pending order in D1 before returning the existing Payment Link with `client_reference_id=<ref>` appended. The Payment Link itself is unchanged.
3. Stripe sends `checkout.session.completed` or `checkout.session.async_payment_succeeded` to `POST /stripe/webhook`.
4. The Worker verifies the Stripe signature over the raw request body (300-second timestamp tolerance), then checks the exact Payment Link ID, 19.99 RON amount, currency, one-time payment mode, paid status and existing D1 reference.
5. A D1 transaction records the event and issues at most one PRO license. Repeated webhook deliveries are idempotent.
6. The app polls `GET /check-pro?ref=...`; it receives the encrypted-at-rest PRO code only after webhook fulfillment.

The success redirect is not treated as proof of payment. An unknown reference, unpaid session, wrong Payment Link, wrong amount or invalid signature cannot issue a license.

## Current implementation boundary

The current source implements payment session creation, Stripe verification, license issuance, one-device activation and server-side checks.

### Public activation routes
- `POST /public/pro/activate` — JSON `{ "code": "PRO-XXXX-XXXX", "installationId": "<UUIDv4>" }`. Hashes the code and installation ID, atomically binds an issued license to its first device, and returns a signed activation token.
- `POST /public/pro/check` — JSON `{ "activationToken": "...", "installationId": "<UUIDv4>" }`. Validates the token, device binding, license status and expiry.

The app must generate a random UUIDv4 once per installation and store it in private app storage. Do not use IMEI, serial number, advertising ID or other hardware identifiers. Store the returned activation token in private app storage. A server-side administrator reset clears the binding and invalidates the old token; the license can then be activated on another phone.

This is an app-installation binding, not hardware attestation: a user who deliberately copies both the private installation ID and token could clone the installation. Resetting the binding invalidates previously issued tokens on the server.

### Administrator device reset
The separate Admin API candidate provides `POST /admin/pro/licenses/:id/reset-device` (administrator session required). It clears `device_hash` and `last_checked_at`, retains the paid license as active, and records the reset in the technical event journal. The Admin UI Preview candidate exposes a matching button for bound licenses.

## Migration

`migrations/0001_payment_orders.sql` is a Preview-only migration. It has not been applied. Review and test it before execution.

## Validation

The GitHub Actions workflow runs syntax and isolated route tests only. It has no deploy step.
