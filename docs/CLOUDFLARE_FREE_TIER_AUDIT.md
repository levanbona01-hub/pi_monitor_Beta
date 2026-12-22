# Cloudflare Workers Free-tier audit — Nexus Monitor

Date: 2026-12-22  
Repository: `levanbona01-hub/pi_monitor_Beta`  
Audit branch: `free-tier-optimization`  
Base commit: `f5f6e0d32b5dbc7ac17c6cb85b150071177071d9`

## Scope

Static review of the Worker entrypoints, D1 schema/migrations, wallet history synchronization, history enrichment, Cron orchestration, Telegram/Web Push outboxes, support tickets, and report export.

This document distinguishes source-code findings from account-level measurements. No Cloudflare account analytics or live D1 database metrics were available during this review.

## Confirmed source-code findings

### 1. Effect persistence performed one D1 lookup per Effect

The original `storeEffects()` loop queried `wallet_history` once for every Effect, then inserted non-existing records. A Horizon page can contain up to 200 Effects (`PAGE_SIZE = 200`). This makes the lookup loop capable of exceeding the Workers Free D1 query allowance in one invocation.

Both `wallet_history` and `wallet_effects` declare `UNIQUE(wallet_id,effect_id)`, and the inserts already use `INSERT OR IGNORE`. The per-Effect pre-read is therefore redundant for idempotency.

**Change made on this branch:** remove the per-Effect SELECT loop and let the existing unique constraints plus `INSERT OR IGNORE` handle duplicates. Keep the two-table write and D1 batching behavior.

### 2. Scheduled enrichment performs broad aggregate work

`runScheduledEnrichment()` computes aggregate counts over `wallet_history` joined to enabled `wallets` on each run. It then selects a wallet with eligible rows and processes a bounded batch.

This aggregate can become expensive as history grows. Exact rows-read cost depends on the live database, SQLite query plan, and data distribution; it must be measured with D1 metrics and `EXPLAIN QUERY PLAN` against a representative database.

**Planned review:** replace repeated whole-history counting with indexed, bounded candidate selection or maintained counters, without changing enrichment eligibility/retry behavior.

### 3. Scheduled Wallet Sync processes up to three queued Wallets per invocation

The scheduled controller calls `processWalletSyncQueue(env,3)`. Each item can invoke a full Horizon sync, including external requests and D1 writes.

**Planned review:** budget each invocation by a small bounded amount of work and preserve queue fairness, manual priority, lease recovery, and retry semantics.

### 4. Enrichment performs separate D1 writes per processed history row

For each candidate row, enrichment persists updates to history/effect records. The current automatic batch limit is bounded, but multiple writes and Horizon calls can accumulate in one Cron invocation.

**Planned review:** batch compatible D1 writes and tune the automatic batch independently from manual user-requested limits.

### 5. Notification outboxes need invocation-level budgeting

Telegram and Web Push processing claim and update outbox rows individually. A batch size that is safe for an external provider can still be too large for D1 query/subrequest/CPU budgets.

**Planned review:** cap per-invocation deliveries, batch state updates where safe, and keep retry/backoff/idempotency behavior intact.

### 6. Retention and database growth need an explicit policy

Wallet history, balance snapshots, sync logs, audit records, notification records, and delivery outboxes have different retention requirements. The audit did not authorize deleting wallet history or existing user data.

**Planned review:** define retention separately for operational logs and expired delivery records. Never delete wallet history as an incidental quota optimization.

### 7. Report export is memory/CPU sensitive

The XLSX exporter builds the workbook and ZIP output in memory and supports a bounded export size. Large exports should be load-tested against Worker CPU and memory constraints.

## Safety constraints

- Do not drop, recreate, truncate, or reset the existing D1 database.
- Do not delete wallet history or transaction records.
- Do not change account-level wallet limits, sync cooldowns, roles, permissions, maintenance-mode behavior, or notification semantics as part of resource optimization.
- Do not deploy to Cloudflare from this branch.
- Keep `worker.js` and `PiMonitor_API_v2_5_0_dev.js` synchronized.
- All changes remain on `free-tier-optimization` until reviewed and explicitly approved for merge.

## Validation still required

- Run the full GitHub Actions test suite on this branch.
- Run migration smoke tests and D1 integration tests.
- Add regression tests for idempotent Effect ingestion and bounded queue processing.
- Verify query plans and rows read using a representative D1 database.
- Measure real CPU time, subrequests, request counts, D1 rows read/written, and database size from the Cloudflare dashboard after a controlled test.
