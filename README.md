# Pi Monitor — Wallet-focused Beta

Pi Monitor is being prepared as a wallet-first Beta for Pi Network. Node monitoring is intentionally deferred until the wallet Beta is installed, exercised, and accepted.

## ĐẶC TẢ — TÀI LIỆU GỐC ĐỂ ĐỐI CHIẾU

**Mở [DAC_TA.md](DAC_TA.md) trước khi phát triển hoặc kiểm tra bất kỳ chức năng nào.** Đây là lối vào nhanh tới đặc tả tổng thể và checklist nghiệm thu đang được duy trì trên GitHub.

### Quyết định phạm vi đã xác nhận

- Hoãn toàn bộ Pi Node sang giai đoạn phát triển sau.
- Hoãn toàn bộ mục 37 và mục 38 của đặc tả v1.5 sang giai đoạn sau.
- Không phát triển Node Monitor, Node Agent, Node heartbeat/health, Node dashboard, Node failover/failback hoặc hạ tầng đa máy chủ dành cho Node trong Wallet Beta.
- Các yêu cầu Wallet, bảo mật, xác thực, phân quyền, dữ liệu, đồng bộ Wallet, audit và nền tảng dùng chung vẫn phải thực hiện theo đặc tả; không được lấy lý do hoãn Node để bỏ qua chúng.
- Chỉ mở lại phạm vi Node khi Owner xác nhận rõ ràng.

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
- Two-party Pi Owner transfer with recipient confirmation, expiry, atomic role change, and audit trail.

## v1.5 requirements baseline

- [ĐẶC TẢ PI MONITOR — bản tổng thể đã sắp xếp](docs/PI_MONITOR_SPEC_V1_5.md)
- [Requirements traceability and Beta scope baseline](docs/V1_5_REQUIREMENTS_TRACEABILITY.md) — checklist bắt buộc cho feature, pull request, milestone và nghiệm thu.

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
| Owner transfer workflow | `migrations/0005_owner_transfer.sql` |
| Plans and system settings | `migrations/0006_plans_settings.sql` |

## Documentation

- [ĐẶC TẢ — mở tại đây](DAC_TA.md)
- [Beta completion plan](docs/BETA_COMPLETION_PLAN.md)
- [Beta installation and safety guide](docs/BETA_INSTALLATION.md)
- [Read-only D1 schema/data preflight SQL](docs/D1_PREFLIGHT.sql)
- [v1.5 master specification](docs/PI_MONITOR_SPEC_V1_5.md)
- [v1.5 requirements traceability](docs/V1_5_REQUIREMENTS_TRACEABILITY.md)

## Automated validation

Automated validation is recorded by GitHub Actions against an exact commit SHA. Do not use a fixed test count copied into this README as current evidence: counts change as tests are added, and a green PR workflow does not prove that the PR is merged, deployed, or accepted in Cloudflare. Check the current Beta Wallet and RBAC workflow runs for the exact `main` or PR head before reporting test status. Live Cloudflare D1 and Pi Browser acceptance remain separate release gates. Run the suite with Node 22:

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
