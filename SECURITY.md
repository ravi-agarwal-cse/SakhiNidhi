# Security Policy

## Reporting a vulnerability

SakhiNidhi handles SHG financial records and member personal information. Please report suspected vulnerabilities privately to `security@sakhinidhi.org`; include affected versions and steps to reproduce, and allow time for remediation before public disclosure.

## Security boundaries

- MongoDB is accessed only by the standalone Node API. Never put `MONGODB_URI`, `JWT_SECRET`, or `DATA_ENCRYPTION_KEY` in browser/mobile build variables or source control.
- The API hashes group/member PINs and role passwords with Argon2id, throttles authentication requests, applies account lockouts, and issues short-lived signed access tokens with rotating opaque refresh sessions. Session records store only refresh-token hashes.
- Every API request resolves its user and group from the authenticated session. Sync reads/writes are group-scoped, with member accounts restricted to their own records. Officer role checks guard account and credential management.
- The API encrypts each group's financial key at rest with AES-256-GCM using `DATA_ENCRYPTION_KEY`. Sensitive member fields use the existing portable `enc:v1:` AES-CBC format before sync; only privileged roles receive the group key. Keep database backups and the encryption key separate.
- Mobile access/refresh tokens and financial keys use Expo SecureStore. Browser tokens are held in browser storage; protect the web origin against XSS and serve it only over HTTPS.
- Offline records remain on the device until sync; device access controls and OS encryption remain important. Do not place real personal/financial data in demo or seed records.

## Configuration and operations

1. Use a unique MongoDB database user with only the permissions required by the API. Restrict network access and use TLS.
2. Generate a random `JWT_SECRET` of at least 32 bytes and a separate 32-byte `DATA_ENCRYPTION_KEY` encoded as 64 hexadecimal characters. Store both in the API host's secret manager and maintain protected backups.
3. Configure exact website/mobile origins in `CORS_ORIGINS`; expose the API over HTTPS. Keep `VITE_API_BASE_URL` and `EXPO_PUBLIC_API_BASE_URL` to public API origins only.
4. Seed data uses credentials from environment variables and is idempotent. Never commit a populated `.env` file or real member data.
5. Rotate credentials using the API's credential-update/reset operations. Changing `DATA_ENCRYPTION_KEY` requires an explicit data re-encryption procedure; replacing it without re-encrypting group keys will make them unreadable.
6. Run `npm run api:test`, `npm test`, `npm run lint`, and `npm run build` before release. Review dependency advisories and audit access to production data.

Report security concerns with details of affected API routes, role, and client version. Do not include real member credentials, PINs, identity numbers, or financial records in reports.
