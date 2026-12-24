# CLOUDVAULT SM — Complete Project Documentation

> **Tagline:** *Store Smarter. Search Faster. Share Securely.*  
> **Type:** Full-Stack AI-Powered Intelligent Cloud Storage Platform & Installable Progressive Web App (PWA)  
> **Storage Quota per Account:** **5 GB** (`5,368,709,120` bytes)  
> **Max Single File Size (Chunked Cloud Storage):** **8 MB** (`8,388,608` bytes), split into `520 KB` raw Base64 chunks

---

## Table of Contents

1. [Project Overview & Tech Stack](#1-project-overview--tech-stack)
2. [Folder & File Structure](#2-folder--file-structure)
3. [Frontend Architecture & Components](#3-frontend-architecture--components)
4. [Backend API & Server Architecture](#4-backend-api--server-architecture)
5. [Database — Firebase Firestore (Active Primary)](#5-database--firebase-firestore-active-primary)
6. [Database — Supabase PostgreSQL + pgvector (Ready Migration)](#6-database--supabase-postgresql--pgvector-ready-migration)
7. [Authentication & Authorization](#7-authentication--authorization)
8. [Security Protections (Defense in Depth)](#8-security-protections-defense-in-depth)
9. [AI Features (Server-Side Gemini API)](#9-ai-features-server-side-gemini-api)
10. [Cloud & Multi-Platform Integrations](#10-cloud--multi-platform-integrations)
11. [Progressive Web App (PWA) & Installability](#11-progressive-web-app-pwa--installability)
12. [Branding & Visual Assets](#12-branding--visual-assets)
13. [Features Explained (End-to-End)](#13-features-explained-end-to-end)
14. [Testing, CI/CD & Verification](#14-testing-cicd--verification)
15. [Environment Variables Reference](#15-environment-variables-reference)
16. [Deployment, Monitoring & Rollback](#16-deployment-monitoring--rollback)

---

## 1. Project Overview & Tech Stack

**CLOUDVAULT SM** is a full-stack cloud vault that combines client-side **AES-256-GCM** encryption, hierarchical file/folder management, immutable version control, expiring password-protected sharing, AI semantic search, document summarization, document Q&A, an interactive vault assistant, analytics, and PWA installation.

| Layer | Technology / Library | Purpose |
| :--- | :--- | :--- |
| **Frontend Framework** | React `19.0.1`, TypeScript `7.0.2` | Functional component UI & strict type checking |
| **Build & Bundler** | Vite `8.3.0`, `@vitejs/plugin-react` `6.1.1` | Fast bundling, vendor chunk splitting, SPA routing |
| **Styling & Icons** | Tailwind CSS `4.3.3` (`@tailwindcss/vite`), `lucide-react` `0.546.0` | Responsive dark/light UI & crisp icon system |
| **Typography** | `Plus Jakarta Sans`, `DM Sans`, `JetBrains Mono` (Google Fonts) | Display headers, UI copy, checksums/code metadata |
| **PWA Support** | `vite-plugin-pwa` `2.0.0` (Workbox) | Web App Manifest, service worker, offline app shell |
| **Backend Server** | Node.js, Express `4.21.2`, `tsx`, `esbuild` | API server, AI proxy, storage signing, static serving |
| **AI Engine** | `@google/genai` `2.4.0` (model: `gemini-helium`, server-side only) | Semantic search, summarization, Q&A, assistant chat |
| **Primary Database & Auth** | Firebase `13.5.1` (Auth + Cloud Firestore) | Live user auth, real-time vault storage, security rules |
| **Optional SQL / Storage** | `@supabase/supabase-js` `2.120.1` (PostgreSQL + `pgvector` + Storage) | Ready relational schema, RLS, signed upload/download URLs |
| **Distributed Rate Limiting** | `@upstash/redis` `1.41.1` (with in-memory fallback) | Sliding/bucket rate limits across serverless/multi-node hosts |
| **Object Storage & Bot Shield** | Cloudflare R2 (zero-dep AWS SigV4) & Turnstile | Presigned `GET`/`PUT` object URLs & challenge verification |
| **CI/CD & Testing** | Node native test runner (`node:test`), GitHub Actions | Unit tests, type-check, build & audit pipeline |
| **Hosting Targets** | Vercel (Frontend), Render (Backend API) | Zero-to-production deployment blueprints |

---

## 2. Folder & File Structure

```text
/
├── index.html                           # HTML entry, SEO/OpenGraph tags, PWA meta tags, icons
├── metadata.json                        # App name, description & server-side Gemini capability
├── package.json                         # Scripts (dev, build, start, lint, test) & dependencies
├── tsconfig.json                        # TypeScript config (includes vite-plugin-pwa/client)
├── vite.config.ts                       # Vite, Tailwind, PWA manifest/Workbox, manualChunks
├── server.ts                            # Express API server, security middleware, AI & Vite dev middleware
├── vercel.json                          # Vercel SPA config, security headers, /api/* rewrite placeholder
├── render.yaml                          # Render web service blueprint & env var manifest
├── firebase-applet-config.json          # Provisioned Firebase project & database ID config
├── firebase-blueprint.json              # Canonical Firestore entity schemas & limits
├── firestore.rules                      # Production Firestore Security Rules (deployed)
├── .env.example                         # Environment variable template (no real secrets)
├── DEPLOYMENT.md                        # Step-by-step multi-platform deployment & rollback guide
├── .github/workflows/ci.yml             # GitHub Actions CI workflow (lint, test, build, audit)
├── server/
│   ├── security.ts                      # Secret redaction, prototype-pollution stripper, MIME & JSON guards
│   ├── supabase.ts                      # Supabase admin client, path sanitizer, signed upload/download URLs
│   ├── upstash.ts                       # Upstash Redis rate limiter with automatic in-memory fallback
│   └── cloudflare.ts                    # Zero-dependency SigV4 R2 presigner & Turnstile verifier
├── supabase/
│   └── migrations/
│       └── 001_cloudvault_schema_and_rls.sql  # PostgreSQL + pgcrypto + pgvector + RLS + private bucket
├── tests/
│   └── core.test.ts                     # 19 unit tests covering validation, crypto, signing & security
├── public/
│   ├── assets/aistudio/
│   │   ├── image_f601e179.png           # Official CLOUDVAULT SM brand logo (1254×1254)
│   │   └── image_fb6683a1.png           # Landing page 3D vault hero artwork
│   ├── favicon.png                      # 64×64 cropped emblem favicon
│   ├── favicon.ico                      # ICO favicon
│   ├── apple-touch-icon.png             # 180×180 iOS home screen icon
│   ├── pwa-192x192.png                  # 192×192 standard PWA icon
│   ├── pwa-512x512.png                  # 512×512 standard PWA icon
│   └── pwa-maskable-512x512.png         # 512×512 adaptive maskable icon
└── src/
    ├── main.tsx                         # App bootstrap & immediate PWA service worker registration
    ├── App.tsx                          # Main shell, routing, auth gate, notifications, error listeners
    ├── index.css                        # Tailwind CSS v4 entry & theme tokens
    ├── hooks/
    │   └── usePWAInstall.ts             # Install prompt listener, standalone/iOS/Android detection
    ├── lib/
    │   ├── firebase.ts                  # Firebase app, explicit Firestore DB ID, Auth, Google provider
    │   ├── apiClient.ts                 # authedFetch (Bearer ID token, timeout, offline check) & error reporter
    │   ├── crypto.ts                    # AES-256-GCM, PBKDF2-SHA256, SHA-256, constant-time compare, chunking
    │   ├── validation.ts                # Filename/folder sanitizers, category & scriptable-MIME checks
    │   ├── types.ts                     # Shared TypeScript interfaces for all entities & views
    │   └── vaultService.ts              # Complete Firestore CRUD for profiles, files, chunks, versions, shares
    └── components/
        ├── LandingPage.tsx              # Public marketing/hero page, auth entry, contact form with honeypot
        ├── BrandLogo.tsx                # Official logo badge & wordmark component
        ├── OverviewView.tsx             # Dashboard overview, 5 GB quota summary, recent & starred files
        ├── FilesView.tsx                # Full file & folder explorer (grid/list, upload, trash, restore, move)
        ├── UploadModal.tsx              # Drag-and-drop uploader, encryption toggle, double-submit guard
        ├── FileDetailDrawer.tsx         # File preview, SHA-256 info, versions, AI summarize & doc Q&A
        ├── ShareModal.tsx               # Create expiring, password-protected, download-restricted links
        ├── ShareViewer.tsx              # Public/recipient share viewer with lockout & XSS sandboxing
        ├── SharesView.tsx               # Manage "Shared by me" & "Shared with me" + access logs
        ├── AiSearchView.tsx             # Natural-language semantic & keyword file search
        ├── AiAssistantView.tsx          # Multi-turn vault AI assistant with cited quick-open files
        ├── AnalyticsView.tsx            # Storage usage breakdown, category charts & activity audit log
        ├── SettingsView.tsx             # Profile, dark/light theme, AI consent, alerts & PWA install
        ├── PWAInstallButton.tsx         # Cross-platform install button & iOS/Android/Desktop guide modal
        ├── OfflineIndicator.tsx         # Live offline banner showing cached app shell status
        ├── FileTypeIcon.tsx             # File-category visual icons
        ├── Toast.tsx                    # Non-blocking success/error notifications
        └── ErrorBoundary.tsx            # React error boundary with safe reload & error reporting
```

---

## 3. Frontend Architecture & Components

- **Build Optimizations (`vite.config.ts`)**: Code-splits heavy vendor libraries into dedicated cacheable chunks (`vendor-firebase`, `vendor-icons`, `vendor-react`).
- **Pre-Bundling**: Explicitly pre-bundles `react`, `react-dom`, `react-dom/client`, and `lucide-react` for reliable cold boot.
- **Navigation Sections (`WorkspaceSection`)**:
  - `overview`, `my-files`, `recent`, `starred`, `shared-with-me`, `shared-by-me`, `trash`, `ai-search`, `ai-assistant`, `analytics`, `settings`.
- **Authenticated API Client (`src/lib/apiClient.ts`)**:
  - `authedFetch()` checks `navigator.onLine`, retrieves the active Firebase ID token, attaches `Authorization: Bearer <token>`, enforces a `45s` `AbortController` timeout, and sends JSON payloads.
  - `reportClientError()` transmits runtime crashes via `navigator.sendBeacon` (or `fetch` with `keepalive: true`) to `POST /api/client-error` without blocking the UI.
- **Global Error Handling**: Combines React `ErrorBoundary` with `window.error` and `unhandledrejection` listeners in `App.tsx`.
- **No Sensitive UI**: Zero API key input fields, zero internal system telemetry panels, zero `window.alert`/`window.open` calls.

---

## 4. Backend API & Server Architecture

The backend (`server.ts`) runs on **Node.js + Express** on port `3000` (configurable via `PORT`). In development it mounts Vite in `middlewareMode` with HMR and WebSocket disabled; in production it serves `dist/` with SPA fallback and immutable caching on `/assets/*`.

### Middleware Pipeline (in order)
1. **Hardening & Proxy**: Disables `x-powered-by`, sets `trust proxy = 1`, reads client IP from `CF-Connecting-IP` → `X-Forwarded-For` → socket IP.
2. **Strict Origin-Allowlist CORS**: Only allows origins configured in `FRONTEND_URL`, `APP_URL`, and localhost (in dev). Never uses wildcard `*` on API routes.
3. **Request ID & Structured JSON Logs**: Assigns `X-Request-Id` and logs `{ level, requestId, method, path, status, durationMs, timestamp }` for every `/api/*` request. Never logs headers, tokens, or request bodies.
4. **Security Headers**: Applies `X-Content-Type-Options`, `Referrer-Policy`, `X-XSS-Protection: 0`, `X-DNS-Prefetch-Control: off`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/*`, plus production `Strict-Transport-Security` and `Content-Security-Policy`.
5. **Lightweight Gzip Compression**: Compresses JSON API responses larger than `1 KB` using built-in `node:zlib` (zero extra dependencies).
6. **CSRF Content-Type Guard**: Rejects `POST /api/*` requests without `application/json` (`415`).
7. **Body Parsing & Error Handling**: `express.json({ limit: '12mb' })`, clean JSON errors for malformed JSON (`400`) and oversized payloads (`413`).
8. **Prototype-Pollution Sanitizer**: Recursively strips `__proto__`, `constructor`, and `prototype` from `req.body`.
9. **Graceful Shutdown**: Traps `SIGTERM` and `SIGINT` and drains active requests for up to 10 seconds.

### Rate Limiter Tiers (`server/upstash.ts`)
- **General API (`api`)**: `30` requests / `60s` per IP.
- **AI Endpoints (`ai`)**: `20` requests / `60s` per authenticated user ID.
- **Strict Endpoints (`strict`)**: `10` requests / `60s` per IP (`/api/client-error`, `/api/security/turnstile/verify`).
- Backed by **Upstash Redis** when configured; automatically falls back to an in-memory sliding window when Upstash env vars are absent. Every response includes `X-RateLimit-Remaining` and `X-RateLimit-Backend` headers.

### Complete API Endpoints

| Method | Path | Auth | Rate Limit | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | None | Status, uptime, and non-sensitive boolean readiness flags for AI, Supabase, Upstash, R2, and Turnstile |
| `POST` | `/api/client-error` | Public | `strict` (10/m IP) | Logs sanitized, secret-redacted client crash reports (`204 No Content`) |
| `POST` | `/api/storage/supabase/signed-url` | Bearer Token | `api` (30/m IP) | Returns user-scoped (`users/<uid>/...`) Supabase signed upload/download URLs |
| `POST` | `/api/storage/r2/presign` | Bearer Token | `api` (30/m IP) | Returns user-scoped (`users/<uid>/...`) Cloudflare R2 AWS SigV4 presigned `GET`/`PUT` URLs |
| `POST` | `/api/security/turnstile/verify` | Public | `strict` (10/m IP) | Server-side verification of Cloudflare Turnstile bot-protection tokens |
| `POST` | `/api/ai/search` | Bearer Token | `api` + `ai` (20/m user) | Semantic natural-language search across only the caller's vault catalog |
| `POST` | `/api/ai/summarize` | Bearer Token | `api` + `ai` (20/m user) | Summarizes text, PDF, or images (`<= 8 MB`, strict MIME allowlist), extracts keywords & category |
| `POST` | `/api/ai/ask` | Bearer Token | `api` + `ai` (20/m user) | Answers questions grounded strictly in a single document's summary and excerpt |
| `POST` | `/api/ai/assistant` | Bearer Token | `api` + `ai` (20/m user) | Multi-turn vault assistant with storage stats and validated `matchedFileIds` |
| `*` | `/api/*` (unknown) | — | — | Clean JSON `404` catch-all |

---

## 5. Database — Firebase Firestore (Active Primary)

Connected explicitly to the provisioned Firestore database (`firebase-applet-config.json`):
- **Project ID:** `responsive-badge-73x0l`
- **Database ID:** `ai-studio-3bb7044b-dcf1-4d7c-a135-adb1d401728d`
- **Auth Domain:** `responsive-badge-73x0l.firebaseapp.com`

### Collections & Data Model (`firebase-blueprint.json`)

| Collection Path | Purpose & Key Rules |
| :--- | :--- |
| `/users/{userId}` | Private profile, display name, theme, `storageQuotaBytes` (**5 GB = `5,368,709,120`**), `usedStorageBytes`, `aiConsent`, notification flags. Owner-only read/write; `list` blocked. |
| `/users/{userId}/folders/{folderId}` | Hierarchical folders with `parentId`, color, and soft-delete (`isTrashed`). |
| `/users/{userId}/files/{fileId}` | File metadata, MIME, category, `sizeBytes` (max `8 MB`), `chunkCount` (max `32`), SHA-256 checksum, `isEncrypted`, optional `encryptionMeta`, AI summary/keywords/category, extracted text preview (max `25,000` chars). |
| `/users/{userId}/files/{fileId}/chunks/{chunkId}` | Base64 binary chunks (`<= 520 KB` raw / `<= 760 KB` encoded to stay under Firestore's 1 MB document limit). Parent file existence checked on create. |
| `/users/{userId}/files/{fileId}/versions/{versionId}` | **Immutable** file version snapshots (`update: if false`). |
| `/users/{userId}/files/{fileId}/versions/{versionId}/chunks/{chunkId}` | **Immutable** archived binary chunks per historical version. |
| `/users/{userId}/notifications/{notificationId}` | Alerts for uploads, shares, access, deletes, storage limits, security, and AI tasks. Only `isRead` may be updated. |
| `/users/{userId}/activity/{activityId}` | **Immutable** audit trail of vault actions (`upload`, `download`, `share`, `revoke`, `delete`, `restore`, `rename`, `move`, `version`, `ai_search`, `ai_summary`). |
| `/users/{userId}/searchHistory/{searchId}` | **Immutable** log of keyword and semantic search queries. |
| `/users/{userId}/chatMessages/{messageId}` | **Immutable** AI Assistant conversation history with cited file IDs. |
| `/shares/{tokenHash}` | Public/targeted share records keyed by **64-char SHA-256 hash** of a 256-bit random token. Stores optional PBKDF2 `passwordHash`/`passwordSalt`, `expiresAt`, `allowDownload`, `sharedWithEmail`, `revoked`. |
| `/shares/{tokenHash}/chunks/{chunkId}` | Shared file chunks gated by `isShareActive()` master check on the parent share doc. |
| `/shares/{tokenHash}/accessLogs/{logId}` | Owner-readable view/download audit logs; creatable only while the share is active. |

### Deployed Firestore Security Rules Highlights (`firestore.rules`)
- **Default-deny** catch-all (`match /{document=**} { allow read, write: if false; }`).
- Enforces **verified email** (`request.auth.token.email_verified == true`) for all writes.
- Strict field allowlists (`hasAll` / `hasOnly`), type/size bounds, regex IDs, SHA-256 hash validation, and server timestamps (`request.time`) on every collection.
- Blocks quota spoofing: users can only create with `storageQuotaBytes == 5368709120` (5 GB), or migrate a legacy non-5GB quota to exactly `5368709120`.
- Prevents tampering with immutable records (`versions`, `activity`, `searchHistory`, `chatMessages`, `share/accessLogs`, and `share/chunks` disallow updates).
- `shares/{tokenHash}` updates restricted strictly to `revoked`, `allowDownload`, `expiresAt`, and `updatedAt` by the owner.

---

## 6. Database — Supabase PostgreSQL + pgvector (Ready Migration)

Located at `supabase/migrations/001_cloudvault_schema_and_rls.sql`. Ready to run inside Supabase SQL Editor whenever you choose to enable PostgreSQL storage/vectors alongside or instead of Firestore:

- **Extensions Enabled**: `pgcrypto`, `vector` (`pgvector`).
- **Tables (all with Row Level Security enabled)**:
  - `profiles` (default `5368709120` bytes = 5 GB quota)
  - `folders`
  - `files` (supports `storage_provider` = `'supabase'` or `'r2'`)
  - `file_versions`
  - `ai_embeddings` (`vector(768)` for future semantic embeddings)
  - `file_shares` & `share_access_logs`
  - `notifications`, `user_activity`, `search_history`, `chat_messages`
- **RLS Policies**: Strict owner isolation (`auth.uid() = owner_id`), recipient read-only share access, and owner-only share log visibility.
- **Private Storage Bucket**: Creates non-public `cloudvault-files` bucket with owner-scoped folder policies (`<uid>/<file_id>`).

---

## 7. Authentication & Authorization

- **Sign-In Provider**: Firebase Authentication with Google Sign-In (`prompt: 'select_account'`) using popup auth.
- **Backend Token Verification (`resolveAuthenticatedUserId`)**:
  1. Accepts `Authorization: Bearer <token>` (max length `4096`).
  2. Verifies against **Supabase Auth JWT** if Supabase is configured.
  3. Falls back to verifying **Firebase Auth ID Token** via Google Identity Toolkit REST API (`accounts:lookup`) with an `8s` timeout.
- **Per-User Data Isolation**:
  - Firestore paths scoped to `/users/{uid}/...` and checked by `isOwner(userId)`.
  - Supabase Storage and Cloudflare R2 keys are forcibly prefixed with `users/<uid>/...` server-side after stripping traversal segments so a user can never request URLs for another user's files.
  - All `/api/ai/*` endpoints require valid auth and accept **only** the caller's own catalog context.

---

## 8. Security Protections (Defense in Depth)

| Threat / Layer | Protection Implemented |
| :--- | :--- |
| **Data Encryption at Rest** | Optional client-side **AES-256-GCM** encryption (`PBKDF2-SHA256`, `100,000` iterations, random 16-byte salt & 12-byte IV). Plaintext never leaves the browser when enabled. |
| **Integrity Verification** | **SHA-256** digest computed and validated for every uploaded file and version. |
| **Share Link Protection** | 256-bit cryptographically random tokens; only their **SHA-256 hash** is stored in the database (raw link cannot be derived from DB leaks). |
| **Share Password Protection** | `PBKDF2-SHA256` (`100,000` iterations, unique 16-byte salt) + **`constantTimeEqual()`** comparison + **5-attempt / 60-second brute-force lockout**. |
| **XSS / Active File Sandboxing** | `isScriptableFile()` flags `SVG`, `HTML`, `HTM`, `XHTML`, and `XML`. In `ShareViewer`, they preview as **plain text** and download as `application/octet-stream` with sanitized filenames. No `dangerouslySetInnerHTML`, `innerHTML`, or `eval`. |
| **API Key Protection** | `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `UPSTASH_REDIS_REST_TOKEN`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, and `CLOUDFLARE_TURNSTILE_SECRET_KEY` exist strictly in server-side `process.env`. |
| **Log Secret Redaction** | `redactSensitiveText()` masks Google/OpenAI/Stripe/GitHub/Slack keys, `Bearer` tokens, JWTs, and `password=`/`secret=`/`api_key=` assignments before logging client errors. |
| **Prototype Pollution** | `stripPrototypeKeys()` recursively strips `__proto__`, `constructor`, and `prototype` from every parsed API body. |
| **CSRF Mitigation** | Strict origin-allowlist CORS (no wildcard) + middleware rejecting non-JSON `POST /api/*` requests (`415`). |
| **Path Traversal** | `sanitizeFilename()`, `sanitizeFolderName()`, `sanitizeStoragePath()`, and `sanitizeObjectKey()` strip `..`, slashes, backslashes, and control characters. |
| **AI Payload Hardening** | `/api/ai/summarize` enforces `<= 11M` base64 chars (~8 MB raw) and strict MIME allowlist (`application/pdf`, `image/png`, `image/jpeg`, `image/webp`, `image/gif`). |
| **Bot & Abuse Protection** | Scoped Upstash/memory rate limiters, Cloudflare Turnstile server-side verifier, landing page invisible **honeypot field**, 5s contact submit cooldown, email validation, and `maxLength` guards. |
| **Upload Safety** | Synchronous `uploadLockRef` double-click/duplicate upload guard, offline detection, `autoComplete="new-password"` on encryption passphrases. |
| **Security Headers** | `HSTS`, `CSP` (production; compatible with Firebase popup auth, Turnstile, Supabase & R2), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `Cache-Control: no-store` on `/api/*`. |
| **Dependency Health** | Zero high/critical runtime vulnerabilities verified via audit. |

---

## 9. AI Features (Server-Side Gemini API)

All AI calls execute **strictly on the Express server** using `@google/genai` with model **`gemini-helium`** and `store: false` (no server-side conversation storage).

1. **AI Semantic Search (`/api/ai/search`)**: Understands natural-language queries and ranks only the user's authorized files by meaning, filename, keywords, category, summary, and text excerpt. Filters out any IDs not in the caller's catalog.
2. **AI Document Summarization & Auto-Categorization (`/api/ai/summarize`)**: Analyzes plain text, PDFs, or images and returns a structured JSON summary (2–5 sentences), human-readable category (e.g., *Invoice*, *Resume*, *Research Paper*), up to 12 keywords, and extracted searchable text.
3. **AI Document Q&A (`/api/ai/ask`)**: Answers specific questions grounded exclusively in the selected document's summary and excerpt, declining to fabricate missing facts.
4. **AI CLOUDVAULT Assistant (`/api/ai/assistant`)**: Conversational vault helper aware of the user's storage quota/usage (5 GB), encrypted/shared counts, recent chat history (last 8 turns), and authorized file catalog. Returns clickable `matchedFileIds` verified against the caller's catalog.

---

## 10. Cloud & Multi-Platform Integrations

All optional platforms activate **automatically** once their environment variables are provided, while the built-in Firebase + AI Studio stack runs out of the box:

- **Vercel** (`vercel.json`): Frontend SPA hosting, immutable `/assets/*` caching, security headers, and `/api/:path*` proxy rewrite placeholder to Render.
- **Render** (`render.yaml`): Node.js web service blueprint with `/api/health` checks, auto-deploy, and `sync: false` secrets.
- **Supabase** (`server/supabase.ts` + SQL migration): PostgreSQL + `pgvector` schema, RLS policies, and signed upload/download URL generation for the private `cloudvault-files` bucket.
- **Upstash Redis** (`server/upstash.ts`): Distributed rate limiting across instances with seamless in-memory fallback.
- **Cloudflare** (`server/cloudflare.ts`):
  - **R2 Object Storage**: Zero-dependency AWS SigV4 presigned `GET`/`PUT` URLs (`60s–3600s` TTL) scoped per user.
  - **Turnstile**: Server-side bot challenge verification via `challenges.cloudflare.com/turnstile/v0/siteverify`.
  - **Proxy IP Support**: Trusts `CF-Connecting-IP` behind Cloudflare DNS/proxy.

---

## 11. Progressive Web App (PWA) & Installability

Configured via `vite-plugin-pwa` in `vite.config.ts` and registered immediately in `src/main.tsx`:

- **Manifest**:
  - Name: `CLOUDVAULT SM` (`short_name: CloudVault`)
  - Display: `standalone`
  - Theme Color: `#040A4A` | Background Color: `#020144`
  - Icons: `192×192`, `512×512`, and `512×512` maskable PNGs
- **Service Worker (Workbox)**:
  - `registerType: 'autoUpdate'`
  - Precaches static shell (`js`, `css`, `html`, `ico`, `png`, `svg`, `woff`, `woff2`, max `5 MB` per file)
  - Excludes `/api/*` from navigation fallback (`navigateFallbackDenylist: [/^\/api\//]`)
  - `CacheFirst` runtime caching (1 year) for Google Fonts
- **Install UX (`usePWAInstall.ts` + `PWAInstallButton.tsx`)**:
  - Mounted in **Landing Page**, **Workspace Top Bar**, **Mobile Menu**, and **Settings**.
  - Captures native `beforeinstallprompt` on supported browsers and shows tailored step-by-step instructions for **iOS Safari**, **Android Chrome**, and **Desktop Chrome/Edge/Safari**.
  - Detects installed standalone mode and hides the button appropriately.
- **Offline Awareness (`OfflineIndicator.tsx`)**: Shows a subtle live offline banner when disconnected while keeping the cached app shell usable.

---

## 12. Branding & Visual Assets

- **Official Logo**: `/public/assets/aistudio/image_f601e179.png` (`1254×1254`) — used in `BrandLogo.tsx`, the boot splash screen, `og:image` / `twitter:image` social preview metadata, and as the source for all generated app icons:
  - `/public/favicon.png` (`64×64`)
  - `/public/apple-touch-icon.png` (`180×180`)
  - `/public/pwa-192x192.png` (`192×192`)
  - `/public/pwa-512x512.png` (`512×512`)
  - `/public/pwa-maskable-512x512.png` (`512×512`, padded on `#000000`)
- **Landing Hero Artwork**: `/public/assets/aistudio/image_fb6683a1.png` — 3D vault visual on the landing page.

---

## 13. Features Explained (End-to-End)

1. **Public Landing Page**: Product overview, hero showcase, feature highlights, PWA install button, Google sign-in entry, and a validated contact form with invisible honeypot spam protection and cooldown.
2. **Overview Dashboard**: Live storage meter against the **5 GB** vault quota, quick file stats, recent activity, and starred shortcuts.
3. **File & Folder Manager (`FilesView`)**:
   - Create/rename/move/color-code nested folders.
   - Grid & list views, filtering, starring, soft-delete to Trash, restore, and permanent delete.
   - Supports documents, images, spreadsheets, presentations, audio, video, archives, and source code.
4. **Encrypted Chunked Upload (`UploadModal`)**:
   - Drag-and-drop or file picker up to **8 MB** per file.
   - Optional client-side **AES-256-GCM** encryption with custom passphrase.
   - Computes **SHA-256** integrity checksum, splits into `520 KB` chunks, updates used quota automatically, and extracts plain-text previews for supported text/code formats.
5. **File Detail & Version Control (`FileDetailDrawer`)**:
   - Preview metadata, checksum, and encryption details.
   - Upload new immutable file versions with version notes and browse/restore history.
   - One-click **AI Summarize & Auto-Tag** and interactive **Ask AI about this file**.
6. **Secure Sharing (`ShareModal`, `SharesView`, `ShareViewer`)**:
   - Generate hashed 256-bit share links with optional **expiration time**, **password protection** (with lockout), **download toggle**, and **recipient email restriction**.
   - Owner dashboard showing **Shared by me**, **Shared with me**, instant **Revoke**, and live **access logs** (views & downloads).
7. **Analytics (`AnalyticsView`)**: Category storage distribution, encryption/share metrics, quota utilization against **5 GB**, and recent vault audit timeline.
8. **Notifications**: Real-time in-app alerts for uploads, shares, access events, deletions, storage limits, security notices, and AI completions.
9. **Settings (`SettingsView`)**: Display name management, **Dark / Light theme** toggle, explicit **AI processing consent**, notification/share alert preferences, and device **Install App** control.

---

## 14. Testing, CI/CD & Verification

- **Automated Unit Tests (`tests/core.test.ts`, run via `npm test`)**: **19 tests** covering:
  - Filename & folder sanitization and traversal blocking
  - File category detection, byte formatting (`5.0 GB`), and email validation
  - `DEFAULT_QUOTA_BYTES` equals exactly `5 GB` (`5,368,709,120`)
  - SHA-256 determinism, 64-char random share tokens, PBKDF2 hashing, and `constantTimeEqual()`
  - AES-256-GCM encrypt/decrypt round-trip & wrong-passphrase rejection
  - Chunk split/reassemble binary integrity
  - Supabase & Cloudflare R2 path sanitizers
  - Cloudflare R2 AWS SigV4 presigned URL signature structure
  - Rate-limiter enforcement in fallback memory backend
  - Scriptable MIME detection (`SVG`/`HTML`/`XML`)
  - Secret redaction, prototype-pollution key stripping, AI MIME allowlist, and JSON `Content-Type` CSRF guard
- **CI Pipeline (`.github/workflows/ci.yml`)**: On every push/PR to `main`, GitHub Actions runs:
  1. `npm install --no-audit --no-fund`
  2. `npm run lint` (`tsc --noEmit`)
  3. `npm test`
  4. `npm run build` (Vite frontend + esbuild server bundle)
  5. `npm audit --omit=dev --audit-level=high`

---

## 15. Environment Variables Reference

See `.env.example` for the template (never commit populated `.env` files):

- **Core / AI Studio / Render**: `GEMINI_API_KEY`, `APP_URL`, `FRONTEND_URL`, `PORT`, `NODE_ENV`, `FIREBASE_WEB_API_KEY` (optional fallback if `firebase-applet-config.json` is omitted)
- **Vercel Frontend**: `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_CLOUDFLARE_TURNSTILE_SITE_KEY`
- **Supabase (Server)**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`
- **Upstash Redis (Server)**: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
- **Cloudflare (Server)**: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_R2_BUCKET`, `CLOUDFLARE_TURNSTILE_SECRET_KEY`

---

## 16. Deployment, Monitoring & Rollback

- **Local Commands**:
  ```bash
  npm install
  npm run lint    # Type-check with TypeScript
  npm test        # Run all 19 unit tests
  npm run build   # Build frontend (dist/) and backend (server.js)
  npm start       # Run production Express server
  ```
- **Health Monitoring**: Configure uptime monitors against `GET /api/health` and inspect structured JSON logs with `X-Request-Id` correlation.
- **Rollbacks**:
  - **Vercel**: *Deployments → previous healthy deploy → Instant Rollback*
  - **Render**: *Events / Deploys → previous healthy deploy → Rollback to this deploy*
  - **Firestore Rules**: *Firebase Console → Firestore → Rules → History*
- **Pending Manual Step for External Multi-Platform Hosting**: When deploying outside AI Studio to Render + Vercel, replace `https://REPLACE_WITH_YOUR_RENDER_SERVICE.onrender.com/api/:path*` in `vercel.json` with your live Render URL and populate your chosen platform secrets in Render/Vercel.


---

## 17. Complete 28-Page Enterprise AI Cloud Platform Upgrade

All original modules, authentication flows, 5 GB quota (`5,368,709,120` bytes), 8 MB chunked file limit, AES-256-GCM encryption, PWA manifest/service worker, and branding remain intact. The workspace is organized into 6 navigation groups containing all 28 platform pages plus `recent` and dual share views (`shared-with-me` / `shared-by-me`).

### Navigation & Page Map

| Group | Pages |
| :--- | :--- |
| **Main** | `overview` (01), `my-files` (02), `recent`, `starred` (03), `trash` (04) |
| **AI Intelligence** | `ai-search` (05), `ai-assistant` (06), `file-intelligence` (07), `cross-file` (08), `ai-memory` (09), `ai-agent` (10), `universal-search` (11) |
| **Knowledge** | `knowledge-graph` (12), `digital-twin` (13), `version-intelligence` (14), `ocr-studio` (15) |
| **Security & Privacy** | `security-center` (16), `security-scanner` (17), `privacy-vault` (18), `shared-with-me` / `shared-by-me` (19 Smart Sharing), `compliance-center` (20) |
| **Cloud Management** | `storage-optimizer` (21), `recovery-vault` (22), `predictive-intelligence` (23), `automations` (24), `integrations` (25) |
| **Collaboration & Insights** | `collaboration` (26), `analytics` (27), `settings` (28) |

A persistent **AI Assistant shortcut** is available both in the top bar and as a floating action button whenever you are outside the AI Assistant page.

### Newly Added Firestore Subcollections (Owner-Isolated, Deployed in `firestore.rules`)

- `/users/{userId}/fileIntelligence/{intelId}` — Deep AI document reports (classification, summary, key points, entities, topics, tags)
- `/users/{userId}/securityScans/{scanId}` — Static + optional VirusTotal SHA-256 scan results, URLs, PII indicators, quarantine state
- `/users/{userId}/securityAlerts/{alertId}` — Security alerts generated from suspicious/high-risk scans
- `/users/{userId}/comparisons/{compId}` — Cross-file intelligence comparisons and cited synthesis reports
- `/users/{userId}/ocrResults/{ocrId}` — Multimodal OCR extractions, Markdown tables, language, and confidence
- `/users/{userId}/backups/{backupId}` (+ `/chunks/{chunkId}`) — Digital Recovery Vault snapshots backed by real binary chunks
- `/users/{userId}/automationRules/{ruleId}` & `/automationExecutions/{execId}` — Upload/manual workflow rules and audit logs
- `/users/{userId}/aiMemory/{memoryId}` — User-controlled searchable AI Memory facts with source references and `active`/`outdated` status
- `/users/{userId}/agentTasks/{taskId}` — AI Agent multi-step task plans with mandatory human approval gate
- `/users/{userId}/workspaces/{wsId}` — Collaboration workspaces organizing collaborator emails and attached vault files
- `/users/{userId}/docComments/{commentId}` — Immutable document annotations and review comments inside workspaces

### Newly Added Authenticated Backend Endpoints (`server.ts`)

All routes require Firebase ID token verification (`requireAuth`), rate limiting (`rateLimit` + `aiUserRateLimit`), and call Gemini server-side with `store: false`:

- `POST /api/ai/intelligence` — Structured File Intelligence analysis
- `POST /api/security/scan` — Structural/static inspection + optional VirusTotal v3 SHA-256 hash reputation lookup
- `POST /api/ai/cross-file` — Multi-document reasoning with verified source citations
- `POST /api/ai/version-diff` — Natural-language summary of changes between document versions
- `POST /api/ai/ocr` — Multimodal image/PDF OCR and Markdown table extraction
- `POST /api/ai/agent` — Natural-language multi-step planning referencing only real vault file IDs
- `POST /api/ai/universal-search` — Cross-language semantic ranking across files, OCR, intelligence, and AI Memory
- `POST /api/ai/predict` — AI capacity forecast narrative distinguishing linear estimates from confirmed events

### Honest Scope & Limitations

- **Security Scanner**: Performs real file-header (magic bytes), extension-spoofing, active script/PDF action, suspicious URL, and PII/secret checks; optional VirusTotal hash lookup activates only when `VIRUSTOTAL_API_KEY` is configured. Basic static checks do not guarantee malware immunity.
- **Compliance Center**: Provides audit export and PII/retention readiness tooling only; it is **not** formal GDPR, SOC 2, HIPAA, or ISO 27001 certification.
- **Predictive Intelligence**: Linear storage projections are labeled explicitly as **Estimates**, separated from **Confirmed** observed vault metrics and 24-hour activity events.
- **Integration Hub**: Reports real live readiness from `GET /api/health`. External drives (Google Drive, OneDrive, Dropbox) are explicitly marked **Not Connected** unless OAuth credentials are configured.
