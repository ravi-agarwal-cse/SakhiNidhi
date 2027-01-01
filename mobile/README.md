# SakhiNidhi — React Native Mobile Application

Offline-first SHG microfinance app built with React Native and Expo SDK 52.

## Architecture

- Local records and ordered offline changes: SQLite (`expo-sqlite`).
- Authentication and group-scoped sync: standalone SakhiNidhi Node API backed by MongoDB.
- Passwords and PINs are hashed on the API with Argon2id; mobile session tokens and the privileged financial key use Expo SecureStore.
- Socket.IO notifications trigger near-real-time sync when connected; the local queue replays on reconnect using stable sync IDs.

## Development

```bash
cd mobile
npm ci
npm start
```

Create `mobile/.env` from `mobile/.env.example` and set `EXPO_PUBLIC_API_BASE_URL` to the API's HTTPS origin. Android cleartext traffic is disabled, so expose a local development API through an HTTPS tunnel/reverse proxy rather than a raw HTTP LAN address. The mobile app never receives `MONGODB_URI`, `JWT_SECRET`, or `DATA_ENCRYPTION_KEY`.

Configure `EXPO_PUBLIC_API_BASE_URL` in EAS `preview`/`production` environments for cloud builds. The GitHub Android workflow defaults to `https://sakhinidhi-api.onrender.com`; set the same name as a repository Actions **variable** only if Render assigned a different service URL. Keep database credentials and signing secrets server-side; do not add them to `EXPO_PUBLIC_` variables.

Development builds may use the local demo mode. Authenticated releases need a reachable API and a registered SHG. The API runs separately from the Expo app; see the root README for MongoDB setup, seeding, and import steps.

## Android builds

Build using EAS:

```bash
npm install -g eas-cli
eas login
eas build -p android --profile preview
```

Successful GitHub Actions builds on `main` publish the verified APK to `public/downloads/sakhinidhi.apk`. The workflow builds APK and AAB artifacts and needs only the public API base URL as an Actions variable; MongoDB and API secrets are not required by the mobile build.

The default app version is `1.0.0` in `app.json`. The workflow assigns a unique Android version code from its run number; optional version inputs are available through **Actions → Build React Native Android APK & AAB → Run workflow**.
