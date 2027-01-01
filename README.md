# 🌾 SakhiNidhi (सखीनिधि)
> **Offline-First, Voice-Enabled Micro-Accounting Android APK & Web Platform for Tribal Self-Help Groups (SHGs)**  
> **Hackathon:** Tribe 2026 | **Theme:** Women-led Enterprises  
> **Target Region:** Jharkhand, India (East Singhbhum, Ranchi, Dumka)  
> **Operating Cost:** ₹0 (100% Free Tools & Open Source)

---

## 🌟 Overview & Low-Literacy Rural UX

SakhiNidhi is engineered specifically for tribal women Self-Help Group (SHG) treasurers and members with low digital literacy. Operating in remote rural areas with zero or unstable internet connectivity, it allows complete accounting, weekly meeting management, loan disbursals, and passbook generation right on basic Android smartphones.

### Low-Literacy UX Principles Built-In:
1. **Icon-First Design:** Every primary action has a prominent, easily recognizable SVG icon (coins = savings, hand with coin = loan, calendar = meeting, people = attendance, bar chart = reports).
2. **Accessible Tap Targets & Typography:** Minimum touch target **56x56px**, high WCAG AA contrast, clean proportional text hierarchy.
3. **One Screen, One Action:** Single primary action fixed at the bottom within comfortable thumb reach.
4. **Universal Voice Assistance:** Every screen features a speaker button that reads its purpose and key amounts aloud (`SpeechSynthesis` with `hi-IN`).
5. **Triple Confirmation Feedback:** Every financial transaction gives triple confirmation:
   - 🟢 Animated green tick mark
   - 🗣️ Spoken read-back (e.g. *"Sita Hansda, बचत 100 रुपये जमा हुए"*)
   - 📳 Tactile haptic vibration (`navigator.vibrate`)
6. **Voice Amount Entry + Hindi Number Parsing:** Web Speech recognition parses spoken Hindi amounts (*"sau" -> 100, "do sau" -> 200, "paanch sau" -> 500, "ek hazaar" -> 1000, "dedh sau" -> 150*) alongside an on-screen numeric keypad.
7. **Multi-Language Inclusion:** English, Hindi (हिन्दी), Santhali in Ol Chiki script (ᱥᱟᱱᱛᱟᱲᱤ), Ho (ᱦᱳ), and Mundari (ᱢᱩᱱᱰᱟᱨᱤ), rendered via Google Fonts (`Noto Sans Ol Chiki`, `Noto Sans Devanagari`).

---

## 🌐 Application Architecture & Routes

| Route | View | Description | Access Level |
| :--- | :--- | :--- | :--- |
| `/` | **Public Project Website** | Landing page with Hero, About SakhiNidhi, tribal context, and direct APK download. | Public |
| `/download` | **APK Download Page** | Standalone download page with direct binary `.apk` download and phone QR code. | Public |
| `/app` | **SHG Micro-Accounting UI** | The core app interface packaged inside the Android APK (Meetings, Savings, Loans, Reports). | APK / In-Browser Preview |
| `/bank/:groupId` | **Bank Officer Dashboard** | Read-only portal with 8-week trend charts, loan portfolio donut, and verified audit badge. | **Hidden** (Direct URL / QR Only) |

---

## 🏗️ Tech Stack (₹0 Cost)

- **Frontend:** React 19, Vite, Tailwind CSS (Mobile-First responsive tokens)
- **Local Source of Truth (Offline):** Dexie.js (IndexedDB)
- **Cloud Sync:** Standalone Node.js API, MongoDB, Argon2id authentication, Socket.IO change notifications, and ordered offline sync
- **Android App:** React Native, Expo, SQLite (`expo-sqlite`), and Expo SecureStore
- **PWA & Offline Service Worker:** `vite-plugin-pwa` with precache & runtime Google Font caching
- **Internationalization:** `i18next` + `react-i18next`
- **Voice Synthesis & Input:** Web Speech API (hi-IN) + custom Hindi number parser
- **Reporting & Registers:** `jsPDF` + `jspdf-autotable` (Passbook, Cash Book, Loan Register, Attendance)
- **Data Visualizations:** `Chart.js` + `react-chartjs-2`
- **QR Code Generation:** `qrcode`
- **Icons & Micro-animations:** `lucide-react` (Zero emojis) + `framer-motion`
- **Testing Engine:** `vitest`

---

## 🚀 Quick Start (Local Setup)

Requirements: Node.js 20.19+ and a MongoDB deployment that supports transactions (MongoDB Atlas or a replica set).

1. Copy `.env.example` to `.env`. Set `MONGODB_URI`, `JWT_SECRET` (at least 32 bytes), and `DATA_ENCRYPTION_KEY` (64 hexadecimal characters). Generate independent keys with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. The API also reads `server/.env` when run as a standalone service. Keep all `.env` files private; only commit the blank `.env.example` templates.
2. Set `VITE_API_BASE_URL` to the API origin and `CORS_ORIGINS` to the exact website origins (comma-separated, no trailing slash). Android builds require an HTTPS API origin; use an HTTPS tunnel/reverse proxy for local device development.
3. Install and start the API and website:

```bash
npm ci
npm --prefix server ci
npm run api:start
# In another terminal:
npm run dev
```

Open `http://localhost:5173`. For mobile development, create `mobile/.env` from `mobile/.env.example`, set `EXPO_PUBLIC_API_BASE_URL`, then run `cd mobile`, `npm ci`, and `npm start`. Use `npm test -- --exclude 'tests/e2e/**'`, `npm run api:test`, and `npm run lint` for validation. The default web build is local-demo-only; `npm run build:authenticated` builds the API-connected client.

### Role login

Group officers authenticate with their own role ID and password; officer login IDs are stored and displayed in uppercase, while sign-in remains case-insensitive. Members use their registered name and PIN. First-time group registration creates the SHG and its President account. Passwords and PINs are hashed with Argon2id on the API; clients store only session tokens in their platform's local storage. A privileged account receives the group's financial key after sign-in; member accounts do not.

For local testing only, the environment templates enable `AUTH_TESTING_MODE=true` in development. This disables sign-in throttling and account lockouts and lets `npm run db:seed` use group code/PIN `123456`, member PIN `123456`, officer IDs `president`, `treasurer`, and `sachiv`, and password `12345678901234567890` when seed variables are blank. Set `AUTH_TESTING_MODE=false` and supply unique seed credentials before any non-test deployment. Production allows 300 unsuccessful login attempts per IP per 15 minutes; successful logins do not consume that quota. Registration remains limited to 10 attempts per IP per 15 minutes, and individual accounts are locked after repeated failures. Multiple simultaneous sessions are supported.

To uppercase existing officer login IDs for one group without changing credentials or sessions, set `MIGRATE_GROUP_CODE` and run `npm run db:uppercase-logins` from `server/`. The migration requires `MONGODB_DATABASE`; it only changes the displayed `loginId` values and preserves the case-insensitive lookup keys.

To deliberately refresh the existing demo seed for one group, run `npm run db:seed:reset` only after setting `SEED_RESET_CONFIRM_CODE` to the exact `SEED_GROUP_CODE`. This overwrites matching `seed:*` sample rows, resets the seeded accounts from `SEED_*` values, clears group lockouts, and revokes group sessions. It requires `MONGODB_DATABASE`; do not use it for groups whose seeded rows contain real user changes.

---

## 📊 Pre-Loaded Demo Data & Features

Run `npm run db:seed` with the `SEED_*` values configured to create this idempotent demonstration dataset:
- **1 SHG:** *Sakhi Mandal, Jamshedpur block* (Sundarnagar, East Singhbhum)
- **10 Tribal Members:** Sita Hansda (Leader), Parvati Murmu (Treasurer), Malati Soren, Sumitra Tudu, Birbaha Hembram, Jasmani Mundu, Sukurmani Purty, Salomi Soy, Champa Samad, Mani Gagrai.
- **3 Months of Weekly Meetings:** 12 locked weekly meetings with ~90% attendance and ₹100 weekly savings per member.
- **4 Real Loans:**
  1. *Sita Hansda:* Livestock/Dairy (₹4,000) - Active, 3 repayments on time.
  2. *Malati Soren:* Farming/Seeds (₹2,500) - Active, 2 repayments on time.
  3. *Jasmani Mundu:* Grocery Shop (₹2,000) - Fully Paid back with interest.
  4. *Sukurmani Purty:* Sewing Machine (₹3,000) - Overdue by 14 days, with ₹20 late fine applied.
- **Transparent Credit Score:** ~78-83 (Good / Bank Ready Band).

---

## ☁️ MongoDB API, seeding & existing-data import

The browser and mobile clients connect only to the standalone API (`VITE_API_BASE_URL` / `EXPO_PUBLIC_API_BASE_URL`). MongoDB credentials, JWT signing key, encryption key, and seed account passwords are server-only. The API stores password/PIN hashes using Argon2id, uses rotating refresh sessions, enforces group/role scopes, and broadcasts change notifications over Socket.IO. Offline changes remain queued locally and are replayed with stable sync IDs.

To seed the approved sample group, set `SEED_GROUP_CODE`, `SEED_GROUP_PIN`, `SEED_MEMBER_PIN`, and the President/Treasurer/Sachiv login IDs and passwords in `.env`, then run:

```bash
npm run db:seed
```

The idempotent seed creates 10 members, 12 weekly meetings, 120 attendance rows, 108 savings rows, 4 loans, 7 repayments, 1 fine, 1 audit event, and four user accounts (President, Treasurer, Sachiv, and one member). It contains no identity-document or bank-account data. Seed credentials have no defaults: provide unique production-safe values, and never commit `.env`.

To migrate one existing group, run this one-time query in the former project's SQL editor, replacing `123` with the numeric group ID:

```sql
SELECT jsonb_build_object(
  'groups', COALESCE((SELECT jsonb_agg(to_jsonb(g)) FROM public.groups g WHERE g.id = 123), '[]'::jsonb),
  'sync_records', COALESCE((SELECT jsonb_agg(to_jsonb(s)) FROM public.sync_records s WHERE s.group_id = 123), '[]'::jsonb)
) AS export;
```

Save the returned JSON value as a local file outside the repository. It contains private group and member data; keep it protected and delete it after verifying the import. Set `MIGRATION_GROUP_ID`, `MIGRATION_GROUP_PIN`, `MIGRATION_PRESIDENT_LOGIN_ID`, and `MIGRATION_PRESIDENT_PASSWORD`, then run:

```bash
npm run db:import -- path/to/supabase-export.json
```

Import is scoped to one group per run and idempotent. Include the group's `financial_key` when the export contains encrypted member fields; the importer stops rather than silently making that data unreadable. Legacy credentials are not imported—set new credentials for the President and have officers reset other accounts. No live Supabase data is transferred automatically; export it first and verify the imported record counts.

---

## ☁️ Deploy the MongoDB API to Render

The root [`render.yaml`](./render.yaml) defines the Node.js API service. The live API is `https://sakhinidhi-2.onrender.com` and its health endpoint is [`/health`](https://sakhinidhi-2.onrender.com/health).

The Render service is connected to this repository's `main` branch. It builds from `server/` with `npm ci`, starts with `npm start`, and redeploys on each commit. Configure these values in the Render service environment—not in GitHub, the website, or the APK:

- `MONGODB_URI` and `MONGODB_DATABASE` for the MongoDB database that contains the seed data.
- `JWT_SECRET`, generated by Render.
- `DATA_ENCRYPTION_KEY`, matching the key used to encrypt existing financial data.
- `CORS_ORIGINS`, containing the deployed website origin(s), comma-separated.

Render supplies `PORT`. Atlas **Network Access** must allow the Render service to reach the cluster. The free Render service may sleep while idle, so its first request after inactivity can be slow.

### GitHub Actions and automatic builds

- **Website and MongoDB API CI** runs on pushes to `main` and pull requests. It installs website, mobile, and API dependencies; runs tests and lint; and builds the authenticated website. Its MongoDB integration test uses a temporary GitHub Actions MongoDB service.
- **Build React Native Android APK & AAB** runs on `main` when `mobile/**`, `README.md`, `render.yaml`, or the workflow changes. It also supports manual runs from **Actions → Build React Native Android APK & AAB → Run workflow**.
- The repository Actions variable `EXPO_PUBLIC_API_BASE_URL` is set to `https://sakhinidhi-2.onrender.com`. The APK receives only this public API origin. Never put `MONGODB_URI`, `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, or seed passwords in `EXPO_PUBLIC_*` variables.
- A successful Android run uploads APK/AAB artifacts and publishes the APK at `public/downloads/sakhinidhi.apk`. The current workflow uses debug signing; use a production signing key before distributing a Play Store release.

On a push to `main`, Render deploys the backend directly from GitHub and CI runs independently. Render's auto-deploy does not wait for CI to pass.

## 🚢 Deploy the website on Vercel

1. In [Vercel](https://vercel.com/), import `ravi-agarwal-cse/SakhiNidhi` with the repository root as the project root.
2. Configure `VITE_API_BASE_URL=https://sakhinidhi-2.onrender.com` and use `npm run build:authenticated` for an API-connected website build.
3. Add the deployed Vercel site origin to Render's `CORS_ORIGINS`. Never add `MONGODB_URI`, `JWT_SECRET`, or `DATA_ENCRYPTION_KEY` to Vite-prefixed variables.

---

## 📱 Generating Downloadable Android APK & Over-The-Air (OTA) Updates

Push a change to `mobile/**`, `README.md`, `render.yaml`, or `.github/workflows/build-apk.yml` on `main` to start the Android workflow. After it succeeds, download APK/AAB from the Actions run; the APK is also published as a GitHub release and at `public/downloads/sakhinidhi.apk`. The first build creates the downloadable APK.

---

## 🏛️ Hidden Bank Officer Dashboard

Available via direct link at `/bank/:groupId` (e.g., `/bank/1`):  
Provides:
- 📊 **Weekly Financial Trends:** 8-week savings collection vs. loan repayments.
- 🎯 **Loan Portfolio Breakdown:** Visual distribution by livelihood (Farming, Livestock, Shop, Tailoring).
- 🛡️ **Verified Records Audit Badge:** Tamper-evident ledger synchronization confirmation.
- 📑 **Comprehensive Loan Register:** Stacked responsive cards on smartphones and multi-column tables on desktop laptops.

---

## 📄 License
MIT License • Built with pride for **Tribe 2026 Hackathon (Women-led Enterprises)**.
