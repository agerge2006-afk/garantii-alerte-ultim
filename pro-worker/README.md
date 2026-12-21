# PRO Worker — isolated Preview rebuild

This folder is a source-only reconstruction. It does not deploy automatically and does not change the live application, the active Stripe Payment Link, or Production.

## Preview target

- Worker: `garantii-pro-worker-preview`
- D1 binding: `PRO_DB`
- Database: `garantii-alerte-pro-preview`
- D1 ID: `76f20cd6-6cc5-439f-a88f-10aa41007cee`

## Secrets required before any Preview deployment

- `STRIPE_SECRET_KEY`: Stripe secret API key, stored only as a Cloudflare Worker secret.
- `PRO_LICENSE_SECRET`: a new high-entropy secret used to encrypt the recoverable code returned to the app after Stripe confirms payment.

Never commit either secret to GitHub or expose it to the browser.

## Payment flow

1. The app calls `POST /create-checkout` with its random payment reference and a validated return URL.
2. The Worker creates a Stripe Checkout Session for exactly 19.99 RON, stores the Stripe session ID in D1, and returns Stripe's hosted Checkout URL.
3. After returning to the app, `GET /check-pro?ref=...` retrieves that exact Stripe Session from Stripe's API. It does not trust a client-supplied paid flag.
4. Only a completed, paid session with the expected amount, currency, reference and metadata can issue a PRO code into D1.

The existing Stripe Payment Link remains unchanged. This rebuilt Worker creates a Checkout Session directly through Stripe's API so the app has a server-side reference to the exact payment. The existing static Payment Link is not treated as proof of payment by this Worker.

## Current implementation boundary

The current source implements payment session creation and verified code issuance. It does **not** yet implement device activation/checking or administrator device reset. Those are the next source-only changes before any end-to-end testing.

## Migration

`migrations/0001_payment_orders.sql` is a Preview-only migration. It has not been applied. Review and test it before execution.

## Validation

The GitHub Actions workflow runs syntax and isolated route tests only. It has no deploy step.
