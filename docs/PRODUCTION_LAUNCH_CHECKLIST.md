# SHARESPACE production launch checklist

This document describes the current implementation boundary. A green Railway deployment means the app is running; it does not mean public registration, real payments, KYC, or seller payouts are ready.

## 1. Current platform state

- Railway production service: `SHARESPACE`, branch `master`, URL `https://sharespace-production.up.railway.app`.
- Production persistence: SQLite database and uploads under the mounted `/data` volume. Keep the service at one replica while using this local SQLite store.
- Supabase project is healthy, but the Express server's `getServerSupabaseStatus()` still reports its native data adapter as local SQLite. Do not call this a fully migrated PostgreSQL backend.
- Public signup flags are intentionally `false`.
- `PAYMENTS_ENABLED` is intentionally `false`.
- Razorpay Route / Linked Accounts and seller payouts are not implemented or activated.

## 2. Transactional email and signup

### SQLite/local-auth path

The code supports Brevo's transactional email HTTP API for one-time verification links. Set these server-side Railway variables only after you have verified the sender in Brevo:

- `BREVO_API_KEY`: private Brevo API key; never use a `VITE_` prefix.
- `EMAIL_FROM`: sender address verified by Brevo.
- `EMAIL_FROM_NAME`: optional sender display name; defaults to `SHARESPACE`.
- `APP_URL`: public HTTPS origin used for verification links. Current service URL: `https://sharespace-production.up.railway.app`.

The signup path stores a SHA-256 hash of the verification token, sends a 24-hour one-time link, does not create a session until verification, blocks unverified logins, and supports a rate-limited resend endpoint. Provider failure fails closed: it does not report that an email was sent.

After the sender and callback are verified end-to-end, set the following build/runtime variables and redeploy:

- `VITE_AUTH_EMAIL_ENABLED=true`
- `VITE_PUBLIC_SIGNUP_ENABLED=true`

Do not enable these flags before testing registration with a real inbox and confirming expired/replayed links are rejected.

### Supabase Auth path

When the frontend selects Supabase Auth, Supabase sends the confirmation email itself. The Brevo API key above does not automatically configure Supabase Auth SMTP. In Supabase Dashboard, configure the Auth SMTP settings using the SMTP credentials supplied by your email provider, configure the site URL and allowed redirect URLs, and test signup, resend, password recovery, and confirmation links before enabling the public signup flags.

## 3. Razorpay Featured Listing payments

Existing checkout code is for the platform's own Featured Listing product only:

- Amount: INR 49 (4,900 paise).
- Entitlement: 7 days.
- Order creation and verification must use the signed-in Supabase user, the user's own active non-demo listing, provider-side payment/order status, and the exact expected amount and currency.
- Webhook endpoint: `POST /webhooks/razorpay`.
- The code processes `payment.captured` and verifies the webhook HMAC signature and idempotency event ID.

Before enabling:
1. Complete the Razorpay merchant account application and KYC using Razorpay's official process.
2. Use test-mode credentials first: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`.
3. Register the webhook URL and the required `payment.captured` event in Razorpay Dashboard.
4. Test successful, failed, duplicate, wrong-amount, and invalid-signature cases.
5. Only after written/visible provider activation and successful test-mode checks, add approved live credentials and set `PAYMENTS_ENABLED=true`.

Never commit or expose Razorpay secrets in client-side `VITE_` variables. Do not use live credentials for test runs. Keep the flag false until all checks pass.

## 4. Marketplace seller payouts and KYC

Marketplace seller payouts are not a toggle on the Featured Listing checkout. They require a separate platform/provider arrangement.

Before building or activating Route transfers:
- Request and obtain Razorpay Route / Linked Accounts activation for SHARESPACE's business model.
- Confirm which seller/host legal entity will be the Linked Account and who is responsible for customer support, refunds, chargebacks, and disputes.
- Let each seller complete provider-managed onboarding/KYC directly with Razorpay.
- Store only provider account IDs, onboarding/activation state, transfer references, settlement state, and reconciliation metadata when the approved API contract permits it.
- Do not collect or store PAN, Aadhaar, bank account credentials, identity images, or KYC documents in SHARESPACE.
- Do not create escrow, hold deposits, split rental payments, or make transfers until Razorpay approves the use case and the business/legal flow is reviewed.

No real transfer or payout is initiated by the current app.

## 5. Other launch blockers

- Connect and test a custom domain before marketing the product; update `APP_URL` and provider callback/redirect allowlists at the same time.
- Review the Privacy Policy, Terms, refund/cancellation rules, marketplace liability, and dispute policy with qualified counsel for the target market.
- Reconcile the Railway SQLite volume and Supabase data path before scaling beyond a single app replica. Do not run multiple replicas against a single SQLite file.
- Remove seeded demo accounts and demo data from the production user experience before broad public launch. Never treat demo phone codes or seeded demo profiles as real identity checks.
- Run `npm test`, `npm run lint`, and `npm run build` before merging and deploying.
- Verify backup restore, upload persistence, account deletion, rate limiting, CSRF protection, and monitoring.

## 6. Safe launch order

1. Finish the email provider and database architecture checks.
2. Run a small invite-only/private beta with registration and email confirmation.
3. Run Razorpay test-mode featured-listing transactions; do not activate seller payouts yet.
4. Complete provider/legal review and merchant activation.
5. Enable production Featured Listing payments only after test verification.
6. Implement and separately test Route Linked Accounts and seller settlement before marketplace payouts are advertised.
