# Nexus Monitor — Wallet Beta Installation

> The repository candidate `worker.js` (synchronized with `PiMonitor_API_v2_5_0_dev.js`) is not yet deployed to the user's Cloudflare Worker. The previously observed Worker is v2.4.4 and does not contain the current Pi Auth/Admin Center routes. Do not use v2.4.4 for Pi login, Bootstrap Owner, or Owner transfer.

## 1. Components

- Worker entry point for Cloudflare Dashboard Editor: `worker.js` (kept byte-for-byte synchronized with `PiMonitor_API_v2_5_0_dev.js`)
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

> **Cloudflare Dashboard Editor entry-point mapping (2026-12-22):** The repository now also contains `worker.js`, an exact copy of `PiMonitor_API_v2_5_0_dev.js`, for the Dashboard Editor's default entry filename. When using the Editor, use `worker.js` as the entry-point file and keep these four modules as separate files in the same Worker bundle, at the same directory level and with the exact lowercase filenames:
> `notification-center.mjs`, `web-push.mjs`, `report-export.mjs`, and `support-tickets.mjs`.
> The imports in `worker.js` must remain relative (for example `./notification-center.mjs`). Do not paste the entry point into a single-file Worker or put the modules in a subfolder. If the Editor still reports `file:///bundle/notification-center.mjs` missing, remove the incorrectly named module tab/file and add it again with the exact filename `notification-center.mjs`; then confirm the tab is present before deploying. Keep `worker.js` synchronized with `PiMonitor_API_v2_5_0_dev.js` whenever the API entry point changes.



1. Open Cloudflare Dashboard → Workers & Pages.
2. Create or open the Worker used for the Pi Monitor API.
3. Publish the Worker as an **ES module with all local modules**, not as a single pasted file. The entry point is `worker.js`; it imports these sibling modules from the repository root:
   - `notification-center.mjs`
   - `web-push.mjs`
   - `report-export.mjs`
   - `support-tickets.mjs`
   Keep the exact filenames and relative import paths. In the Cloudflare Dashboard code editor, add each imported file as a separate module in the same Worker before saving/deploying. If using a CLI-based deployment, upload the entry point and all four modules together as one Worker project. **Do not deploy only the entry-point file**: unresolved imports will prevent the Worker from starting.
4. In Worker Settings → Bindings, add a D1 database binding:
   - Variable name: `DB`
   - Database: the existing Pi Monitor database (the Worker header currently documents `pi-monitoring-db`).
5. In Worker Settings → Variables and Secrets:
   - Add plain-text variable `PI_AUTH_ENABLED` with value `true` when ready to use Pi authentication.
   - Add plain-text variable `PI_NETWORK` with exactly `testnet` or `mainnet`, matching the network selected for the Pi Developer Portal app.
   - Add Secret `ADMIN_KEY` with a strong random value. It is used for one-time Owner bootstrap and authenticating a shared Admin session in the Admin Center. A valid ADMIN_KEY authenticates as a dedicated Admin actor across the Admin Center; Owner-only permission administration, Admin-role promotion/demotion and Owner transfer still require a real Pi Owner session. ADMIN_KEY has no personal Pi UID, so personal in-app notifications, notification preferences/schedules, daily reports, Telegram link status/linking and Web Push status/subscriptions are not available in that shared-key session. Global Push configuration and Admin notification templates/delivery history remain available.
   - Optional Telegram delivery: add Secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`; add plain-text variable `TELEGRAM_BOT_USERNAME` without the leading `@`. Set the Telegram webhook URL to `https://<worker-host>/api/telegram/webhook` and configure Telegram's webhook `secret_token` to exactly match `TELEGRAM_WEBHOOK_SECRET`. Keep both Telegram secrets out of source and D1.
   - Optional Web Push delivery: add plain-text variable `VAPID_PUBLIC_KEY`, Secret `VAPID_PRIVATE_KEY`, and plain-text `VAPID_SUBJECT` beginning with `mailto:` or `https://`. The public key must decode to an uncompressed P-256 public key (65 bytes); the private key must decode to 32 bytes. Then enable both the global `push_enabled` setting and `feature_flag_web_push_delivery`. The feature flag defaults OFF.
6. Confirm the Worker can access Pi Platform verification (`https://api.minepi.com/v2/me`) and Pi Horizon.
7. The Worker applies a 10-attempt / 10-minute throttle to invalid bearer credentials on protected Center and legacy Admin routes, keyed by a SHA-256 hash of Cloudflare's trusted `CF-Connecting-IP`. Do not rely on this as a replacement for Cloudflare WAF/edge rules.

Do not paste `ADMIN_KEY`, Pi access tokens, passphrases, private keys, or other secrets into the HTML or repository.

## Admin Configuration feature flags

The Admin Center exposes server-enforced feature flags in **Gói & cấu hình**. They are stored in the non-secret `app_settings` table in the bound D1 database; keep a separate D1 database for each environment if Beta/Staging/Production must have independent flag values.

| Setting key | Default | Server-side effect |
|---|---:|---|
| `feature_flag_support_tickets` | ON | Gates ticket APIs and SLA policy APIs; hides the ticket navigation when OFF. |
| `feature_flag_wallet_reports` | ON | Gates Wallet CSV/XLSX export APIs; hides report navigation when OFF. |
| `feature_flag_staff_team_management` | ON | Disables staff-team CRUD and team membership management when OFF; existing teams and grants are preserved. |
| `feature_flag_scheduled_wallet_sync` | ON | Stops the global automatic Wallet Sync scheduler when OFF; it does not delete queued jobs or affect manual sync. |
| `feature_flag_telegram_delivery` | ON | Stops scheduled Telegram delivery and blocks new Telegram link-code/test sends when OFF; queued rows are retained. |
| `feature_flag_web_push_delivery` | OFF | Stops scheduled Web Push delivery and blocks new subscriptions when OFF; existing subscriptions are retained and can still be removed. |

These flags are additional release switches, not replacements for the operational settings `wallet_sync_auto_enabled`, `telegram_enabled`, and `push_enabled`. Web Push also requires VAPID configuration and the Push setting to be enabled. Changes through Admin Configuration are audited. Do not store ADMIN_KEY, Pi tokens, Telegram Bot Token, or VAPID private keys in `app_settings`.

## 3. D1 database prerequisites and migrations

**Important:** the repository now contains an additive wallet-core baseline (`0000_wallet_core.sql`) followed by Pi-auth/RBAC/notification migrations. The baseline creates the tables needed by a fresh wallet-focused Beta install.

Before applying migrations to an existing database:

1. Take a D1 backup/export.
2. Inspect the current schema and confirm the wallet tables exist.
3. Run the read-only queries in `docs/D1_PREFLIGHT.sql` (Query 1, Query 1A and Query 2) and save the output as the pre-migration baseline.
4. Confirm Query 1 and Query 1A report no missing columns. If Query 1A reports an incompatible existing `plans` or `app_settings` table, stop and reconcile it before migration 0006; `CREATE TABLE IF NOT EXISTS` will not retrofit it.
5. Apply migrations in order:
   - `migrations/0000_wallet_core.sql` (creates missing wallet-core tables; does not alter existing tables)
   - `migrations/0001_pi_auth.sql`
   - `migrations/0002_rbac_audit.sql`
   - `migrations/0003_notification_center.sql`
   - `migrations/0004_wallet_sync_progress.sql`
   - `migrations/0005_owner_transfer.sql` (adds the Owner transfer request table; no existing wallet/member rows are deleted)
   - `migrations/0006_plans_settings.sql` (creates the plan catalog and non-secret system settings; no wallet/history rows are modified)
   - `migrations/0007_telegram_delivery.sql` (adds Telegram link codes, templates and a separate outbox; legacy `telegram_queue` is untouched)
   - `migrations/0008_notification_delivery_settings.sql` (adds member delivery cadence, event preferences and report snapshots)
   - `migrations/0009_security_notification_templates.sql` (seeds safe Telegram templates for security alerts and system announcements)
   - `migrations/0010_web_push_delivery.sql` (adds Push settings, subscriptions and bounded delivery outbox; Push defaults OFF)
   - `migrations/0011_support_tickets.sql`
   - `migrations/0012_support_ticket_message_idempotency.sql`
   - `migrations/0013_support_ticket_sla.sql` (one-time additive SLA columns and policy tables)
   - `migrations/0014_wallet_sync_account_control.sql` (adds account plan code, per-plan cooldowns, account sync queue and worker lease)
   - `migrations/0015_support_ticket_sla_pause_resume.sql` (adds the additive SLA pause timestamp; does not rewrite existing tickets)
   - `migrations/0016_pi_auth_login_rate_limit.sql` (adds hashed trusted-edge-IP Pi login rate-limit state and cleanup index)
   - `migrations/0017_enforce_member_plan_wallet_limits.sql` (adds D1 triggers that enforce Member Wallet entitlements and block over-limit plan downgrades without deleting access rows)
6. Run Query 3 and Query 4 from `docs/D1_PREFLIGHT.sql`; confirm no required Beta columns are missing and existing wallet/history row counts have not decreased.
7. Run Query 5 and confirm the critical indexes are present.
8. After migrations 0007–0008, run Query 8 and confirm the Telegram delivery, preferences and report objects are present.
9. After migration 0010, run Query 9 and confirm all Web Push settings, subscription and outbox objects are present. Push remains disabled by default.
10. After migrations 0013–0015, run Query 12 and confirm SLA policy, due-date and pause fields are present. Do not invent or seed SLA targets; Owner/Admin configures them in Center.
11. After migration 0016, run Query 14 and confirm the rate-limit table, all four columns and its index are PRESENT.
12. After migration 0017, run Query 15 and confirm it returns zero Member accounts whose assigned Wallet count exceeds the plan wallet_limit.
13. Run Query 16 and confirm all five Member plan-limit D1 triggers are PRESENT.
14. Run Query 6 (`PRAGMA foreign_key_check`) after the complete migration sequence and confirm it returns no rows.
15. Verify `/api/health` returns `database_status: connected`; it intentionally no longer exposes internal table names.
16. Keep the backup until the first Beta acceptance test succeeds.

**Plan entitlement behavior:** Member Wallet assignments are limited by the assigned plan's wallet_limit. A plan downgrade or plan wallet_limit reduction is rejected while a Member has more Wallet links than the target limit; Admin must remove excess Member-to-Wallet links first. This preserves Wallet records and access links until an explicit Admin action. Member history responses show at most the plan's history_limit most-recent records; older history remains stored and is not deleted.

These migrations are additive. Do not drop/recreate D1, `wallets`, `wallet_history`, `wallet_effects`, balances, claimables, tokens, sync state, sync logs, or Telegram queue tables.

A brand-new empty D1 database can receive migrations 0000–0017; skip the pre-migration Query 1 and Query 2 because the wallet tables do not exist yet, then run all read-only Queries 3–16 after migrations. The baseline uses `CREATE TABLE/INDEX IF NOT EXISTS`; it will not retrofit columns into a pre-existing table. If an older table exists with a different shape, stop and reconcile that schema before deploying the Worker.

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

The Worker implements a `scheduled()` handler for bounded history enrichment, global Wallet Sync scheduling, Support Ticket SLA overdue evaluation, cleanup of expired authentication rate-limit records, and bounded Telegram/Web Push outbox delivery when their feature flags are enabled. Configure a Cloudflare Cron Trigger after reviewing D1/Horizon request volume. A one-minute trigger (`* * * * *`) is recommended so the server-side scheduler can honor the configured five-minute default Wallet Sync interval without adding avoidable delay; each invocation still processes bounded work. Confirm the trigger is attached to the correct Beta Worker in Cloudflare Dashboard before testing.

The Worker also creates/updates the additive `wallet_history_enrich_state` helper table and adds enrichment tracking columns to `wallet_history` when the scheduled enrichment path runs. Back up and inspect the existing schema before enabling Cron for the first time.

## 9. Smoke test before inviting users

- [ ] `GET /api/health` succeeds and returns `database_status: connected` without exposing schema details.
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
- [ ] Maintenance ON blocks Member/Staff while Owner/Admin can still sign in and turn maintenance OFF.
- [ ] Wallet Sync auto mode ON/OFF follows the Owner/Admin setting; Member Refresh reads stored data only; manual Sync enforces plan cooldown.
- [ ] Owner/Admin can create a category/priority SLA policy; deadlines appear on new tickets; waiting_member pauses and a Member reply resumes the clock.
- [ ] Member Wallet assignment is rejected when it exceeds plan wallet_limit; reducing a plan limit or downgrading a Member is blocked until excess Wallet access is removed; plan history_limit caps Member history without deleting stored rows.
- [ ] Pi login returns HTTP 429 on the 11th attempt from the same trusted edge IP inside 10 minutes.
- [ ] Invalid bearer credentials on protected Center/legacy Admin APIs return HTTP 429 after 10 failures from the same trusted edge IP; valid ADMIN_KEY remains usable.
- [ ] ADMIN_KEY can access Admin Center plans/settings, members/Wallet access, Staff/team, tickets/SLA, notification templates/delivery history, audit and Wallet reports; Owner-only permission grants/Owner transfer are denied.
- [ ] ADMIN_KEY receives HTTP 403 for personal notifications, preferences, daily reports, Telegram link status and Push status/subscription; its input is cleared after login/logout.
- [ ] Unexpected server errors return a generic message; API responses are no-store.

## 10. Known release blockers / limitations

- The baseline migration has a SQLite smoke test and a read-only Cloudflare D1 preflight script at `docs/D1_PREFLIGHT.sql`, but migrations 0000–0017 have not yet been applied to a real Cloudflare D1 database. Run the preflight against the intended Beta test database before applying migrations.
- The current Pi SDK sandbox flag and Mainnet Horizon setting must be verified as the intended Beta network combination.
- The legacy `ADMIN_KEY` wallet DELETE route is disabled and returns HTTP 405. Wallets must be disabled for tracking instead; existing history and related records are retained.
- Most route/unit tests use mocked D1. `tests/d1-integration.test.mjs` also runs the Worker against an isolated Miniflare D1 database, and the migration smoke test uses SQLite to verify idempotence/data preservation. These are not tests against the user's live Cloudflare D1 instance and are not full browser end-to-end tests.
- Automated test status is commit-specific. Before installation, inspect the Beta Wallet and RBAC GitHub Actions runs for the exact source commit being considered. A historical test count or a green workflow on an unmerged PR is not evidence that the deployed Worker or live D1 has been accepted.
- Do not deploy production Worker code or apply live D1 changes until backup, schema validation, and rollback/forward-fix steps are ready.


## Notification delivery, Web Push and reports — migrations 0007–0010

These features are merged into `main` and are included in the required migration sequence 0000–0017. Migration 0007 adds the separate Telegram outbox; migration 0008 adds member delivery settings/preferences and report snapshots; migration 0009 seeds safe templates; migration 0010 adds Web Push subscriptions/outbox (Push defaults OFF). Run Query 8 and Query 9 after applying the full sequence. This describes repository schema only; the user's live Cloudflare D1 has not been upgraded.

## Support Ticket and SLA schema — migrations 0011–0015

These features are merged into `main` and are included in the required migration sequence 0000–0017. Migrations 0011–0013 add tickets, message idempotency and SLA policy/deadline data; migration 0015 adds SLA pause/resume. Migration 0014 adds account-level Wallet Sync controls. Run Query 10 and Query 12 for ticket/SLA schema, Query 6 for foreign-key integrity, and Queries 15–16 for Member plan-limit triggers. Preserve all Wallet/history and legacy Telegram queue data. This is documentation only; no live D1 migration is authorized by this change.


### Shared ADMIN_KEY Admin session

- ADMIN_KEY can manage Admin Center resources, including plans, settings, Members/Wallet access, Staff assignments/teams, tickets/SLA, notification templates/announcements/delivery history, audit and Wallet reports.
- The key is a shared Admin identity with no individual Pi UID. Audit entries record the Admin role and null actor UID; use individual Pi Admin sessions where person-level attribution is required.
- Owner-only permission grants, Admin-role promotion/demotion and Owner transfer require a real Pi Owner session. Personal Telegram/Web Push channels and personal notification preferences are excluded.
- Keep the key only in Cloudflare Worker Secrets. Never paste it into GitHub, frontend source, D1 settings, or logs.


### Worker module inventory and deployment integrity

The API entry point is not standalone. Before any Beta deployment, verify that the Worker editor/project contains all five source modules and that each import resolves:

| File | Role |
|---|---|
| `PiMonitor_API_v2_5_0_dev.js` | ES module Worker entry point; routes, auth/RBAC, Wallet Sync and scheduled handler |
| `notification-center.mjs` | Telegram, notification preferences/templates, announcements and delivery outbox |
| `web-push.mjs` | VAPID, subscription management and Web Push delivery outbox |
| `report-export.mjs` | Time-zone-aware CSV/XLSX generation |
| `support-tickets.mjs` | Support Ticket and SLA business logic |

The repository currently does not include a Wrangler deployment configuration with the real Cloudflare D1 database ID. Do not invent a database ID or run a CLI deploy with a placeholder. For the first controlled Beta setup, use the Cloudflare Dashboard to bind the existing Beta D1 by its actual ID and add the five files above. A reproducible Wrangler config can be added once the target database ID and deployment environment are confirmed.


### Authentication abuse protection

- Pi access-token verification is limited to 10 attempts per trusted Cloudflare edge IP in a rolling 10-minute window.
- Invalid bearer credentials against protected Center and legacy Admin APIs have a separate 10-attempt / 10-minute per-edge-IP throttle. Valid Pi sessions and valid ADMIN_KEY requests are not counted as failures.
- Only namespaced SHA-256 hashes are stored in the migration-0016 rate-limit table. Client-supplied `X-Forwarded-For` is not trusted.
- Configure Cloudflare WAF/Rate Limiting as an additional perimeter layer before public Beta use; application throttles do not replace edge protection.


## Owner Dashboard and Pi monthly billing (additive migrations 0018–0019)

- Add `pi-billing.mjs` and `owner-admin.mjs` as separate sibling modules alongside the four existing modules.
- Keep `worker.js` and `PiMonitor_API_v2_5_0_dev.js` synchronized; both now include the billing and Owner routes.
- Apply `migrations/0018_pi_monthly_billing.sql` and then `migrations/0019_owner_dashboard.sql` only after confirming the existing D1 schema and prior migrations are compatible. These files intentionally use 0018–0019 to avoid colliding with existing migrations 0007–0017.
- Add Cloudflare Worker Secret `OWNER_ADMIN_KEY` (at least 32 random characters). Never put this key in the HTML or repository. Keep the existing `ADMIN_KEY`, `PI_API_KEY`, DB binding, PI_AUTH_ENABLED, PI_NETWORK, and Cron configuration unchanged.
- Publish `owner-dashboard.html` separately as a static page. The dashboard talks to the existing API Worker.
