# SHARESPACE

> **"Share what you don't use. Access what you need."**

SHARESPACE is a local and campus resource-sharing marketplace that connects people who have unused tools, cameras, study gear, electronics, workspaces, and equipment with neighbors and students who need them temporarily.

---

## Key Features

- **3D Interactive Hero & Modern UI**: Lightweight Three.js floating resource stage (with reduced-motion and software-WebGL fallbacks), dual Light/Dark mode, and responsive mobile-first layouts.
- **Explore & Smart Filtering**: Search with live suggestions, recent search history, category grid (all 14 resource categories), free-only toggle, price range, condition, availability dates, and sorting.
- **Resource Listings & Safety**: Multi-photo upload (JPEG/PNG/WebP verified by magic bytes), availability window + blocked date picker, prohibited-item safety filter, and pause/edit/archive controls.
- **Smart Matching & Demand Radar**: Transparent rule-based compatibility scorer matching community requests to available listings, plus a privacy-preserving Demand Radar highlighting unmet neighborhood categories.
- **Full Booking Lifecycle**: Conflict-protected booking requests (`Pending` → `Handover Pending` → `Active` → `Return Pending` → `Completed` / `Declined` / `Cancelled` / `Disputed`) with two-party handover/return confirmations and activity timeline.
- **Verified Reviews & Messaging**: Reviews locked strictly to completed bookings (one per booking, no self-reviews) with owner responses, built-in threaded messaging, and real-time notification center.
- **Trust, Safety & Protected Admin Console**: Report users/listings/reviews/disputes, block/unblock users, explainable reliability metrics, and server-side RBAC admin moderation console with real database analytics and platform pricing configuration (payments disabled by default).
- **Demo Mode & Persistent Storage**: Runs immediately with deterministic Demo Mode accounts and SQLite persistence (`.data/sharespace.db`), alongside full Supabase PostgreSQL schema + RLS migrations (`supabase/migrations/001_initial_schema.sql`).

---

## Demo Accounts (Pre-Seeded)

Demo Mode is clearly labeled throughout the interface. You can sign in instantly with one click on the Login page, or use:

| Role | Email | Password |
| :--- | :--- | :--- |
| Standard Member (Borrower / Host) | `maya.lin@sharespace.demo` | `DemoShare2026!` |
| Resource Host (Camera / Audio / Gear) | `alex.rivera@sharespace.demo` | `DemoShare2026!` |
| Campus Member (Tools / Study Gear) | `sam.patel@sharespace.demo` | `DemoShare2026!` |
| Platform Administrator | `admin@sharespace.demo` | `DemoShare2026!` |

---

## Mobile-Friendly Beginner Setup & Launch Guide

You can manage, test, and launch SHARESPACE right from a laptop, tablet, or phone browser using cloud consoles (no complicated local terminal setup required once hosted, or simple commands if running locally).

### 1. Run Locally (If You Have Node.js 20+)
```bash
npm install
npm run dev
```
Open `http://localhost:3000` in your browser. Everything works out of the box using local persistent storage (`.data/sharespace.db`).

### 2. Run Automated Tests & Type Check
```bash
npm test
npm run lint
npm run build
```

### 3. Create Your Production Database (Supabase PostgreSQL)
You can set up Supabase directly from your phone or desktop browser at [supabase.com](https://supabase.com):
1. Create a free account and tap **New Project**.
2. Choose a strong database password and select a region closest to your campus or city.
3. Open **SQL Editor** from the left menu → **New Query**.
4. Open `supabase/migrations/001_initial_schema.sql` from this repository, copy the entire file, paste it into the SQL Editor, and tap **Run**.
   - This creates all 18 marketplace tables (`profiles`, `resources`, `bookings`, `requests`, `reviews`, `reports`, etc.) and Row-Level Security (RLS) policies.
5. In Supabase **Authentication → Providers**, keep **Email** enabled and enable **Confirm email** so new sign-ups verify their inbox before gaining verified status.
6. In **Project Settings → API**, copy your:
   - `Project URL` → `VITE_SUPABASE_URL`
   - `anon public` key → `VITE_SUPABASE_ANON_KEY`

### 4. Configure Environment Variables
Copy `.env.example` to `.env` (or add these inside your hosting provider's **Environment Variables** dashboard):
- `VITE_SUPABASE_URL`: Your Supabase Project URL
- `VITE_SUPABASE_ANON_KEY`: Your Supabase anon key
- `APP_URL`: Your live HTTPS domain (currently `https://sharespace-production.up.railway.app`)
- `BREVO_API_KEY`: Private Brevo transactional API key for the SQLite/local-auth verification path
- `EMAIL_FROM`: Sender address verified in Brevo
- `EMAIL_FROM_NAME`: Optional sender display name (defaults to `SHARESPACE`)
- `VITE_AUTH_EMAIL_ENABLED`: Keep `false` until email delivery and verification are tested
- `VITE_PUBLIC_SIGNUP_ENABLED`: Keep `false` until registration, database, and security checks pass
- `PORT`: `3000` (Railway injects this automatically)

> **Security Note**: Never put `service_role` secrets or private keys into `VITE_*` variables or commit `.env` files to Git.

### 5. Deploy to Production (Beginner-Friendly Cloud Options)
Because SHARESPACE has both a React frontend and an Express API server (`server.ts`), deploy it to any Node-capable web host:

- **Google Cloud Run / Railway / Render**:
  1. Connect your GitHub repository.
  2. Set **Build Command**: `npm install && npm run build`
  3. Set **Start Command**: `npm start` (runs `tsx server.ts` in production mode serving `dist/` and `/api/*`)
  4. Add your environment variables (`NODE_ENV=production`, `APP_URL`, and Supabase keys).
  5. Deploy and open your generated HTTPS URL on mobile and desktop.

### 6. Connect a Custom Domain
1. In your hosting dashboard (**Domains / Custom Domains**), enter your domain (e.g., `sharespace.org`).
2. Add the DNS `A` or `CNAME` record shown by your host inside your domain registrar (Cloudflare, Namecheap, Porkbun, etc.).
3. Wait for automatic HTTPS/SSL provisioning, then update `APP_URL` to your custom `https://` URL.

### 7. Granting Your First Real Admin Account
In production, admin access is stored server-side in `admin_roles` — never exposed through public signup:
- **SQLite / Local**: Insert your user ID into `admin_roles (user_id, role)`.
- **Supabase SQL Editor**:
  ```sql
  INSERT INTO public.admin_roles (user_id, role)
  VALUES ('YOUR-USER-UUID-HERE', 'admin')
  ON CONFLICT (user_id) DO NOTHING;
  ```

### 8. Updates, Backups & Monitoring
- **Updating the App**: Push changes to your main branch; connected hosts rebuild automatically.
- **Database Backups**:
  - *Supabase*: Automatic daily backups on Pro plans, or export tables anytime via **Database → Backups / SQL dump**.
  - *Local SQLite*: Back up `.data/sharespace.db` and `.data/uploads/` regularly.
- **Monitoring Errors**: Check your host's **Logs** tab on mobile or desktop for any HTTP `500` responses, and review open items inside **Admin Console → Reports & Moderation**.

---


- **Email Verification**: The SQLite production signup path can send one-time verification links through Brevo's transactional email API. Configure a verified sender and keep both public signup flags disabled until end-to-end delivery is tested. If Supabase Auth is active in the frontend, configure SMTP under Supabase Authentication instead; the server-side Brevo API key does not configure Supabase Auth by itself.
- **Marketplace Payouts / KYC**: SHARESPACE does not collect PAN, Aadhaar, bank details, or KYC document images. Seller onboarding and transfers require a Razorpay Route approval and provider-managed Linked Account KYC before any money movement.
## Troubleshooting & Known Limitations

- **Payments Disabled by Default**: SHARESPACE contains a Razorpay Standard Checkout flow for a ₹49 / 7-day Featured Listing, but live collection remains disabled until the Supabase user/resource path, Razorpay credentials, webhook signature, merchant activation, and test transactions are verified. Marketplace seller payouts are a separate Razorpay Route / Linked Accounts integration and are not implemented or enabled.
- **Legal Policies**: The built-in Privacy Policy and Terms of Use pages are clean startup templates — have them reviewed by legal counsel for your jurisdiction before collecting real user data or money.
- **Demo Mode Notice**: When Supabase environment variables are not set, the platform runs in persistent local Demo Mode so every workflow can be tested without external keys.
- **Image Uploads**: Uploads only accept real JPEG, PNG, or WebP files under 2MB (validated by magic bytes).

---

## Pre-Launch Checklist

- [ ] Run `npm test` and `npm run lint` with zero errors
- [ ] Apply `supabase/migrations/001_initial_schema.sql` to your production database
- [ ] Configure `APP_URL`, `NODE_ENV=production`, and database environment variables
- [ ] Change or remove seeded demo accounts before inviting public users
- [ ] Assign your real admin user in `admin_roles`
- [ ] Verify email confirmation works end-to-end on mobile
- [ ] Have Privacy Policy & Terms of Service reviewed for your region
