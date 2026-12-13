# Nexus Monitor — Wallet Beta Installation

> The repository candidate `PiMonitor_API_v2_5_0_dev.js` is not yet deployed to the user's Cloudflare Worker. The previously observed Worker is v2.4.4 and does not contain the current Pi Auth/Admin Center routes. Do not use v2.4.4 for Pi login, Bootstrap Owner, or Owner transfer.

## 1. Components

- Worker source: `PiMonitor_API_v2_5_0_dev.js`
- Wallet-first authenticated UI: `Nexus_Monitor_Centers_v1.html`
- Pi Browser SDK: loaded from `https://sdk.minepi.com/pi-sdk.js`
- Wallet data source: Pi Horizon selected by Worker `PI_NETWORK` (`testnet` or `mainnet`)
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
   - Add plain-text variable `PI_NETWORK` with exactly `testnet` or `mainnet`, matching the network selected for the Pi Developer Portal app.
   - Add Secret `ADMIN_KEY` with a strong random value. It is used for one-time Owner bootstrap and transitional legacy administration.
6. Confirm the Worker can access Pi Platform verification (`https://api.minepi.com/v2/me`) and Pi Horizon.

Do not paste `ADMIN_KEY`, Pi access tokens, passphrases, private keys, or other secrets into the HTML or repository.

## 3. D1 database prerequisites and migrations

**Important:** the repository now contains an additive wallet-core baseline (`0000_wallet_core.sql`) followed by Pi-auth/RBAC/notification migrations. The baseline creates the tables needed by a fresh wallet-focused Beta install.

Before applying migrations to an existing database:

1. Take a D1 backup/export.
2. Inspect the current schema and confirm the wallet tables exist.
3. Run the read-only queries in `docs/D1_PREFLIGHT.sql` (Query 1, Query 1A and Query 2) and save the output as the pre-migration baseline. Query 1A checks any pre-existing `plans`/`app_settings` tables before migration 0006; missing tables are expected, but an existing table with missing required columns is a STOP condition.
4. Confirm Query 1 and Query 1A report no missing columns. If Query 1A reports an incompatible existing `plans` or `app_settings` table, stop and reconcile it before migration 0006; `CREATE TABLE IF NOT EXISTS` will not retrofit it.
5. Apply migrations in order:
   - `migrations/0000_wallet_core.sql` (creates missing wallet-core tables; does not alter existing tables)
   - `migrations/0001_pi_auth.sql`
   - `migrations/0002_rbac_audit.sql`
   - `migrations/0003_notification_center.sql`
   - `migrations/0004_wallet_sync_progress.sql`
   - `migrations/0005_owner_transfer.sql` (adds the Owner transfer request table; no existing wallet/member rows are deleted)
   - `migrations/0006_plans_settings.sql` (creates the plan catalog and non-secret system settings; no wallet/history rows are modified)
   - `migrations/0007_telegram_delivery.sql` (adds Telegram link codes, versioned templates and a separate outbox; does not alter legacy `telegram_queue`)
   - `migrations/0008_notification_delivery_settings.sql` (adds per-member instant/batch/daily schedule settings; additive only)
   - `migrations/0009_security_notification_templates.sql` (seeds safe Telegram templates for security alerts/system announcements; additive only)
   - `migrations/0010_web_push_delivery.sql` (adds Push settings, device subscriptions and bounded outbox; global Push defaults OFF)
6. Run Query 3 and Query 4 from `docs/D1_PREFLIGHT.sql`; confirm no required Beta columns are missing and existing wallet/history row counts have not decreased.
7. Run Query 5 and confirm the critical indexes are present.
8. Run Query 6 (`PRAGMA foreign_key_check`) and confirm it returns no rows.
9. After migration 0010, run Query 9 and confirm all six Web Push objects report `PRESENT`.
10. Verify `/api/health` reports the expected tables.
11. Keep the backup until the first Beta acceptance test succeeds.

These migrations are additive. Do not drop/recreate D1, `wallets`, `wallet_history`, `wallet_effects`, balances, claimables, tokens, sync state, sync logs, or Telegram queue tables.

A brand-new empty D1 database can receive migrations 0000–0010; skip the pre-migration Query 1 and Query 2 because the wallet tables do not exist yet. Query 1A may still be run before migration 0006; absent `plans`/`app_settings` tables are expected. Then run Query 3–6 after migrations. The baseline uses `CREATE TABLE/INDEX IF NOT EXISTS`; it will not retrofit columns into a pre-existing table. If an older table exists with a different shape, stop and reconcile that schema before deploying the Worker.

## 3A. Telegram delivery configuration (optional; disabled by default)

Telegram is opt-in. Migration 0007 seeds `telegram_enabled=false`; do not enable it until the Bot webhook and server secrets are configured.

1. In Cloudflare Worker Settings → Variables and Secrets for `pi-monitoring-api`, add **Secrets** (never plain-text variables):
   - `TELEGRAM_BOT_TOKEN`: token issued by BotFather.
   - `TELEGRAM_WEBHOOK_SECRET`: a separately generated random secret, 1–256 characters, using only Telegram's accepted secret-token characters.
   - Optional plain-text variable `TELEGRAM_BOT_USERNAME`: the BotFather username without `@`, so the Dashboard can show the correct bot link.
2. Set the Telegram webhook to:
   `https://pi-monitoring-api.levanb01.workers.dev/api/telegram/webhook`
   Use Telegram Bot API `setWebhook` with the `secret_token` value matching `TELEGRAM_WEBHOOK_SECRET`. Do not paste the bot token or webhook secret into GitHub, Dashboard HTML, issue logs or chat.
3. Confirm the existing API Worker Cron Trigger is enabled. The Telegram sender uses the same `scheduled()` handler as bounded history enrichment; it processes at most 20 due outbox rows per invocation.
4. Apply migration 0007 only after backup and the usual preflight. Run read-only Query 8 and confirm all seventeen Telegram/template objects report `PRESENT`; Query 8 intentionally does not inspect or assume the schema of legacy `telegram_queue`. After migration 0010, run Query 9 and confirm all six Push objects report `PRESENT`.
5. Sign in as Owner, open Notification Center and enable the non-secret `telegram_enabled` setting in Admin Configuration. Members must separately link their Telegram Chat ID with the one-time code and opt in to the Telegram channel.
6. Use Template Designer to preview the current template and send a test only to the linked Chat ID of the signed-in administrator. Configure instant, fixed-window batch (default 5 minutes) or daily digest and the IANA timezone per member. Keep Telegram disabled until a test account completes link → wallet activity event → grouped/daily delivery. Verify retry/dead-letter and delivery history before enabling for other members.

No Bot Token, Chat ID, access token, webhook secret or VAPID private key is exposed in the browser. Security alert and system-announcement templates are seeded by migration 0009. The API emits security alerts for member role/status changes and Owner-transfer request/completion; Owner can publish system-wide announcements through Notification Center with audit and UID-scoped fan-out. Web Push is included in replacement PR #64; it remains disabled until migration 0010, VAPID configuration and explicit Owner/member opt-in are complete. PR #64 has not passed exact-head CI or been deployed.


## 3B. Web Push configuration (optional; disabled by default)

Web Push requires HTTPS, a browser with Service Worker/Push API support, migration 0010 and an active Cloudflare Cron Trigger. The Dashboard must serve `service-worker.js` from the same origin as `Nexus_Monitor_Centers_v1.html`.

1. Generate a VAPID P-256 key pair on a trusted local machine (do not commit the output):
   ```sh
   node --input-type=module <<'NODE'
   import { webcrypto } from 'node:crypto';
   const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
   const pub = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
   const priv = (await webcrypto.subtle.exportKey('jwk', pair.privateKey)).d;
   console.log('VAPID_PUBLIC_KEY=' + pub);
   console.log('VAPID_PRIVATE_KEY=' + priv);
   NODE
   ```
2. Store `VAPID_PRIVATE_KEY` as a **Worker Secret**. Set `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` as Worker variables; use a contact value such as `mailto:ops@your-domain.example` and replace it with a real monitored address.
3. Back up D1, apply `migrations/0010_web_push_delivery.sql`, then run Query 9 from `docs/D1_PREFLIGHT.sql`. Never apply this migration to live D1 without the normal preflight.
4. As Owner, enable `push_enabled` in Admin Configuration only after the VAPID keys and HTTPS Dashboard origin are ready. The setting defaults to false.
5. Each Member opens Notification Center and explicitly selects **Bật thông báo Push** on each device. The Worker accepts up to five device subscriptions per UID and only stores HTTPS endpoints from supported Push providers.
6. Confirm the Worker Cron Trigger invokes `scheduled()`; the Push sender processes a bounded batch, retries transient failures, suppresses items older than 48 hours, and retires expired subscriptions. Test on a non-production account before enabling broadly.

Push subscription endpoints and cryptographic keys are stored server-side in D1 and are never returned by the status API. Browser permission can be revoked at any time. If Pi Browser does not expose Push APIs, use in-app notifications or Telegram instead.


## 3C. Wallet CSV reports and permissions

The Dashboard Reports page is visible to Pi-authenticated roles. The export API independently enforces `reports.view`, `reports.export` and Wallet visibility on every request:
- Owner: global access.
- Admin: explicit global report grants plus Wallet visibility grants.
- Staff: report grants within assigned Member/team scope and Wallet visibility.
- Member: explicit report grants and linked Wallets only.

CSV exports are limited to 366 calendar days, 10,000 rows and 500 Wallets per request. Dates are interpreted in the supplied IANA timezone; output includes UTF-8 BOM, quoted values, formula-injection protection and an audit entry. PDF format and Node-specific reports are not yet implemented. CSV and XLSX are available; XLSX is an OpenXML workbook and does not evaluate cell formulas.

## 4. Pi Developer configuration

- The current Nexus UI has `PI_SANDBOX=true`, which enables the Pi Sandbox development environment. The Pi SDK must be initialized before authentication; the UI now awaits the Promise returned by `Pi.init()`.
- For sandbox/testnet evaluation, set Worker `PI_NETWORK=testnet` and keep `PI_SANDBOX=true`.
- Configure the app's Development URL in the Pi Developer Portal. Open its Sandbox URL, then authorize it in the Pi app under **Pi Utilities → Authorize Sandbox** using the displayed sign-in code. Official guide: [Using Pi Sandbox for Development](https://developers.minepi.com/docs/build-first-app/Sandbox).
- For a production Mainnet app, set Worker `PI_NETWORK=mainnet` and change the UI SDK setting to `PI_SANDBOX=false`. Production access also requires registering the production URL and verifying domain ownership; see [Production App Access](https://developers.minepi.com/docs/build-first-app/Production).
- The Pi Developer Portal app network is fixed when the app is registered. Confirm the portal app network, SDK sandbox flag, and Worker `PI_NETWORK` all match before using wallet data.
- Pi login is verified server-side against Pi Platform. The Worker trusts only the UID and username returned by Pi's verification endpoint.
- New Pi accounts are created as `pending`. Owner/Admin must activate them before they can use a session.

## 5. First Owner bootstrap

1. Open the site root (`index.html`) in Pi Browser; it redirects to the authenticated Nexus Center (`Nexus_Monitor_Centers_v1.html`).
2. Enter the Worker `ADMIN_KEY` in the transitional administration section.
3. Use **Khởi tạo Owner lần đầu** and approve Pi authentication.
4. Bootstrap is one-time; the Worker rejects a second Owner bootstrap.
5. Sign in using the Owner's Pi account.
6. Activate pending Members and assign only the wallets they are allowed to see.
7. Use the Owner-only **Quản lý quyền truy cập** panel on the Staff page to grant or deny supported permissions. Select the target Member, Wallet, or Team scope from the dynamic list; set an expiry and reason when appropriate. Admin wallet creation/edit requires global `wallets.manage`.
8. Assign wallets to Members in the Member editor. Member wallet assignment requires both `members.manage` and `wallets.manage`.
9. Assign Staff to Members with an optional expiry. Staff wallet access additionally requires the appropriate `wallets.view` / `wallets.manage` grants and respects deny precedence.

Do not share the Owner session or `ADMIN_KEY`.

## 6. Owner transfer

- Only the currently authenticated Owner can initiate a request, using the recipient's Pi UID.
- The recipient must already have an active Pi account and must sign in with that same Pi account to accept or reject.
- Requests expire after 24 hours; only one pending transfer may exist at a time. The current Owner may cancel a pending request.
- Ownership changes only after recipient acceptance. The D1 transaction demotes the previous Owner to Admin and promotes the recipient to Owner; the database keeps the single-Owner constraint and the action is audited.
- Do not bootstrap an Owner again after the first Owner exists. Do not test this workflow against live D1 until migration 0005 has passed backup and schema preflight.


## 7. Wallet history scan limits

- In **partial** mode, the initial scan limit is capped at 1,000 effects per wallet. This matches the Worker’s bounded five-page scan and prevents a larger configured value from being silently only partially fetched.
- Choose **all history** mode when the goal is to continue scanning the wallet’s full history in bounded sync runs. The Worker fetches history incrementally and preserves previously stored rows.
- Manual wallet sync uses an atomic D1 lock. A second concurrent request receives HTTP 409; a lock left by a terminated Worker can be reclaimed after 30 minutes.
- Manual history enrichment is blocked while a wallet sync is actively running.

## 8. Cron / history enrichment

The Worker implements a `scheduled()` handler for bounded history-enrichment work. Configure a Cloudflare Cron Trigger for the Worker after reviewing the expected D1/Horizon request volume. Each invocation processes a bounded batch; the trigger frequency should be chosen based on the size of the monitored wallet set and Cloudflare plan limits.

The Worker also creates/updates the additive `wallet_history_enrich_state` helper table and adds enrichment tracking columns to `wallet_history` when the scheduled enrichment path runs. Back up and inspect the existing schema before enabling Cron for the first time.

## 9. Smoke test before inviting users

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

## 10. Known release blockers / limitations

- The baseline migration has a SQLite smoke test and a read-only Cloudflare D1 preflight script at `docs/D1_PREFLIGHT.sql`, but it has not yet been applied to a real Cloudflare D1 database. Run the preflight against the user's actual database before applying migrations.
- The current Pi SDK sandbox flag and Mainnet Horizon setting must be verified as the intended Beta network combination.
- The legacy `ADMIN_KEY` wallet DELETE route is disabled and returns HTTP 405. Wallets must be disabled for tracking instead; existing history and related records are retained.
- Most route/unit tests use mocked D1. `tests/d1-integration.test.mjs` also runs the Worker against an isolated Miniflare D1 database, and the migration smoke test uses SQLite to verify idempotence/data preservation. These are not tests against the user's live Cloudflare D1 instance and are not full browser end-to-end tests.
- Historical PR #53 CI passed 95 automated tests in each Beta Wallet and RBAC workflow (95/95, 0 failed) on its old stacked head. The current replacement PR #64 is open and its exact-head CI is queued; do not treat the historical result as validation of PR #64. These are isolated Miniflare/SQLite tests, not live D1 or browser acceptance.
- Do not deploy production Worker code or apply live D1 changes until backup, schema validation, and rollback/forward-fix steps are ready.
