# API Security Audit — Nexus Monitor Beta

**Date:** 2026-12-22 UTC  
**Scope:** Pi Auth, Admin Center, Wallet/Wallet Sync, Member/Staff access, notifications, Web Push, reports, Support Tickets/SLA, legacy ADMIN_KEY routes and shared ADMIN_KEY Admin Center actor.  
**Status:** Static route review and automated CI checks completed through the current Beta candidate. Migration 0017 is merged and covered by CI migration smoke tests; it has not been applied to Cloudflare D1 Beta. Cloudflare runtime validation and independent penetration review remain pending.

## Security controls verified in source

| Surface | Reviewed control |
|---|---|
| Pi authentication | Pi Platform verifies the access token; browser-supplied UID/role is not trusted. Sessions use random bearer tokens, store SHA-256 token hashes, expire after 30 days, and can be revoked. Inactive/suspended accounts cannot read sessions. |
| Authentication abuse | Pi login allows at most 10 attempts per trusted CF-Connecting-IP in a rolling 10-minute window. Invalid bearer credentials on protected Center and legacy Admin routes are separately throttled after 10 failures per trusted edge IP / 10 minutes. Both buckets store only SHA-256 hashes; caller-supplied X-Forwarded-For is not trusted. Expired rows are cleaned by the scheduled Worker. |
| Maintenance mode | All /api/center/* routes are gated while maintenance is enabled; Owner/Admin remain allowed, Member/Staff are blocked. Pi login also blocks non-Owner/Admin before issuing a session. |
| Member data | Notification, push subscription and ticket data are queried by authenticated UID. Ticket reads are limited to requester, permitted Staff scope, Admin permission or Owner. |
| Wallet data | Member access is tied to pi_member_wallet_access; Staff access requires direct assignment or active team scope plus the appropriate permission grant; Admin requires explicit grants; Owner is global. |
| Wallet Sync | Member Sync is account-level only, plan entitlement and cooldown are checked server-side, active jobs and D1 lease prevent duplicate work. Per-Wallet Member Sync is rejected. |
| Admin operations | Admin Center routes check explicit permissions; Owner-only actions (permission grants, Owner transfer authority) use separate checks. Wallet access reassignment requires both member and wallet permissions. |
| Reports | Exportable Wallets are filtered by both reports.view and reports.export at each Wallet scope; requested Wallet IDs are checked against the authorized set. |
| Support Tickets/SLA | Member ownership and Staff assignment/team scopes are enforced; internal notes are excluded from Member views. SLA policy CRUD is Owner/Admin-only (tickets.manage). |
| Legacy APIs | Legacy /api/admin/* and /api/wallets* routes remain protected by ADMIN_KEY; one-time Owner bootstrap requires ADMIN_KEY and refuses to run once an Owner exists. |
| Webhook | Telegram webhook uses its dedicated verification path; it is not treated as a public unauthenticated admin route. |

## Hardening merged

PR #83 merge commit: c581112fa69568e01a362e2f8af43e37b9b92c4a.

- 10-attempt / 10-minute Pi login throttle and a separate 10-attempt / 10-minute invalid Admin/Center bearer-credential throttle, both using only Cloudflare's trusted edge IP header; raw IP is not stored. Admin-key failures use a namespaced hash in the existing migration-0016 table; no new migration is required.
- Migration 0016 creates the rate-limit table and index; migration 0017 adds D1 triggers for Member Wallet plan limits.
- Scheduled cleanup removes rate-limit records older than one day.
- Unexpected server-side errors return a generic 500 message; bounded diagnostics are written to server logs. Explicit client errors retain their 4xx status.
- Malformed JSON is a 400 client error.
- Public /api/health no longer returns internal database table names.
- JSON responses include Cache-Control: no-store, X-Content-Type-Options: nosniff, and Referrer-Policy: no-referrer.
- D1 preflight QUERY 14 checks migration 0016 table/index presence; QUERY 15 reports Members exceeding plan wallet_limit; QUERY 16 verifies all five D1 entitlement triggers.
- Member Wallet assignment and account Sync reject over-limit accounts; plan downgrades and plan wallet_limit reductions are rejected until excess Wallet links are removed. Member history responses are capped by plan history_limit; underlying history rows are never deleted. D1 triggers backstop concurrent and legacy writes.

## Automated evidence

- PR #79 maintenance regression: Beta Wallet and RBAC exact-head CI PASS.
- PR #80 Wallet Sync: Beta Wallet and RBAC exact-head CI PASS; migration smoke through 0014.
- PR #81 Admin Runtime Settings: Beta Wallet and RBAC exact-head CI PASS.
- PR #82 Support Ticket SLA: Beta Wallet and RBAC exact-head CI PASS; migration smoke through 0015.
- PR #83 API hardening exact-head commit 2f7712ccf4d6abdd76c03025af40afd1cc9b4fb0: Beta Wallet run 50995371586 PASS; RBAC Team run 50995371886 PASS; migration smoke through 0016 and all automated tests PASS.
- PR #84 Member plan Wallet/history enforcement: merge commit 4c46b5eebb33e52eda6ec3fead706ba0566e04e5; Beta Wallet run 51001994513 PASS; RBAC Team run 51001994639 PASS; migration 0017 smoke PASS.
- PR #85 documentation refresh: merge commit 0be98edc0eb87d859ade4a4b5ae43f6d37a94227; Beta Wallet run 51003892903 PASS; RBAC Team run 51003892925 PASS.
- Tests include cross-account ticket isolation, role/scope enforcement, login throttling, ignored X-Forwarded-For, expired throttle window reset, generic 500 responses, public health schema concealment and no-store headers.

## Residual items before Beta acceptance

1. Cloudflare Dashboard must confirm the scheduled Cron Trigger is enabled and invokes the Worker at the intended cadence. The repository has no Wrangler deployment configuration or deployment workflow; no dashboard state can be inferred from GitHub.
2. Cloudflare edge/WAF rate limiting should be reviewed as an additional layer. The application-level login limiter is not a substitute for edge protection against distributed IPs.
3. Apply migrations 0000–0017 to a backed-up Beta/test D1 only after Owner authorizes the test operation; verify migration 0016 and QUERY 14, then QUERY 15 (zero over-limit Members) and QUERY 16 (all five migration-0017 triggers).
4. Deploy Worker to the Cloudflare Beta environment and smoke-test auth, RBAC, maintenance, Wallet Sync, notification delivery, Support Ticket SLA, scheduled cleanup and recovery.
5. Independent Codex/security review and penetration testing have not been evidenced. GPT static review is not represented as an independent approval.
6. Production remains untouched. No Worker deployment, live D1 migration, secret change or Cloudflare dashboard mutation was performed in this work.

## Audit conclusion

No confirmed cross-account exposure or permission bypass was identified in the reviewed code paths. The repository now has additional automated controls for login abuse, error disclosure and response caching. This is a source-level audit plus CI evidence, not a production security certification; Cloudflare configuration and live Beta tests remain mandatory.


## ADMIN_KEY Admin Center candidate — PR #88 (not merged)

- A valid Worker Secret `ADMIN_KEY` is recognized by the Pi session resolver as a dedicated Admin actor with `uid=null`, `role='admin'`, and an explicit internal marker. The key is checked server-side, invalid bearer attempts are throttled at 10 per trusted edge IP per 10 minutes, and it is not embedded in frontend assets or written to D1.
- The actor receives Admin-scoped permission checks across the Center. Explicit Wallet list/detail/sync/enrichment paths also recognize the key actor instead of incorrectly relying on a Pi UID or per-user permission-grant row. The UI skips personal notification/Telegram/Push reads for this actor while retaining Admin template and delivery-history access.
- Owner-only permission-grant administration, Owner role changes, and Owner transfer remain restricted to a real Pi Owner session. The UI hides the Owner-transfer page from Admin.
- Because the key is shared and has no Pi UID, audit records use `actor_role='admin'` with `actor_uid=NULL`; this preserves role/action evidence but cannot identify which human holding the shared key performed an action. Use individual Pi Admin accounts when person-level attribution is required.
- Personal in-app notifications, notification preferences/schedules, daily reports, Telegram link status, and Web Push subscription/status endpoints return 403 in the shared-key session; the UI does not call them. Global Push configuration and Admin notification templates/delivery history remain available. Admin notification templates, announcements, delivery history and configuration remain available.
- Admin feature flags are stored as non-secret `app_settings` values and checked server-side for Support Tickets, Wallet reports, staff-team management, scheduled Wallet Sync, Telegram delivery and Web Push delivery. Public config exposes only the safe flag states, never arbitrary settings or secrets.
- Exact-head tests for candidate `b85d9713fa2a88037b01da2f9992b1c10d4395bc`: Beta Wallet run `51013511620` SUCCESS; RBAC Team run `51013511563` SUCCESS; Pages validate run `51013511572` SUCCESS. The deployment job was skipped for this PR validation. UI personal-channel request isolation is additionally covered by inline UI regression assertions. Recheck CI on the final PR head after the current changes.
- PR #88 remains open and unmerged. No Cloudflare Worker deployment, D1 migration, secret mutation, or Production change is included.


### ADMIN_KEY identity and UI request isolation

- ADMIN_KEY is a shared administrative identity with `uid=NULL`. All Admin Center authorization must branch on the explicit server-generated marker, not infer a UID or fabricate a Pi member record.
- The UI now avoids personal in-app notification, Telegram link-status, notification-preference, personal schedule, Push subscription/status and daily-report requests when using ADMIN_KEY. It still loads the Admin-only notification template and delivery-history endpoints.
- Personal test-send/linking remains blocked for ADMIN_KEY. A real Pi Admin account is required for personal channels and per-person audit attribution.
- This is still source-level + automated CI evidence; live Cloudflare configuration and independent penetration review remain pending.
