# Deploy pi-monitoring-api

This package deploys the repository-root `worker.js` to the existing Cloudflare Worker named `pi-monitoring-api`.

## Deploy on Windows

1. Download this folder together with the repository-root `worker.js` while preserving the folder structure, or download the repository ZIP.
2. Open this folder and run `deploy.bat`.
3. If Wrangler asks, log in to the same Cloudflare account that owns `pi-monitoring-api`.

The config binds the existing D1 database `pi-monitoring-db` to `DB` and sets the existing Testnet app variables. It does not contain or overwrite the secrets `PI_API_KEY` and `OWNER_ADMIN_KEY`; existing Worker secrets remain managed in Cloudflare.

After deployment, open:

- `https://pi-monitoring-api.levanbona01.workers.dev/health`

Expected health response should show app `Pi Wallet Basic`, environment `TESTNET`, and database / Pi API key / owner key as ready.

Then retry Pi Browser login. The API verifies the SDK access token through `GET https://api.minepi.com/v2/me` with a Bearer token.
