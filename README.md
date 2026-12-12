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

## Automated validation

The latest feature branch passed 65 JavaScript tests plus the SQLite migration smoke test. Run the suite with Node 22:

```sh
node --experimental-default-type=module --check PiMonitor_API_v2_5_0_dev.js
node --experimental-default-type=module --test tests/*.test.mjs
python tests/migration-smoke.py
```

The route tests use mocked D1. The migration smoke test uses in-memory SQLite. Neither substitutes for a live Cloudflare D1 integration test or browser end-to-end test.

## Release safety

- Do not reset or recreate an existing D1 database.
- Back up and inspect existing D1 schema before applying migrations.
- Apply migrations in order, starting with `0000_wallet_core.sql`.
- Do not hard-delete wallets; the legacy delete endpoint is disabled.
- Never commit secrets, Pi access tokens, passphrases, or private keys.
- Do not deploy production resources until the documented preflight, backup, and release approval are complete.

## Deferred

Node registration, heartbeats, Node status dashboards, and Node Agent deployment are post-wallet-Beta work.
