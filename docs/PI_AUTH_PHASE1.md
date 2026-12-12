# Pi Auth – Phase 1 implementation notes

## Scope
- Keep the current ADMIN_KEY login and all existing wallet/history behavior.
- Add Pi SDK authentication for members.
- Verify every Pi access token on the Worker through `GET https://api.minepi.com/v2/me`.
- Use the verified Pi UID as the immutable member key; never trust a client-supplied UID or username.
- Issue a separate random, opaque Pi Monitor session token. Store only its SHA-256 hash in D1.
- New members begin as `pending`; an administrator activates them and may assign the `member` or `admin` role.
- Keep wallet access explicit through `pi_member_wallet_access`; do not expose the global wallet list to ordinary members.
- Never store the Pi access token or request passphrase/private keys.

## Additive D1 migration
Apply `migrations/0001_pi_auth.sql` to the existing `pi-monitoring-db`. It only creates new tables and indexes:
- `pi_auth_members`
- `pi_auth_sessions`
- `pi_member_wallet_access`

No existing table is altered or deleted.

## API flow
1. Frontend calls `Pi.authenticate(['username'], onIncompletePaymentFound)`.
2. Frontend sends only `accessToken` to `POST /api/auth/pi`.
3. Worker verifies the token against Pi Platform API `/v2/me`.
4. Worker upserts the verified UID/username. Pending or suspended accounts do not receive an application session.
5. Active accounts receive an opaque session token; only the hash is stored.
6. Member endpoints resolve the session and enforce member status and wallet assignments.
7. Admin-only member approval and role/assignment changes remain protected by the existing ADMIN_KEY until a Pi-authenticated admin is explicitly established.

## Safety
- Do not deploy to production until the migration, API tests, and Pi Browser login test pass.
- Do not remove or rename existing tables, wallet records, history, ADMIN_KEY, or existing routes.
- Keep the change isolated on `feature/pi-auth-notification-center`.
- Pi SDK production initialization must use `sandbox: false`; use the Pi Sandbox app and `sandbox: true` only for a separately configured test environment.
