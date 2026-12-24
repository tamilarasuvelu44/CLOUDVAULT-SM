# CLOUDVAULT SM — Multi-Platform Deployment Guide

This guide connects **GitHub → Supabase → Upstash Redis → Cloudflare → Render → Vercel** using free tiers where available. Every external integration activates automatically only when its environment variables are set, leaving the built-in Firebase + AI Studio workspace working out of the box.

> **Important:** Never commit real API keys, tokens, or a populated `.env` file to GitHub. Free-tier quotas, request limits, and cold-start/sleep behaviors vary by provider.

---

## 1. GitHub (Source Control)
1. Push this repository to a private or public GitHub repository.
2. Confirm `.env` is ignored by `.gitignore` and only `.env.example` is tracked.

---

## 2. Supabase (PostgreSQL + `pgvector` + Private Storage)
1. Create a new project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run:
   `supabase/migrations/001_cloudvault_schema_and_rls.sql`
   - Enables `pgcrypto` and `vector` (`pgvector`) extensions.
   - Creates tenant-isolated tables with Row Level Security (RLS) and a **5 GB** (`5368709120` bytes) default quota.
   - Creates the private `cloudvault-files` storage bucket with owner-only `storage.objects` policies.
3. In **Project Settings → API**, copy:
   - `SUPABASE_URL` / `VITE_SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` (**server-only**, never expose to Vercel frontend)
   - `VITE_SUPABASE_ANON_KEY` (public anon key for frontend if switching auth to Supabase)

---

## 3. Upstash Redis (Distributed Rate Limiting)
1. Create a free Redis database at [upstash.com](https://upstash.com).
2. Copy the REST credentials into your **Render** environment:
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`
3. When omitted, the Express API automatically falls back to an in-memory per-IP rate limiter.

---

## 4. Cloudflare (R2 Object Storage + Turnstile + Proxy)
### R2 Object Storage (Zero-Egress Private Bucket)
1. In the Cloudflare dashboard, open **R2 Object Storage** and create a private bucket (e.g., `cloudvault-sm`).
2. Under **Manage R2 API Tokens**, create an **Object Read & Write** token scoped to that bucket.
3. Add these **server-only** secrets in **Render**:
   - `CLOUDFLARE_ACCOUNT_ID`
   - `CLOUDFLARE_R2_ACCESS_KEY_ID`
   - `CLOUDFLARE_R2_SECRET_ACCESS_KEY`
   - `CLOUDFLARE_R2_BUCKET`

### Turnstile (Bot Protection)
1. Create a Turnstile widget in Cloudflare and add your Vercel domain.
2. Set `CLOUDFLARE_TURNSTILE_SECRET_KEY` on **Render** and `VITE_CLOUDFLARE_TURNSTILE_SITE_KEY` on **Vercel**.

### DNS / Proxy
- The server trusts reverse-proxy headers (`trust proxy = 1`) and reads `CF-Connecting-IP` before `X-Forwarded-For` for accurate rate limiting behind Cloudflare.

---

## 5. Render (Express Backend API)
1. Go to [render.com](https://render.com) → **New → Blueprint** and connect your GitHub repository. Render will detect `render.yaml`.
2. Fill in the required environment variables (marked `sync: false` in `render.yaml`):
   - `GEMINI_API_KEY` (for `/api/ai/*` routes)
   - `APP_URL` (your deployed frontend HTTPS URL)
   - `FRONTEND_URL` (exact Vercel origin for CORS, comma-separated if multiple)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_R2_BUCKET`, `CLOUDFLARE_TURNSTILE_SECRET_KEY`
   - Optional: `FIREBASE_WEB_API_KEY` (if verifying Firebase Auth ID tokens on a Render host without `firebase-applet-config.json`)
3. After deployment, verify the backend at:
   `GET https://YOUR-RENDER-SERVICE.onrender.com/api/health`
   Check the non-sensitive readiness flags (`aiConfigured`, `supabaseConfigured`, `upstashConfigured`, `cloudflareR2Configured`, `turnstileConfigured`).

---

## 6. Vercel (React + Vite Frontend)
1. Update the `/api/:path*` rewrite destination in `vercel.json` from the placeholder URL to your live Render service URL.
2. Import the GitHub repository into [vercel.com](https://vercel.com) (Vite framework is auto-detected from `vercel.json`).
3. Configure optional public environment variables in Vercel Project Settings:
   - `VITE_API_BASE_URL` (leave empty to route through `vercel.json` rewrites, or set to your Render URL)
   - `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` (if connecting frontend directly to Supabase)
   - `VITE_CLOUDFLARE_TURNSTILE_SITE_KEY` (public site key)
4. Deploy and copy the live Vercel HTTPS domain back into `FRONTEND_URL` and `APP_URL` on Render so CORS matches strictly.

---

## API Routes Summary
- `GET /api/health` — Readiness flags for configured integrations.
- `POST /api/ai/search` — Natural-language semantic file search.
- `POST /api/ai/summarize` — Document summarization and auto-categorization.
- `POST /api/ai/ask` — Document Q&A.
- `POST /api/ai/assistant` — Vault AI assistant chat.
- `POST /api/storage/supabase/signed-url` — Authenticated, user-scoped Supabase Storage upload/download signed URLs (`Authorization: Bearer <token>`).
- `POST /api/storage/r2/presign` — Authenticated, user-scoped Cloudflare R2 SigV4 presigned `GET`/`PUT` URLs (`Authorization: Bearer <token>`).
- `POST /api/security/turnstile/verify` — Server-side Cloudflare Turnstile verification.

---

## Local Build, Test & Start
```bash
npm install
npm run lint
npm test
npm run build
npm start
```

---

## CI/CD (GitHub Actions)
Every push and pull request to `main` automatically runs `.github/workflows/ci.yml`:
1. `npm run lint` (`tsc --noEmit`)
2. `npm test` (unit tests for validation, AES-256-GCM encryption, path sanitizers, R2 SigV4 signing, and rate limiting)
3. `npm run build` (production Vite bundle + server bundle)
4. Production dependency vulnerability check

---

## Monitoring & Safe Rollback Runbook
- **Structured Logs & Request IDs:** Every `/api/*` request logs JSON (`level`, `requestId`, `method`, `path`, `status`, `durationMs`, `timestamp`) and returns an `X-Request-Id` header. Client crashes and unhandled rejections are reported safely to `POST /api/client-error`.
- **Health Endpoint:** Point your uptime monitor at `GET /api/health` (returns `uptimeSeconds` and non-sensitive integration readiness flags).
- **Graceful Shutdown:** On `SIGTERM` / `SIGINT`, the server stops accepting new connections and drains in-flight requests for up to 10 seconds.
- **Vercel Rollback:** In **Vercel → Deployments**, open the previous healthy deployment and click **Instant Rollback**.
- **Render Rollback:** In **Render → Events / Deploys**, select the last healthy deploy and click **Rollback to this deploy**.
- **Firestore Rules Rollback:** In the **Firebase Console → Firestore → Rules → History**, restore the previous published ruleset.
- **Payments (Future):** When paid plans are introduced, add server-verified webhook signatures, idempotency keys (prevent duplicate charges), and refund/cancellation state handling before accepting live payments.
