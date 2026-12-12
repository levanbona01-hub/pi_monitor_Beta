# Pi Authentication — implementation contract
- Pi Browser SDK and official Pi Sign-In must both call the same backend verification endpoint.
- Backend verifies the access token with Pi Platform API GET /v2/me and trusts only the verified UID and username.
- Client-supplied UID/username are never identity evidence.
- Validate OAuth state and clear callback URL fragments immediately after extracting the access token.
- Issue a cryptographically random opaque application session; persist only its SHA-256 hash.
- Pending and suspended accounts are denied. New accounts default to pending until controlled activation policy is enabled.
- Never store access tokens, passphrases, private keys or API secrets.
- Keep ADMIN_KEY legacy access during transition; remove only after Pi-authenticated Admin and regression tests pass.
