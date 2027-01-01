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
- **Mobile Packaging & OTA Updates:** `@capacitor/core`, `@capacitor/cli` (`capacitor.config.json`)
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

1. Copy `.env.example` to `.env` and set `MONGODB_URI`, `JWT_SECRET` (at least 32 random bytes), and `DATA_ENCRYPTION_KEY` (64 hex characters). Generate two independent values with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. The API also reads `server/.env` for deployments where the root project is not present. Keep both files private.
2. Set `VITE_API_BASE_URL` to the public API origin and list the website/mobile origins in `CORS_ORIGINS`. Android builds require an HTTPS API origin because cleartext network traffic is disabled; use a local HTTPS tunnel/reverse proxy during device development rather than a raw HTTP LAN address.
3. Install and start the API and website:

```bash
npm ci
npm --prefix server ci
npm run api:start
# In another terminal:
npm run dev
```

Open `http://localhost:5173`. Use `npm test`, `npm run api:test`, and `npm run lint` for validation. The default web build is local-demo-only; `npm run build:authenticated` builds the API-connected client when `VITE_API_BASE_URL` is configured.

### Role login

Group officers authenticate with their own role ID and password; members use their registered name and PIN. First-time group registration creates the SHG and its President account. Passwords and PINs are hashed with Argon2id on the API; clients store only session tokens in their platform's local storage. A privileged account receives the group's financial key after sign-in; member accounts do not.

---

## 📊 Pre-Loaded Demo Data & Features

The app automatically seeds a realistic 3-month history for instant demonstration:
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

The root [`render.yaml`](./render.yaml) defines a Render Blueprint for the API. After pushing `main` to GitHub:

1. In Render, choose **New → Blueprint**, connect this GitHub repository, and select the `main` branch. Render reads `render.yaml`, installs `server/package-lock.json`, and deploys the API as `sakhinidhi-api` in Singapore. Later pushes to `main` automatically redeploy it.
2. When prompted for environment values, enter `MONGODB_URI` for the same MongoDB cluster and `MONGODB_DATABASE` used by the local seed. Set `DATA_ENCRYPTION_KEY` to the exact same value as the local key so existing financial records remain readable. Set `CORS_ORIGINS` to the deployed website's exact origin(s), comma-separated with no trailing slash. Render generates `JWT_SECRET`.
3. In MongoDB Atlas, allow network connections from the Render service's outbound IP addresses. Find them in the Render service's settings and add them to Atlas **Network Access**. Do not expose MongoDB credentials in GitHub, the website, or the APK.
4. Wait for the Render service health check to pass at `https://sakhinidhi-api.onrender.com/health`. If Render assigns a different hostname, set the repository Actions variable `EXPO_PUBLIC_API_BASE_URL` to that HTTPS API origin.

The Android GitHub Actions build defaults to `https://sakhinidhi-api.onrender.com`; the optional `EXPO_PUBLIC_API_BASE_URL` repository variable overrides it. APKs contain only the public API URL, never MongoDB or API signing/encryption secrets. Free Render instances can sleep when idle and may take time to respond to the first request.

## 🚢 Deploy the website on Vercel

1. Push your repository to GitHub:
   ```bash
   git init
   git add .
   git commit -m "Initial SakhiNidhi production build"
   git branch -M main
   git remote add origin https://github.com/<your-username>/sakhinidhi.git
   git push -u origin main
   ```
2. Go to [Vercel](https://vercel.com/) and click **"Add New Project"**.
3. Import your GitHub repository.
4. Framework preset: **Vite** (Root Directory: `./`).
5. Configure `VITE_API_BASE_URL` to the Render API origin in the Vercel project. Add the Vercel site origin to the Render service's `CORS_ORIGINS`; never add `MONGODB_URI`, `JWT_SECRET`, or `DATA_ENCRYPTION_KEY` to Vite-prefixed variables.

---

## 📱 Generating Downloadable Android APK & Over-The-Air (OTA) Updates

### Option A: GitHub Actions Android build
Push changes to `main` that include `mobile/**`, `render.yaml`, or the Android workflow to build the APK and AAB. After the workflow succeeds, the APK is published at `public/downloads/sakhinidhi.apk` and both artifacts are available from the GitHub Actions run. The first deployment has no APK download until this build completes.

### Option B: Cloud Build with PWABuilder (Zero Local Tools)
1. Open [PWABuilder](https://www.pwabuilder.com/) in your browser.
2. Enter your live Vercel URL and click **Start**.
3. Click **Package for Stores** -> **Android** -> **Build APK**.
4. Replace `public/downloads/sakhinidhi.apk` with the signed production APK.

### Option C: Capacitor Live Updates (OTA)
- Configured in `capacitor.config.json` with App ID `org.sakhinidhi.app`.
- Supports Over-The-Air (OTA) updates using Capgo or Ionic Appflow so code updates can be pushed to installed phones without re-installing the APK.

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
