# Deploy pi-monitoring-api

This folder is a standalone deployment package for the existing Cloudflare Worker `pi-monitoring-api`. It contains the exact API source from the repository root `worker.js`.

## Windows deployment

1. Download the files in this folder.
2. Keep all five files together in one folder.
3. Run `deploy.bat`.
4. If Wrangler asks, log in to the Cloudflare account that owns `pi-monitoring-api`.

The Wrangler config binds the existing D1 database `pi-monitoring-db` to `DB` and sets the existing Testnet variables. It does not include either secret. Existing Cloudflare secrets `PI_API_KEY` and `OWNER_ADMIN_KEY` are not placed in this package.

After deployment, open:
`https://pi-monitoring-api.levanbona01.workers.dev/health`

Expected: app `Pi Wallet Basic`, environment `TESTNET`, and database / Pi API key / owner key all ready.

The login verification endpoint calls `GET https://api.minepi.com/v2/me` with `Authorization: Bearer <accessToken>`. The Testnet setting in `PI_SANDBOX` selects the app's Pi network; it is not the Pi SDK Sandbox flag.
