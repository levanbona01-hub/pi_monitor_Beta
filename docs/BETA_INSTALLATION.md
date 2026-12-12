# Nexus Monitor — Wallet Beta Installation

> This guide documents the current repository state. It does not claim that a production Worker or D1 database has been deployed by this development work.

## 1. Components

- Worker source: `PiMonitor_API_v2_5_0_dev.js`
- Wallet-first authenticated UI: `Nexus_Monitor_Centers_v1.html`
- Pi Browser SDK: loaded from `https://sdk.minepi.com/pi-sdk.js`
- Wallet data source: Pi Horizon Mainnet (`https://api.mainnet.minepi.com`)
- Database: Cloudflare D1, Worker binding name `DB`
- Pi-authenticated login is enabled only when Worker variable `PI_AUTH_ENABLED=true`.

The UI currently contains a fixed API origin:
```js
const API='https://pi-monitoring-api.levanbona01.workers.dev';
```
If the Worker is deployed under another hostname, update this value before publishing the UI.

## 2. Cloudflare Worker setup

1. Open Cloudflare Dashboard → Workers & Pages.
2. Create or open the Worker used for the Pi Monitor API.
3. Publish the contents of `PiMonitor_API_v2_5_0_dev.js` as an ES module Worker.
4. In Worker Settings → Bindings, add a D1 database binding:
   - Variable name: `DB`
   - Database: the existing Pi Monitor database (the Worker header currently documents `pi-monitoring-db`).
5. In Worker Settings → Variables and Secrets:
   - Add plain-text variable `PI_AUTH_ENABLED` with value `true` when ready to use Pi authentication.
   - Add Secret `ADMIN_KEY` with a strong random value. It is used for one-time Owner bootstrap and transitional legacy administration.
6. Confirm the Worker can access Pi Platform verification (`https://api.minepi.com/v2/me`) and Pi Horizon.

Do not paste `ADMIN_KEY`, Pi access tokens, passphrases, private keys, or other secrets into the HTML or repository.

## 3. D1 database prerequisites and migrations

**Important:** the repository currently contains additive Pi-auth/RBAC/notification migrations, but it does not yet contain a complete baseline migration for all legacy wallet tables. The migrations below depend on an existing `wallets` table and the legacy wallet schema.

Before applying migrations to an existing database:

1. Take a D1 backup/export.
2. Inspect the current schema and confirm the wallet tables exist.
3. Confirm the existing wallet/history tables contain the expected columns used by the Worker.
4. Apply only migrations that are not already present:
   - `migrations/0001_pi_auth.sql`
   - `migrations/0002_rbac_audit.sql`
   - `migrations/0003_notification_center.sql`
5. Verify `/api/health` reports the expected tables.
6. Keep the backup until the first Beta acceptance test succeeds.

These migrations are additive. Do not drop/recreate D1, `wallets`, `wallet_history`, `wallet_effects`, balances, claimables, tokens, sync state, sync logs, or Telegram queue tables.

A brand-new empty D1 database is **not yet installable from the current migration directory alone**. A reviewed baseline schema migration must be prepared before offering a one-click fresh install.

## 4. Pi Developer configuration

- The current Nexus UI has `PI_SANDBOX=true` with a source comment saying the Pi Developer Portal app is registered for Testnet.
- The Worker currently reads wallet activity from Pi Mainnet Horizon.
- Verify the intended Pi app environment and wallet network together before accepting real users. Do not assume that changing the SDK sandbox flag also changes the Horizon network.
- Pi login is verified server-side against Pi Platform. The Worker trusts only the UID and username returned by Pi's verification endpoint.
- New Pi accounts are created as `pending`. Owner/Admin must activate them before they can use a session.

## 5. First Owner bootstrap

1. Open `Nexus_Monitor_Centers_v1.html` in Pi Browser.
2. Enter the Worker `ADMIN_KEY` in the transitional administration section.
3. Use **Khởi tạo Owner lần đầu** and approve Pi authentication.
4. Bootstrap is one-time; the Worker rejects a second Owner bootstrap.
5. Sign in using the Owner's Pi account.
6. Activate pending Members and assign only the wallets they are allowed to see.
7. Grant Admin permissions deliberately. Admin wallet creation/edit requires global `wallets.manage`; Member wallet assignment requires both `members.manage` and `wallets.manage`.

Do not share the Owner session or `ADMIN_KEY`.

## 6. Cron / history enrichment

The Worker implements a `scheduled()` handler for bounded history-enrichment work. Configure a Cloudflare Cron Trigger for the Worker after reviewing the expected D1/Horizon request volume. Each invocation processes a bounded batch; the trigger frequency should be chosen based on the size of the monitored wallet set and Cloudflare plan limits.

The Worker also creates/updates the additive `wallet_history_enrich_state` helper table and adds enrichment tracking columns to `wallet_history` when the scheduled enrichment path runs. Back up and inspect the existing schema before enabling Cron for the first time.

## 7. Smoke test before inviting users

- [ ] `GET /api/health` succeeds and reports expected tables.
- [ ] Owner can sign in through Pi Browser.
- [ ] A new Pi account is pending and cannot enter protected routes before activation.
- [ ] Owner can add a valid public wallet address.
- [ ] Duplicate wallet address is rejected.
- [ ] Manual sync completes or reports a clear Horizon error.
- [ ] Wallet detail shows account, tokens, claimables, history and sync logs.
- [ ] History paging/filtering and transaction detail work.
- [ ] Member A sees only explicitly linked wallets; Member B cannot access Member A's wallet by changing an ID.
- [ ] Staff sees only wallets of assigned Members/teams with the required grants.
- [ ] Admin without `wallets.manage` cannot create or edit wallets.
- [ ] Wallet disable/enable does not delete history.
- [ ] Logout revokes the current application session.

## 8. Known release blockers / limitations

- No complete fresh-install baseline migration for the legacy wallet schema is present yet.
- The current Pi SDK sandbox flag and Mainnet Horizon setting must be verified as the intended Beta network combination.
- The legacy `ADMIN_KEY` wallet DELETE route still exists for transition compatibility, although the new Wallet UI does not expose hard-delete. Disable/remove that route before general Beta release.
- The current automated tests use mocked D1 for route authorization and UI syntax. They are not live D1 integration tests or full browser end-to-end tests.
- Do not deploy production Worker code or apply live D1 changes until backup, schema validation, and rollback/forward-fix steps are ready.
