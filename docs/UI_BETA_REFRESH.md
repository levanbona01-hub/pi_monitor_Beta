# Nexus Monitor — Wallet Beta UI Refresh

**Date:** 2026-12-22 UTC  
**Repository:** `levanbona01-hub/pi_monitor_Beta`  
**Specification:** `DAC_TA.md` and `docs/PI_MONITOR_SPEC_V1_5.md`  
**Scope:** Wallet Beta only. Pi Node and sections 37–38 remain deferred.

## Design goals

- Provide distinct role-based entry points for Member Center, Staff Center and Admin Center without implying that frontend navigation grants permissions.
- Keep Worker APIs and D1 as the source of truth. Do not create demo balances, fake service-health states or sample records in production UI.
- Make the interface usable on desktop, tablet and mobile, including compact horizontal navigation and scrollable data tables.
- Preserve existing API routes, form IDs, event handlers and data workflows while improving presentation to reduce regression risk.
- Clearly identify the interface as Wallet Beta; do not label the Cloudflare service as connected until an actual request succeeds.

## Changes in this refresh

1. Reworked the sign-in panel and ADMIN_KEY disclosure. Kept Pi login and one-time Owner bootstrap controls and their existing IDs.
2. Replaced the visual system with a consistent dark operations-console theme, improved spacing, contrast, focus states, table readability and responsive breakpoints.
3. Reworked the application header with a Beta label and retained identity, refresh and logout controls.
4. Grouped navigation into Overview, People & Access, Operations, System Administration and Account sections; groups only render entries allowed by the current role and feature flags.
5. Added semantic navigation labeling, current-page state and reduced-motion support.
6. Added a live runtime status panel on Overview that calls the real public `GET /api/health` endpoint and displays only returned Worker version and D1 connectivity; failed requests display “Chưa xác minh”, never a fabricated green state. Cron Trigger/WAF are explicitly not inferred from this endpoint.\n7. Preserved Wallet, Member, Staff, Notification Center, Support Ticket/SLA, Audit, Plans/Settings, Reports and Owner-transfer page logic.

## Security and scope invariants

- Backend RBAC remains authoritative; hiding a navigation item is not an authorization control.
- ADMIN_KEY remains a shared Admin actor with no Pi UID. Owner-only permission grants, Admin-role changes and Owner transfer remain unavailable to that identity.
- Owner transfer navigation is shown only to a real Owner.
- Maintenance mode behavior, account-level Wallet Sync and per-plan cooldowns remain server-enforced.
- No secrets or API credentials are embedded in the UI.
- No Pi Node menu, Node dashboard, multi-server management or Node connector is included in Wallet Beta.

## Validation status

- Source branch: `feature/cloudflare-beta-ui-refresh-2026-12-22`.
- UI redesign commit: `c8a543a82c1cdb8644a82bd878842d8b7df5b28f`.\n- Runtime health panel follow-up commit: `9b0a7a5b09e3ef24bdafb7785cd9bee366702085`.
- GitHub Pages validation, Beta Wallet tests and RBAC tests must pass on the final PR head before merge.
- No Cloudflare deployment or live D1 migration has occurred as part of this UI refresh.
- Browser acceptance against the actual Beta Worker/D1 remains an Owner test after Cloudflare setup.

## Cloudflare test handoff

Use `docs/BETA_INSTALLATION.md` for the Worker module inventory, D1 preflight and migrations 0000–0017, Worker variables/secrets, Pi Sandbox/Testnet configuration, Cron responsibilities and smoke-test checklist. Do not deploy only the Worker entry point. Do not run migrations against an existing D1 before backup and read-only preflight. Do not touch Production.


## Runtime health and regression coverage follow-up

- Overview now calls the real public `GET /api/health` endpoint without attaching a Pi session or ADMIN_KEY. It renders only the returned Worker version and D1 connection state; request failure is shown as “not verified”.
- The UI explicitly states that Cron Trigger and WAF are not reported by this health endpoint and must be checked in Cloudflare Dashboard.
- Added an automated UI regression test covering grouped navigation, live Worker health, D1 status, Beta labeling and exclusion of deferred Node branding.
- Latest source/test commit at this checkpoint: `c8ec206499a8b159737ca1573dab959953a358ff`; final CI is pending.


## Exact-head CI result

- Code/test head validated: `fd2c964e93139b4dc97cb3424b8a692a1ed131cd`.
- Beta Wallet run `51019578300`: SUCCESS — 151/151 tests, 0 failures; migrations 0000–0017 SQLite smoke, indexes, foreign keys and Wallet/history preservation passed.
- RBAC Team run `51019577955`: SUCCESS — 151/151 tests, 0 failures; migration smoke passed.
- GitHub Pages UI Preview run `51019577935`: SUCCESS; PR deploy job skipped by design.
- PR #89 remains open/unmerged for Owner approval. Cloudflare browser acceptance and deployment remain pending.
- If documentation-only commits are added after this validated head, rerun exact-head CI before merge.
