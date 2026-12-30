# Setia Live Functions

TypeScript Azure Functions v4 API. The service builds from this directory with
`npm install`, `npm run build`, and `npm test`. Run locally with Azure Functions
Core Tools using `npm start`.

Without `DATABASE_URL`, development mode initializes in-memory, account-scoped
services. Registration uses `POST /api/auth/register` with a name, email, and
password; the account is created only after `POST /api/auth/otp/verify`
confirms the email. Sign-in uses `POST /api/auth/login`; existing accounts can
also use the email OTP flow. Passwords are stored as scrypt hashes, and five
failed password attempts temporarily lock sign-in for that account.

Without SMTP configuration, OTP requests use the development code `123456`,
log it to the local Functions console, and return
`delivery: "development-console"`. The frontend identifies this mode instead
of claiming an email was sent. In-memory sessions and data are lost when the
process restarts. No accounts or other seed data are created.

Set `DATABASE_URL` to use PostgreSQL-backed accounts, sessions, subscriptions,
settings, gifts, queues, and overlay links. Apply schema migrations with
`npm run migrate` before starting the API. Production mode requires
`DATABASE_URL`; it never silently falls back to in-memory storage.

For local PostgreSQL, start the Compose service with `docker compose up -d postgres`,
set `DATABASE_URL=postgresql://setia:setia@127.0.0.1:5432/setia_live`, then run
`npm run migrate` from this directory.

To send real OTP emails, configure the Functions app with the existing Gmail
App Password secret `GMAIL_SMTP_APP_PASSWORD` used by Nuansa Invite. Defaults
match that service: Gmail SMTP on port `587` with STARTTLS, authenticated as
`nuansainvite.site@gmail.com`, with sender name `Nuansa Invite`. The secret
must be injected into the Functions runtime (for local development, add it to
the ignored `local.settings.json`; for a hosted Function App, add it as an
application setting). GitHub Actions secrets are not automatically available
to a local process or a separate Function App. Never use the normal Google
account password or commit SMTP credentials. An OTP is stored only after the
SMTP provider accepts the email; a delivery failure returns a service error.

Set `NODE_ENV=production` and `MIDTRANS_SERVER_KEY` to create Midtrans Snap
checkouts (sandbox by default; set `MIDTRANS_IS_PRODUCTION=true` for production).
For systemd deployments, the matching `*_BASE64` environment variables are
accepted so secrets can be written safely to an environment file.
The notification endpoint verifies the Midtrans signature and server-owned
amount before activating a paid subscription. Azure Blob Storage is not
currently used by the API; wallpapers are stored as settings URLs. The health
endpoint checks the configured PostgreSQL connection.

The configured super-admin account is selected with `SUPER_ADMIN_EMAIL`.
