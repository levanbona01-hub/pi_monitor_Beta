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
Support both official Pi login entry points with one backend verification path.

### Pi Browser SDK
1. Load `https://sdk.minepi.com/pi-sdk.js` and initialize `Pi.init({ version: '2.0', sandbox: false })` in production.
2. Frontend calls `Pi.authenticate(['username'], onIncompletePaymentFound)`.
3. Frontend sends only the returned `accessToken` to `POST /api/auth/pi`.

### Standard browser: Pi Sign-in
1. Register/enable Pi Sign-in for the app in the Pi Developer Portal; configure the production domain and exact redirect URI. The assigned `client_id` is public configuration.
2. Start the official OAuth authorization flow with a cryptographically random `state`; validate the returned state on callback.
3. Read the short-lived `access_token` from the callback fragment, immediately clear the fragment from browser history, and send only that token to `POST /api/auth/pi`.

### Shared backend verification and session
4. Worker verifies the token against Pi Platform API `GET https://api.minepi.com/v2/me` and trusts only the returned UID/username.
5. Worker upserts the verified UID/username. Pending or suspended accounts do not receive an application session.
6. Active accounts receive an opaque, random application session token; only its SHA-256 hash is stored.
7. Member endpoints resolve the session and enforce member status and wallet assignments.
8. Admin-only member approval and role/assignment changes remain protected by the existing ADMIN_KEY until a Pi-authenticated admin is explicitly established.

Do not send username or UID supplied by the browser as proof of identity. The Pi access token is used only for server verification and is never persisted.

## Safety
- Do not deploy to production until the migration, API tests, and Pi Browser login test pass.
- Do not remove or rename existing tables, wallet records, history, ADMIN_KEY, or existing routes.
- Keep the change isolated on `feature/pi-auth-notification-center`.
- Pi SDK production initialization must use `sandbox: false`; use the Pi Sandbox app and `sandbox: true` only for a separately configured test environment.
