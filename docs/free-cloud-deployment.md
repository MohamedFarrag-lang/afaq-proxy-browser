# 100% Free Cloud Deployment Guide (Zero Credit Card) — Afaq (أفق)

This guide deploys the entire Afaq v1 platform using **100% free tiers with no credit card required**:

| Component | Free Provider (No Card) | Role | URL Format |
| :--- | :--- | :--- | :--- |
| **Database** | **Neon PostgreSQL Free** | Users, Better Auth sessions, quotas, aggregate stats, errors, audit logs (`drizzle-orm/neon-http`) | `postgresql://...@ep-*.neon.tech/neondb?sslmode=require` |
| **Wisp Gateway (`apps/gateway`)** | **Render Free Web Service** | Hardened Wisp WebSocket proxy, SSRF/DNS-pinning guard, live telemetry & revocation | `https://<service>.onrender.com` / `wss://<service>.onrender.com` |
| **Web App (`apps/web`)** | **Vercel Free (Hobby)** | Next.js 16 App Router, Scramjet v2 WASM/SW assets, Better Auth, Quick Access, Settings, Admin Dashboard | `https://<project>.vercel.app` |

> **Why Vercel Free instead of Cloudflare Pages for `apps/web`?**
> Next.js 16 App Router + Better Auth + `@afaq/db` (`@neondatabase/serverless`) + native `next.config.ts` security headers (`COOP`, `COEP`, `CSP`, `Service-Worker-Allowed`) run natively on Vercel Free with zero adapter shims and zero credit card required.

---

## Step 0: Push Your Repository to GitHub & Generate Secrets

1. Create a GitHub repository (if hosting publicly for users, remember GNU **AGPL-3.0** requires making the corresponding source available).
2. Commit and push the project from `/home/mohamed/.gemini/antigravity/scratch/proxy-browser-platform`:
   ```bash
   cd /home/mohamed/.gemini/antigravity/scratch/proxy-browser-platform
   git add .
   git commit -m "Initial Afaq v1 release with free-tier deployment config"
   git branch -M main
   git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
   git push -u origin main
   ```
3. Generate **three distinct 64-hex random secrets** locally (save them safely in a password manager — never commit them):
   ```bash
   pnpm run generate:secrets
   ```
   This outputs:
   - `BETTER_AUTH_SECRET` -> Vercel **only**
   - `WISP_TICKET_SECRET` -> **Both** Vercel and Render (must match identically)
   - `GATEWAY_INTERNAL_KEY` -> **Both** Vercel and Render (must match identically)

---

## Step 1: Create Free Neon PostgreSQL Database & Apply Migrations

1. Sign up free at [https://neon.tech](https://neon.tech) (no credit card required) and create a project (e.g., `afaq-prod`).
2. Copy the **Connection String** (make sure it ends with `?sslmode=require`, e.g., `postgresql://neondb_owner:...@ep-xxx-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require`).
3. Apply Afaq's SQL migrations once from your terminal:
   ```bash
   DATABASE_URL="postgresql://neondb_owner:...@ep-xxx.neon.tech/neondb?sslmode=require" pnpm run db:migrate
   ```
   You should see: `Migrations applied successfully to neon://.../neondb.`

---

## Step 2: Deploy `apps/gateway` on Render Free (No Card)

1. Sign up free at [https://render.com](https://render.com) with GitHub (no credit card required).
2. Click **New +** -> **Blueprint** -> select your GitHub repository.
   - Render automatically reads [render.yaml](../render.yaml) at the repository root (`plan: free`, `runtime: node`, `healthCheckPath: /health`, `GATEWAY_HOST=0.0.0.0`).
   - Render automatically injects `PORT` (handled natively by `apps/gateway/src/config.ts`).
3. Fill in the 3 prompted secret environment variables:
   - `WISP_TICKET_SECRET`: paste your generated secret from Step 0.
   - `GATEWAY_INTERNAL_KEY`: paste your generated secret from Step 0.
   - `ALLOWED_ORIGINS`: temporarily put `https://placeholder.vercel.app` (you will replace this with your real Vercel URL in Step 4).
4. Click **Apply** and wait ~2 minutes for Render to build `@afaq/shared` + `apps/gateway` and report **Live**.
5. Copy your live Render URL (e.g., `https://afaq-wisp-gateway.onrender.com`) and verify:
   - Visit `https://afaq-wisp-gateway.onrender.com/health` -> returns `{"status":"ok","service":"afaq-gateway",...}`.
   - Visit `https://afaq-wisp-gateway.onrender.com/internal/metrics` -> returns `401 {"error":"unauthorized"}` (confirming fail-closed protection).

---

## Step 3: Deploy `apps/web` on Vercel Free (No Card)

1. Sign up free at [https://vercel.com](https://vercel.com) with GitHub (no credit card required).
2. Click **Add New...** -> **Project** -> import your GitHub repository.
3. **CRITICAL:** Click **Edit** next to **Root Directory** and select **`apps/web`**.
   - Vercel automatically detects [apps/web/vercel.json](../apps/web/vercel.json) (`framework: nextjs`, monorepo install + workspace build of `@afaq/shared`, `@afaq/db`, and `@afaq/web` including Scramjet v2 WASM assets).
4. Add the following **Environment Variables** in Vercel:

   | Variable | Value |
   | :--- | :--- |
   | `DATABASE_URL` | Your Neon connection string (`postgresql://...neon.tech/neondb?sslmode=require`) |
   | `BETTER_AUTH_SECRET` | Your generated `BETTER_AUTH_SECRET` from Step 0 |
   | `WISP_TICKET_SECRET` | Exact same `WISP_TICKET_SECRET` used on Render |
   | `GATEWAY_INTERNAL_KEY` | Exact same `GATEWAY_INTERNAL_KEY` used on Render |
   | `GATEWAY_PUBLIC_URL` | `wss://afaq-wisp-gateway.onrender.com` (replace with your Render host) |
   | `NEXT_PUBLIC_GATEWAY_URL` | `wss://afaq-wisp-gateway.onrender.com` (same value) |
   | `GATEWAY_INTERNAL_URL` | `https://afaq-wisp-gateway.onrender.com` (HTTPS version of your Render host) |
   | `NEXT_PUBLIC_APP_URL` | `https://<your-project>.vercel.app` (update right after first deploy if Vercel chooses a different slug) |
   | `BETTER_AUTH_URL` | `https://<your-project>.vercel.app` (exact match with `NEXT_PUBLIC_APP_URL`) |
   | `ALLOWED_ORIGINS` | `https://<your-project>.vercel.app` |

5. Click **Deploy**.
6. Once deployed, copy your exact production Vercel URL (e.g., `https://afaq-web.vercel.app`). If it differs from what you entered in `NEXT_PUBLIC_APP_URL` / `BETTER_AUTH_URL` / `ALLOWED_ORIGINS`, update those 3 variables in Vercel and click **Redeploy**.

---

## Step 4: Link Vercel Origin on Render & Verify Pre-Flight Config

1. Return to **Render Dashboard** -> `afaq-wisp-gateway` -> **Environment**:
   - Update `ALLOWED_ORIGINS` to your exact Vercel production URL (NO trailing slash!):
     ```
     https://afaq-web.vercel.app
     ```
   - Save (Render automatically restarts the gateway cleanly in ~20 seconds).
2. Optionally run the automated compliance checker locally with your production env vars:
   ```bash
   NEXT_PUBLIC_APP_URL="https://afaq-web.vercel.app" \
   BETTER_AUTH_URL="https://afaq-web.vercel.app" \
   GATEWAY_PUBLIC_URL="wss://afaq-wisp-gateway.onrender.com" \
   ALLOWED_ORIGINS="https://afaq-web.vercel.app" \
   DATABASE_URL="postgresql://...neon.tech/neondb?sslmode=require" \
   BETTER_AUTH_SECRET="..." \
   WISP_TICKET_SECRET="..." \
   GATEWAY_INTERNAL_KEY="..." \
   pnpm run check:prod-env
   ```

---

## Step 5: Create Your Production Admin Account

1. Open `https://<your-project>.vercel.app/ar/auth` in your browser.
2. Click **حساب جديد (Register)** and create your administrator account (use a non-predictable password/code for public deployments).
3. Promote that account to `admin` on Neon PostgreSQL with one command:
   ```bash
   DATABASE_URL="postgresql://...neon.tech/neondb?sslmode=require" \
   pnpm run db:promote-admin -- <your-code-or-email>
   ```
4. Sign out and sign back in at `/ar/auth` -> click **لوحة الإدارة (Admin Dashboard)** -> open **الأداء الحي (Live Performance)** and confirm **بوابة Wisp متصلة (Wisp Gateway Online)**!

---

## Known Free-Tier Behaviors (Transparent Operational Notes)

- **Render Free Cold Start (~20–45s after 15 min idle):** Render Free sleeps after 15 minutes with no requests. When you open `/ar/browser` after an idle period, Afaq's engine automatically retries up to 5 times (`~30s` backoff) while Render wakes up, and Admin Dashboard metrics wait up to `12s`. If the very first open takes slightly longer than 30s, tap **إعادة المحاولة (Retry)** once after Render finishes booting.
- **Public Server Hardening:** Avoid easy sequential codes like `10001`/`55001` for your public Admin account, and monitor `/ar/admin` -> **المستخدمون (Users)** and **سجل التدقيق (Audit Log)**.
- **Optional Cloudflare Turnstile (Free, No Card):** If you later connect a custom domain to Vercel, add `TURNSTILE_SECRET_KEY` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in Vercel to activate Turnstile bot protection on `/api/auth/*`.
