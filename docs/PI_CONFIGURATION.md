# Pi Network Configuration — Pi Wallet Basic

This document defines the Pi configuration contract for the clean `pi-wallet-basic` branch.
Never commit secrets, access tokens, wallet private keys, or passphrases.

## 1. Pi Developer Portal

Configure the Pi app in the Developer Portal:

- App environment: **Testnet** for the current BASIC test payment flow.
- App domain: the exact HTTPS domain hosting the frontend.
- App ID: copy the public App ID assigned to this app. It identifies the Pi app; it is not an API secret.
- Developer Wallet: set the real receiving Developer Wallet in the Portal. Pi User-to-App payments are routed by Pi Network to this configured wallet.
- Domain validation: publish the exact validation key provided by the Portal at the required public path (normally `/validation-key.txt`). Do not invent the key or substitute the public wallet address.

## 2. Cloudflare Worker variables and secrets

Required binding:
- `DB`: D1 database binding for `pi-monitoring-db`.

Worker variables (not secrets):
- `PI_SANDBOX=true`: use Pi Testnet. Set to `false` only when deliberately moving to Mainnet.
- `PI_APP_ID`: public App ID from the Pi Developer Portal. Expose it only through the public configuration endpoint if the frontend needs to display/check it.

Worker Secrets:
- `PI_API_KEY`: Pi Platform server API key, used only by the Worker for server-side payment approval/completion and payment verification. Never send it to the browser.
- `OWNER_ADMIN_KEY`: Owner dashboard login key; use a randomly generated value of at least 32 characters. Never commit it or put it in frontend HTML.
- Do not create a permanent shared Pi access token. Each member's short-lived access token is received from Pi SDK at login and verified server-side against the Pi Platform `/me` endpoint. Do not persist it in D1 or logs.

## 3. Pi SDK and login

- Load the official SDK from `https://sdk.minepi.com/pi-sdk.js`.
- Initialize the SDK with the selected environment (`sandbox: true` for Testnet).
- Authenticate with the permissions actually needed by the app (login and payments).
- Send the returned `accessToken` to the Worker over HTTPS.
- The Worker must verify that token with the matching Testnet/Mainnet Pi Platform `/v2/me` endpoint. Never trust a UID or username supplied by the browser.

The App ID is managed by the Developer Portal app registration; do not invent an App ID or hardcode a placeholder as if it were valid.

## 4. Payment destination and deposit/reconciliation address

- The **Developer Wallet** configured in the Pi Developer Portal is the actual destination for User-to-App payments.
- The Owner dashboard's `app_wallet_address` is a public reference address used for display/reconciliation only. Saving it does not change the Developer Wallet in the Portal.
- Only store a public wallet address in D1. Never request or store a wallet secret seed, private key, or passphrase.
- Before activating BASIC, the Worker must verify the payment with Pi Platform using `PI_API_KEY`, check the expected plan, amount, destination/payment state and transaction, and make completion idempotent. A browser callback alone is never proof of payment.

## 5. Configuration readiness

The new Worker should report readiness without returning secret values:
- Pi environment (Testnet/Mainnet)
- App ID configured (yes/no)
- Pi API key configured (yes/no)
- Owner key configured (yes/no)
- public receiving/reference address configured (yes/no)
- database binding available (yes/no)

It must never return the contents of `PI_API_KEY`, `OWNER_ADMIN_KEY`, a member access token, or any private key.

## 6. Values that must be supplied from the owner's accounts

The previous repository code does not contain the actual Pi App ID, Pi API key, Portal validation key, Developer Wallet address, or Owner key. Obtain these from the Pi Developer Portal / Cloudflare and configure them in their designated locations. Do not copy secrets into GitHub issues, commits, source files, or chat.
