# Pi Monitor v1.5 — Identity and RBAC foundation
Status: HISTORICAL DESIGN NOTE — superseded for implementation status by `PiMonitor_API_v2_5_0_dev.js`, `Nexus_Monitor_Centers_v1.html`, `docs/V1_5_REQUIREMENTS_TRACEABILITY.md`, and `docs/BETA_COMPLETION_PLAN.md`. The statements below describe the original design/acceptance intent; they are not a current status report and must not be read as claiming that authentication/API enforcement is still unimplemented. Deployment and target-environment acceptance remain separate and must be verified from current evidence.

## Roles and centers
- Owner: exactly one Pi UID; protected highest authority. Owner designation is separate from the three everyday permission levels.
- Admin: explicitly delegated administrator; can be restricted by action and scope.
- Staff: employee with optional secondary job roles and explicit permission grants.
- Member: personal account and access only to own profile/preferences and linked resources.
Three centers: Admin Center (Owner/Admin), Staff Center, Member Center.

## Authorization rules
- Default deny. Every protected API endpoint must authenticate a server-issued session and check account status, permission code, scope and expiry in the Worker.
- Staff default scope is assigned members/teams/tickets/resources only. Assignment does not itself grant every action; permission and scope are both required.
- Members can only access resources linked to their UID. SQL queries must scope data server-side; never fetch global rows then filter in UI.
- Owner-only actions include Owner bootstrap/transfer and protected security overrides. Ordinary Admin/Staff APIs cannot grant Owner or demote/delete Owner.
- Deny grants override matching allows. No self-granting permissions; sensitive workflows avoid self-approval and use dual control where configured.
- Audit sensitive successes and denials. Audit records are append-only through application API design.

## Pi authentication
Use official Pi Browser SDK and Pi Sign-In, converging on one server verification path. Verify access token via GET https://api.minepi.com/v2/me; trust only returned UID/username. Never trust browser-supplied UID/username. Issue opaque random app session, store only SHA-256 hash. Never store Pi access tokens, passphrases, private keys or secrets.

## Staff scope
Staff can view/work only assigned members, assigned team members, tickets and resources, unless an explicit, scoped grant broadens read access. Staff cannot manage staff, change plans/system settings, approve refunds, alter grants or modify audit history by default.

## Safe migration and rollout
Migrations are additive and depend on the existing wallets table. Do not run on Production until schema inspection, backup, rehearsal and rollback/forward-fix plan are approved. Keep legacy ADMIN_KEY routes during transition. No Production D1 migration or Worker deployment in this phase.

## Acceptance tests
- Only one Owner exists; Owner protected from ordinary role APIs.
- Pending/suspended users cannot obtain/use sessions.
- Member A cannot read or mutate Member B data by changing IDs or calling APIs directly.
- Staff cannot access unassigned records or actions without permission grants.
- Expired grants/revoked sessions are denied; deny overrides allow.
- Sensitive permission changes create audit records; no application endpoint can alter/delete audit.
- Legacy routes and existing wallet/history data remain intact.
