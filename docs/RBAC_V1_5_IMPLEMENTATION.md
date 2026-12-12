# Pi Monitor v1.5 — Identity, RBAC and Audit Implementation

Status: design/implementation contract for the development branch. This document does not claim that Pi Auth or RBAC is already functional or deployed.

## Product roles and centers

- **Owner**: exactly one Pi UID; highest authority and sole authority for ownership transfer and initial Owner bootstrap.
- **Admin**: administrator accounts explicitly authorized by Owner. Admin permissions may be restricted by resource/action.
- **Staff**: employee accounts with one or more job roles and scoped grants. Staff Center is a work console, not a copy of Admin Center.
- **Member**: ordinary Pi account, access only to its own profile, subscriptions, notifications, and explicitly linked resources.

The three user-facing centers are Member Center, Staff Center, and Admin Center. Owner and Admin share Admin Center but the Owner has protected authority that cannot be granted to another account by ordinary role-management endpoints.

## Authorization model

1. Every protected API request authenticates a Pi Monitor session and resolves the member from the server-side session hash.
2. The API checks account status, role, permission code, scope and expiry on every request. UI menu hiding is never an authorization boundary.
3. Default deny. A Staff account has no global data access unless a specific grant says so.
4. Staff may see/work only on assigned members, teams, tickets or resources. Assignment alone does not grant every action; the permission code is also required.
5. Admin permissions are explicit and auditable. Owner-only actions include initial ownership bootstrap/transfer, granting Owner, changing protected security controls, and overriding an Admin restriction.
6. Members can access only their own profile and notification preferences and Wallet/Node resources linked to their UID. No global wallet list.
7. Denials and sensitive successful operations are written to audit log. Audit rows are append-only through application design; no staff API may update/delete them.
8. Avoid self-approval for sensitive actions. Require a second authorized approver where policy says dual control.
9. Expired/revoked sessions and suspended/pending users are denied. Pi access tokens are verified against Pi Platform API and are never stored or logged.

## Permission catalog and scopes

Permission codes use `resource.action`, e.g. `wallets.view`, `members.approve`, `payments.refund_approve`. Scope types currently modeled: `global`, `team`, `member`, `wallet`, `node`, `ticket`. API handlers must map each endpoint to an allowlisted permission and enforce the scope in the SQL query itself; do not fetch all rows and filter only in the browser.

Staff secondary job roles are descriptive bundles, not an authorization bypass. The effective permission is the intersection of:
- active account status,
- assigned role/permission,
- explicit allow grant,
- no matching deny grant,
- resource scope/assignment,
- grant expiry.

## Initial owner and safe migration

- The first Owner must be established through a one-time, controlled bootstrap after verifying the Pi UID out-of-band. Never infer Owner from the first login or a client-supplied UID.
- No Owner UID or secret is hard-coded in frontend code or committed to the repository.
- Migration `0001_pi_auth.sql` is not yet applied to Production. Its role CHECK constraint must support `owner`, `admin`, `staff`, and `member`.
- Migration `0002_rbac_audit.sql` adds permission catalog, scoped grants, staff teams/assignments and audit log. It does not alter or delete legacy wallet/history data.
- Do not apply either migration to Production until schema compatibility, backup, migration rehearsal and rollback/forward-fix plan are approved.

## Pi authentication and sessions

- Support the official Pi Browser SDK and Pi Sign-In entry points, converging on one server-side token verification path.
- Verify the Pi access token with `GET https://api.minepi.com/v2/me`; trust only the returned UID and username.
- Never accept browser-supplied UID/username as proof of identity.
- Issue a cryptographically random opaque Pi Monitor session token. Store only its SHA-256 hash in D1.
- Validate OAuth state; immediately clear callback URL fragments after extracting the access token.
- Never request or store Pi passphrases, wallet private keys, Pi access tokens or API secrets.

## Staff scope policy

Default Staff policy is **assigned scope only**:
- Staff can look up a member only if assigned to that member, assigned to a team containing that member, or explicitly granted a permitted broader read scope.
- A staff member can perform only actions for which they have an unexpired permission grant.
- Refund approval, plan configuration, staff management, system configuration, privacy deletion and audit retention are denied by default to Staff.
- Staff cannot grant permissions, modify their own grants, approve their own sensitive work, or alter audit records.

## Audit requirements

Record actor UID/role, action, target, scope, request ID, outcome, reason and minimal before/after snapshots for role changes, permission changes, member status changes, wallet assignments, configuration changes and sensitive operations. Do not log access tokens, session tokens, API keys, passphrases, private keys or unnecessary personal data.

## Acceptance tests before enabling

- One and only one Owner can exist.
- Owner cannot be demoted/deleted through ordinary Admin/Staff endpoints.
- Pending/suspended accounts cannot obtain or use a session.
- Member A cannot read or mutate Member B's data by changing IDs or calling endpoints directly.
- Staff cannot access unassigned members/resources or exceed action grants.
- A deny grant overrides an allow grant at the same or broader applicable scope.
- Expired grants and revoked sessions are denied.
- All sensitive authorization changes generate audit entries.
- Audit records cannot be changed/deleted through application APIs.
- Legacy ADMIN_KEY routes remain available during migration; no production cutover until Pi Auth and RBAC tests pass.
