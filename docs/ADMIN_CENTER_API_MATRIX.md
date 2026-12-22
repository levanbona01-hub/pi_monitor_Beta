# Admin Center API Coverage Matrix

> Candidate snapshot: PR #88, branch `feature/admin-key-full-admin-2026-12-22`. This document describes the branch candidate; it is not active on `main` until PR #88 is merged and the Worker is deployed.

## Admin-scoped API surface

| Area | API routes | Admin Key |
|---|---|---|
| System configuration | `GET/PATCH /api/center/admin/settings` | Full access; changes are audited. |
| Plans | `GET/POST /api/center/admin/plans`, `PATCH /api/center/admin/plans/{id}` | Create, edit, publish/unpublish, activate/deactivate. |
| Members | `GET /api/center/admin/members`, `PATCH /api/center/admin/members/{uid}` | Manage Member/Staff accounts and assign plans. Cannot create another Admin or change Owner. |
| Member Wallet access | `GET/PUT /api/center/admin/members/{uid}/wallets` | View and update Wallet access subject to the member plan limit. |
| Wallet operations | `GET /api/center/wallets`, `GET /api/center/wallets/{id}`, `GET /api/center/wallets/{id}/sync-status`, `POST /api/center/wallets/{id}/sync`, `POST /api/center/wallets/{id}/enrich-history` | Full Admin view/manage access; the shared-key actor is explicitly handled in routes that otherwise require a Pi UID or permission grant. |
| Wallet administration | `POST /api/center/admin/wallets`, `PATCH /api/center/admin/wallets/{id}` | Add and edit Wallet records. Permanent deletion remains disabled to protect history. |
| Staff directory and assignment | `GET /api/center/admin/staff-directory`, `GET/POST /api/center/admin/staff-assignments`, `DELETE /api/center/admin/staff-assignments/{staff_uid}/{member_uid}` | Admin-scoped access. Staff's own ticket/Wallet scope remains enforced. |
| Staff teams | `GET/POST /api/center/admin/staff-teams`, `PATCH/DELETE /api/center/admin/staff-teams/{id}`, `GET/POST/DELETE /api/center/admin/staff-teams/{id}/members` | Full team management while the `staff_team_management` flag is enabled. |
| Support tickets | `GET /api/center/tickets`, `GET /api/center/tickets/options`, `GET/PATCH /api/center/tickets/{id}`, message routes | Admin can view/manage tickets. Ticket creation from a personal account remains Member-only. |
| Ticket SLA | `GET/POST /api/center/admin/ticket-sla-policies`, `PATCH/DELETE /api/center/admin/ticket-sla-policies/{id}` | Admin-scoped access while `support_tickets` is enabled. |
| Notification templates and delivery | `GET/POST /api/center/admin/notification-templates`, `POST /api/center/admin/notification-templates/preview`, `POST /api/center/admin/notification-templates/{id}/activate`, `GET /api/center/admin/notification-deliveries` | Manage templates and view delivery history. Personal test-send/linking requires a real Pi user session. |
| System announcements | `POST /api/center/admin/notifications/announcements` | Admin can publish system announcements. |
| Audit | `GET /api/center/admin/audit` | Admin can inspect audit records. Permission denials from the shared key are deduplicated even though its UID is null. |
| Wallet reports | `GET /api/center/reports/export-options`, `GET /api/center/reports/wallet-history.csv`, `GET /api/center/reports/wallet-history.xlsx` | Admin can export authorized Wallet reports while `wallet_reports` is enabled. |

## Owner-only boundaries

- `GET/POST /api/center/admin/permission-grants` and grant deletion remain Owner-only.
- Owner transfer request/accept/reject/cancel remains Owner-only.
- Changing a Member/Staff role to Admin, or changing the Owner role, remains Owner-only.
- The Owner-transfer navigation is not shown to Admin users.
- A real Pi Owner session is required for these operations; ADMIN_KEY does not impersonate Owner.

## Shared ADMIN_KEY identity limits

- A valid ADMIN_KEY is validated server-side and resolves to `role='admin'`, `uid=null`, with a dedicated internal marker.
- It is a shared administrative identity, not an individual Pi account. Audit records show the Admin role but cannot attribute actions to a specific human Pi UID.
- It can manage Admin Center resources but cannot link personal Telegram/Web Push channels or change personal notification preferences. Those personal operations require a real Pi session.
- Invalid bearer credentials on protected Center and legacy Admin routes are throttled after 10 failures per trusted Cloudflare edge IP / 10 minutes using a namespaced SHA-256 hash in the existing migration-0016 table. Valid key requests are not counted.
- The key remains a Cloudflare Worker Secret. It is never embedded in frontend code or written to D1.

## Server-enforced feature flags

Stored in `app_settings`, with defaults and behavior documented in `BETA_INSTALLATION.md`:

- `feature_flag_support_tickets`
- `feature_flag_wallet_reports`
- `feature_flag_staff_team_management`
- `feature_flag_scheduled_wallet_sync`
- `feature_flag_telegram_delivery`
- `feature_flag_web_push_delivery`

The public config exposes only these safe boolean states. Admin settings changes are written to the audit log. Use a separate D1 database for each environment that needs independent flag values.

## Automated verification

The D1 integration suite covers ADMIN_KEY access to plans/settings, members and plan assignment, Member Wallet access, Wallet list/detail/sync status, staff directory/teams/assignments, ticket and SLA APIs, notification templates/announcements/delivery history, Wallet reports, feature-flag enforcement, Owner-only denial, and audit deduplication. The UI suite checks inline JavaScript syntax, Owner-only navigation, feature flag controls and personal-notification boundaries.

This matrix is source-level coverage, not proof of live Cloudflare deployment. The Worker must still be deployed to the intended Beta environment and smoke-tested against the intended D1 database before acceptance.


### Personal-only API boundary for ADMIN_KEY

The shared key is not a Pi member and must not read or mutate per-user records. These personal endpoints are denied for ADMIN_KEY: `/api/center/notifications`, `/api/center/notifications/read-all`, `/api/center/notifications/{id}/read`, `/api/center/notification-preferences`, `/api/center/notification-settings`, `/api/center/reports/daily`, `/api/center/telegram/link-status`, `/api/center/telegram/link-code`, `/api/center/telegram/link`, `/api/center/push/status`, and `/api/center/push/subscription`. They return HTTP 403 when the route is enabled; a disabled Telegram/Web Push feature flag may return HTTP 404 before identity evaluation. The public/global Push configuration endpoint remains readable; Admin templates, announcements and delivery history use their dedicated Admin endpoints.
