# Pi Monitor — Wallet-focused Beta

Pi Monitor is being prepared as a wallet-first Beta for Pi Network. Node monitoring is intentionally deferred until the wallet Beta is installed, exercised, and accepted.

## Beta scope

- Pi Browser authentication with server-side token verification.
- Owner/Admin/Staff/Member access control.
- Wallet list with search, sorting, and pagination.
- Wallet creation, editing, enable/disable tracking, and safe data preservation.
- PI account balance, locked PI, Token balances, claimable balances.
- Transaction history with filters, cursor paging, and transaction detail.
- Manual sync, stored sync state/logs, and bounded manual history enrichment.
- Member-to-Wallet assignment and scoped Staff assignments/teams.
- Owner permission grant/revoke manager with allow/deny, scope, expiry, and audit records.
- In-app notification center and wallet activity notification hooks.

## v1.5 requirements baseline

- [Pi Monitor v1.5 — master specification (organized R1)](docs/PI_MONITOR_SPEC_V1_5.md) — full organized specification, with Node scope explicitly deferred.
- [Requirements traceability and Beta scope baseline](docs/V1_5_REQUIREMENTS_TRACEABILITY.md) — mandatory checklist for feature work, pull requests, milestones, and acceptance reviews.
- The user's explicit scope decision defers all Pi Node work in v1.5 sections 37 and 38 to a later phase. These are not Wallet Beta acceptance blockers.

## Repository entry points

| Component | File |
|---|---|
| Cloudflare Worker API | `PiMonitor_API_v2_5_0_dev.js` |
| Default entry point | `index.html` (redirects to the authenticated Nexus Center) |
| Authenticated multi-center UI | `Nexus_Monitor_Centers_v1.html` |
| Archived legacy wallet UI | `legacy-wallet-first.html` |
| Wallet core schema baseline | `migrations/0000_wallet_core.sql` |
| Pi authentication | `migrations/0001_pi_auth.sql` |
| RBAC and audit | `migrations/0002_rbac_audit.sql` |
| In-app notifications | `migrations/0003_notification_center.sql` |
| Wallet sync progress | `migrations/0004_wallet_sync_progress.sql` |

## Documentation

- [Beta completion plan](docs/BETA_COMPLETION_PLAN.md)
- [Beta installation and safety guide](docs/BETA_INSTALLATION.md)
- [Read-only D1 schema/data preflight SQL](docs/D1_PREFLIGHT.sql)
- [v1.5 master specification](docs/PI_MONITOR_SPEC_V1_5.md)
- [v1.5 requirements traceability](docs/V1_5_REQUIREMENTS_TRACEABILITY.md)

## Automated validation

The latest feature branch passed 78 JavaScript tests, including an isolated Miniflare D1 integration test, plus the SQLite migration smoke test. Run the suite with Node 22:

```sh
npm install --no-save miniflare@3
node --experimental-default-type=module --check PiMonitor_API_v2_5_0_dev.js
node --experimental-default-type=module --test tests/*.test.mjs
python tests/migration-smoke.py
```

Most route tests use mocked D1. The integration suite runs the Worker against an isolated Miniflare D1 database; the migration smoke test also checks SQLite idempotence. This is not a live remote Cloudflare D1 test or a full browser end-to-end test.

## Release safety

- Do not reset or recreate an existing D1 database.
- Back up and inspect existing D1 schema before applying migrations.
- Apply migrations in order, starting with `0000_wallet_core.sql`.
- Do not hard-delete wallets; the legacy delete endpoint is disabled.
- Never commit secrets, Pi access tokens, passphrases, or private keys.
- Do not deploy production resources until the documented preflight, backup, and release approval are complete.

## Deferred

Pi Node monitoring and all Node architecture/features covered by v1.5 sections 37 and 38 are deferred to a separate later phase by explicit user decision. Do not implement Node registration, heartbeat, health/status dashboards, Node Agent, multi-server Node ownership/lease/fencing, or Node failover/failback in Wallet Beta.
