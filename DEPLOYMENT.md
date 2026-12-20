# CLOUDVAULT SM — Production & Deployment Guide

## Architecture Summary
- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS v4, Recharts, Lucide icons.
- **Backend**: Express (`server.ts` via `tsx`) serving REST endpoints under `/api/*`, verified with Firebase Admin ID token validation and strict per-user ownership checks.
- **Database**: PostgreSQL via Drizzle ORM (`src/db/schema.ts`), storing user profiles, folders, files, binary blobs, version history, hashed share tokens, access audit logs, notifications, activity history, search history, and AI chat history.
- **AI Intelligence**: Server-side `@google/genai` (`gemini-helium`) via the Interactions API for document summarization, categorization, document Q&A, natural-language semantic search, and the Vault Assistant.
- **Encryption**: SHA-256 checksums for every uploaded file, optional true browser-side AES-256-GCM encryption (PBKDF2-SHA256, 210,000 iterations), and optional server-managed AES-256-GCM envelope encryption when `VAULT_MASTER_KEY` is configured.

## Environment Variables
Define these in your hosting environment (never commit `.env` files):

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Server-side Gemini API key for AI Search, Document Intelligence, and Assistant chat. |
| `VAULT_MASTER_KEY` | Optional 64-char hex key or passphrase enabling server-side AES-256-GCM envelope encryption for standard uploads. |
| `SQL_HOST` | PostgreSQL host or Cloud SQL Unix socket directory. |
| `SQL_USER` | Application PostgreSQL username (read/write). |
| `SQL_PASSWORD` | Application PostgreSQL password. |
| `SQL_DB_NAME` | PostgreSQL database name. |
| `SQL_ADMIN_USER` | Migration/admin username used only by `src/db/drizzle.config.ts`. |
| `SQL_ADMIN_PASSWORD` | Migration/admin password used only by `src/db/drizzle.config.ts`. |
| `APP_URL` | Public deployment URL used for links and callbacks. |

## Build & Start Commands
```bash
npm install
npm run lint
npm run build
NODE_ENV=production npm start
```

## Health Check Endpoint
- `GET /api/health` returns JSON confirming server availability and whether server-side encryption (`VAULT_MASTER_KEY`) is enabled.

## External Supabase / Free-Tier Portability
If deploying outside AI Studio (e.g., Vercel frontend + Render backend + Supabase PostgreSQL):
1. Apply the reference schema and Row Level Security policies documented in `migrations/001_cloudvault_schema_and_rls.sql`.
2. Provision Firebase Authentication or map your external auth verifier in `src/middleware/auth.ts`.
3. Configure environment variables above in Render/Vercel project settings.
4. Note: Free-tier storage limits, sleep behavior, and quotas vary by provider and may change over time.
