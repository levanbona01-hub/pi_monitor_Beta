# Pi Network Configuration — Pi Wallet Basic

This document defines the Pi configuration contract for the clean `pi-wallet-basic` branch.
Never commit secrets, access tokens, wallet private keys, or passphrases.

## Authentication mode used by this branch

The current frontend uses the Pi SDK flow `Pi.init()` + `Pi.authenticate()`, then the Worker verifies the returned user access token through `GET /v2/me`. This flow does **not** use OAuth Redirect URLs or the OAuth Auth Client ID. The configured `PI_APP_ID` is therefore optional and is reported only as an optional OAuth setting; it is not required for the current SDK login.

If the app is deliberately migrated to Pi Sign-In OAuth later, use the OAuth Client ID and register the exact verified redirect URI for that OAuth callback. Do not assume that a Pages home-page URL is automatically the correct callback URI.

## 1. Pi Developer Portal

Configure the Pi app in the Developer Portal:

- App environment: **Testnet** for the current BASIC test payment flow.
- App domain: the exact HTTPS domain hosting the frontend.
- Pi Sign-In OAuth Client ID: only needed if the app uses the OAuth redirect flow. It is not needed by the current Pi SDK `Pi.authenticate()` login.
- Developer Wallet: set the real receiving Developer Wallet in the Portal. Pi User-to-App payments are routed by Pi Network to this configured wallet.
- Domain validation: publish the exact validation key provided by the Portal at the required public path (normally `/validation-key.txt`). Do not invent the key or substitute the public wallet address.

## 2. Cloudflare Worker variables and secrets

Required binding:
- `DB`: D1 database binding for `pi-monitoring-db`.

Worker variables (not secrets):
- `PI_SANDBOX=true`: use Pi Testnet. Set to `false` only when deliberately moving to Mainnet. This legacy variable controls the Pi app network and Horizon/payment network selection; it does **not** mean the Pi SDK Sandbox.
- `PI_APP_ID`: optional OAuth Client ID. It is not used by the current Pi SDK login flow; it may remain configured but is not required.

Worker Secrets:
- `PI_API_KEY`: Pi Platform server API key, used only by the Worker for server-side payment approval/completion and payment verification. Never send it to the browser.
- `OWNER_ADMIN_KEY`: Owner dashboard login key; use a randomly generated value of at least 32 characters. Never commit it or put it in frontend HTML.
- Do not create a permanent shared Pi access token. Each member's short-lived access token is received from Pi SDK at login and verified server-side against the Pi Platform `/me` endpoint. Do not persist it in D1 or logs.

## 3. Pi SDK and login

- Load the official SDK from `https://sdk.minepi.com/pi-sdk.js`.
- For the registered hosted App URL (`pi-monitor-dashboard.levanbona01.workers.dev`), initialize the SDK with `sandbox: false` even when the registered Pi app network is Testnet. The SDK `sandbox` flag is only `true` when opening the special `sandbox.minepi.com` development URL. Await `Pi.init()` before calling `Pi.authenticate()`.
- Authenticate with the permissions actually needed by the app (login and payments).
- Send the returned `accessToken` to the Worker over HTTPS.
- The Worker verifies that token with `GET https://api.minepi.com/v2/me` using `Authorization: Bearer <accessToken>`. The Pi Platform `/me` verification endpoint is separate from the Horizon Testnet/Mainnet endpoints used for wallet ledger reads. Never trust a UID or username supplied by the browser.

The App ID is managed by the Developer Portal app registration; do not invent an App ID or hardcode a placeholder as if it were valid.

## 4. Payment destination and deposit/reconciliation address

- The **Developer Wallet** configured in the Pi Developer Portal is the actual destination for User-to-App payments.
- The Owner dashboard's `app_wallet_address` is a public reference address used for display/reconciliation only. Saving it does not change the Developer Wallet in the Portal.
- Only store a public wallet address in D1. Never request or store a wallet secret seed, private key, or passphrase.
- Before activating BASIC, the Worker must fetch the payment from Pi Platform using `PI_API_KEY`, verify the payer UID, user-to-app direction, Testnet/Mainnet network, plan metadata, exact amount, non-cancelled state, verified blockchain transaction and matching TxID. The Worker then completes the payment server-side and activates the subscription idempotently. The Owner dashboard address is only a reference and is not treated as the authoritative Developer Wallet destination.
- The frontend must pass `onIncompletePaymentFound` to `Pi.authenticate()`. After Pi authentication resolves, the frontend sends only the incomplete payment identifier through the authenticated member session. The recovery endpoint fetches the payment itself using the Server API Key and checks that it belongs to the signed-in Pi UID; it does not trust payment fields supplied by the browser.

## 5. Configuration readiness

The new Worker should report readiness without returning secret values:
- Pi environment (Testnet/Mainnet)
- OAuth Client ID configured (optional yes/no)
- Pi API key configured (yes/no)
- Owner key configured (yes/no)
- public receiving/reference address configured (yes/no)
- database binding available (yes/no)

It must never return the contents of `PI_API_KEY`, `OWNER_ADMIN_KEY`, a member access token, or any private key.

## 6. Values that must be supplied from the owner's accounts

The previous repository code does not contain the actual Pi App ID, Pi API key, Portal validation key, Developer Wallet address, or Owner key. Obtain these from the Pi Developer Portal / Cloudflare and configure them in their designated locations. Do not copy secrets into GitHub issues, commits, source files, or chat.
