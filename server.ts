import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  isSupabaseConfigured,
  getSupabaseAdmin,
  sanitizeStoragePath,
  createSupabaseSignedUploadUrl,
  createSupabaseSignedDownloadUrl,
} from './server/supabase.ts';
import { isUpstashConfigured, checkRateLimit } from './server/upstash.ts';
import {
  isCloudflareR2Configured,
  isTurnstileConfigured,
  sanitizeObjectKey,
  createR2PresignedUrl,
  verifyTurnstileToken,
} from './server/cloudflare.ts';
import {
  redactSensitiveText,
  stripPrototypeKeys,
  isAllowedSummarizeMime,
  hasJsonContentType,
} from './server/security.ts';
import { inspectFileSecurity } from './src/lib/securityScanner.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Load optional Firebase Web API key for verifying Firebase ID tokens on storage routes
function getFirebaseWebApiKey(): string {
  if (process.env.FIREBASE_WEB_API_KEY) {
    return process.env.FIREBASE_WEB_API_KEY.trim();
  }
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { apiKey?: string };
      return String(parsed.apiKey || '').trim();
    }
  } catch {
    // Ignore missing or unreadable config file in non-Firebase deployments
  }
  return '';
}

// Parse allowed CORS origins from FRONTEND_URL (comma-separated) plus localhost in dev
function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const configured = process.env.FRONTEND_URL || '';
  for (const entry of configured.split(',')) {
    const trimmed = entry.trim().replace(/\/+$/, '');
    if (trimmed) origins.add(trimmed);
  }
  if (process.env.APP_URL) {
    const appOrigin = process.env.APP_URL.trim().replace(/\/+$/, '');
    if (appOrigin) origins.add(appOrigin);
  }
  if (!isProduction) {
    origins.add(`http://localhost:${PORT}`);
    origins.add(`http://127.0.0.1:${PORT}`);
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
  }
  return origins;
}

// Extract real client IP behind Cloudflare / Render reverse proxies
function getClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

// Verify caller identity via Supabase Auth JWT or Firebase Auth ID token
async function resolveAuthenticatedUserId(req: Request): Promise<string | null> {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 4096) {
    return null;
  }

  // 1) Try Supabase Auth when configured
  const supabaseAdmin = getSupabaseAdmin();
  if (supabaseAdmin) {
    try {
      const { data, error } = await supabaseAdmin.auth.getUser(token);
      if (!error && data.user?.id) {
        return data.user.id;
      }
    } catch {
      // Fall through to Firebase verification
    }
  }

  // 2) Try Firebase Auth ID token verification via Identity Toolkit REST API
  const firebaseApiKey = getFirebaseWebApiKey();
  if (firebaseApiKey) {
    try {
      const verifyRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: token }),
          signal: AbortSignal.timeout(8000),
        },
      );
      if (verifyRes.ok) {
        const verifyData = (await verifyRes.json()) as { users?: Array<{ localId?: string }> };
        const uid = verifyData.users?.[0]?.localId;
        if (uid && /^[a-zA-Z0-9_-]{4,128}$/.test(uid)) {
          return uid;
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

// Shared server-side Gemini client (API key stays strictly on server)
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Distributed rate limiter factory backed by Upstash Redis with automatic in-memory fallback
function makeRateLimiter(scope: string, maxRequests: number, windowSeconds = 60, keyByUser = false) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const subject =
      keyByUser && typeof res.locals.userId === 'string' && res.locals.userId
        ? `${scope}:u:${res.locals.userId}`
        : `${scope}:ip:${getClientIp(req)}`;
    const result = await checkRateLimit(subject, maxRequests, windowSeconds);
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    res.setHeader('X-RateLimit-Backend', result.backend);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.resetInSeconds));
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    next();
  };
}

const rateLimit = makeRateLimiter('api', 30, 60);
const aiUserRateLimit = makeRateLimiter('ai', 20, 60, true);
const strictRateLimit = makeRateLimiter('strict', 10, 60);

// Lightweight payload types coming from authenticated client workspace
interface FileCatalogItem {
  id: string;
  name: string;
  category: string;
  mimeType: string;
  sizeBytes: number;
  folderName?: string;
  isStarred?: boolean;
  isEncrypted?: boolean;
  aiSummary?: string;
  aiKeywords?: string[];
  aiCategory?: string;
  extractedTextPreview?: string;
  createdAt?: string;
}

function sanitizeCatalog(items: unknown): FileCatalogItem[] {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 120).map((raw) => {
    const item = raw as Record<string, unknown>;
    return {
      id: String(item.id || '').slice(0, 128),
      name: String(item.name || 'Untitled').slice(0, 240),
      category: String(item.category || 'other').slice(0, 40),
      mimeType: String(item.mimeType || 'application/octet-stream').slice(0, 120),
      sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : 0,
      folderName: typeof item.folderName === 'string' ? item.folderName.slice(0, 120) : 'My Files',
      isStarred: Boolean(item.isStarred),
      isEncrypted: Boolean(item.isEncrypted),
      aiSummary: typeof item.aiSummary === 'string' ? item.aiSummary.slice(0, 600) : '',
      aiKeywords: Array.isArray(item.aiKeywords)
        ? item.aiKeywords.slice(0, 10).map((k) => String(k).slice(0, 40))
        : [],
      aiCategory: typeof item.aiCategory === 'string' ? item.aiCategory.slice(0, 60) : '',
      extractedTextPreview:
        typeof item.extractedTextPreview === 'string'
          ? item.extractedTextPreview.slice(0, 1200)
          : '',
      createdAt: typeof item.createdAt === 'string' ? item.createdAt.slice(0, 40) : '',
    };
  }).filter((item) => item.id.length > 0);
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** exp).toFixed(exp === 0 ? 0 : 1)} ${units[exp]}`;
}

function mapGeminiError(error: unknown): { status: number; message: string } {
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: 'AI features require GEMINI_API_KEY in Settings > Secrets.' };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return { status: 403, message: 'Gemini API key rejected. Please verify your key in Settings > Secrets.' };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, message: 'AI rate limit reached. Please retry in a few moments.' };
  }
  return { status: 500, message: 'AI processing failed. Please try again.' };
}

async function startServer() {
  const app = express();

  app.disable('x-powered-by');
  // Trust Render / Cloudflare reverse-proxy headers for accurate client IP detection
  app.set('trust proxy', 1);

  // Strict origin-allowlist CORS middleware (no wildcard on API routes)
  const allowedOrigins = getAllowedOrigins();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin.replace(/\/+$/, ''))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Request ID & structured JSON monitoring logs (never logs secrets, headers, or request bodies)
  app.use((req, res, next) => {
    const requestId =
      (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id'].slice(0, 64)) ||
      crypto.randomUUID();
    const startMs = Date.now();
    res.setHeader('X-Request-Id', requestId);
    res.on('finish', () => {
      if (!req.path.startsWith('/api/')) return;
      const entry = {
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - startMs,
        timestamp: new Date().toISOString(),
      };
      console.log(JSON.stringify(entry));
    });
    next();
  });

  // Security headers (production CSP keeps Firebase popup auth and cloud integrations working)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
    }
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self' https://apis.google.com https://challenges.cloudflare.com",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' https://fonts.gstatic.com",
          "img-src 'self' data: blob: https://*.googleusercontent.com",
          "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://*.supabase.co https://*.r2.cloudflarestorage.com https://challenges.cloudflare.com",
          "frame-src 'self' https://*.firebaseapp.com https://challenges.cloudflare.com",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; '),
      );
    }
    next();
  });

  // Lightweight gzip compression for JSON API responses > 1 KB (zero extra dependencies)
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) {
      next();
      return;
    }
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    if (!acceptEncoding.includes('gzip')) {
      next();
      return;
    }
    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      const payload = Buffer.from(JSON.stringify(body), 'utf8');
      if (payload.length < 1024 || res.headersSent) {
        return originalJson(body);
      }
      const compressed = zlib.gzipSync(payload);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      return res.send(compressed);
    };
    next();
  });

  // Reject non-JSON POST payloads on /api/* (blocks simple cross-site HTML form CSRF requests)
  app.use('/api', (req, res, next) => {
    if (req.method === 'POST' && !hasJsonContentType(req.headers['content-type'])) {
      res.status(415).json({ error: 'Content-Type must be application/json.' });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '12mb' }));

  // Clean JSON error handling for malformed JSON or oversized bodies (never leaks stack traces)
  app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    next(err);
  });

  // Strip prototype-pollution keys from all parsed API request bodies
  app.use('/api', (req, _res, next) => {
    if (req.body && typeof req.body === 'object') {
      req.body = stripPrototypeKeys(req.body);
    }
    next();
  });

  // Auth middleware for protected API endpoints
  async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
    const userId = await resolveAuthenticatedUserId(req);
    if (!userId) {
      res.status(401).json({ error: 'Authentication required. Please sign in and try again.' });
      return;
    }
    res.locals.userId = userId;
    next();
  }

  // Health Check (non-sensitive readiness flags only)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'CLOUDVAULT SM',
      uptimeSeconds: Math.round(process.uptime()),
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      supabaseConfigured: isSupabaseConfigured(),
      upstashConfigured: isUpstashConfigured(),
      cloudflareR2Configured: isCloudflareR2Configured(),
      turnstileConfigured: isTurnstileConfigured(),
      circlHashlookupEnabled: true,
      virusTotalConfigured: Boolean(process.env.VIRUSTOTAL_API_KEY),
      timestamp: new Date().toISOString(),
    });
  });

  // Sanitized client-side error reporting endpoint (strictly rate limited & secret-redacted)
  app.post('/api/client-error', strictRateLimit, (req, res) => {
    const source = ['error-boundary', 'window-error', 'unhandled-rejection'].includes(
      String(req.body?.source || ''),
    )
      ? String(req.body.source)
      : 'unknown';
    const message = redactSensitiveText(String(req.body?.message || '')).slice(0, 500);
    const route = String(req.body?.route || '/').slice(0, 160);
    if (message) {
      console.error(
        JSON.stringify({
          level: 'error',
          type: 'client_error',
          source,
          route,
          message,
          timestamp: new Date().toISOString(),
        }),
      );
    }
    res.status(204).end();
  });

  // -------------------------------------------------------
  // Supabase Private Storage Signed URLs (authenticated & user-scoped)
  // -------------------------------------------------------
  app.post('/api/storage/supabase/signed-url', rateLimit, async (req, res) => {
    try {
      if (!isSupabaseConfigured()) {
        res.status(503).json({ error: 'Supabase Storage is not configured on this server.' });
        return;
      }

      const userId = await resolveAuthenticatedUserId(req);
      if (!userId) {
        res.status(401).json({ error: 'Authentication required to access private storage URLs.' });
        return;
      }

      const action = req.body?.action === 'upload' ? 'upload' : req.body?.action === 'download' ? 'download' : '';
      if (!action) {
        res.status(400).json({ error: 'Action must be "upload" or "download".' });
        return;
      }

      const rawPath = typeof req.body?.path === 'string' ? req.body.path : '';
      const relativePath = sanitizeStoragePath(rawPath).replace(/^users\/[^/]+\//, '');
      if (!relativePath) {
        res.status(400).json({ error: 'A valid storage path is required.' });
        return;
      }

      const scopedPath = `users/${sanitizeStoragePath(userId)}/${relativePath}`;

      if (action === 'upload') {
        const result = await createSupabaseSignedUploadUrl(scopedPath);
        res.json(result);
        return;
      }

      const expiresInSeconds =
        typeof req.body?.expiresInSeconds === 'number' ? req.body.expiresInSeconds : 300;
      const result = await createSupabaseSignedDownloadUrl(scopedPath, expiresInSeconds);
      res.json({ ...result, path: scopedPath });
    } catch (error) {
      console.error('Supabase signed URL error:', error);
      res.status(500).json({ error: 'Failed to generate Supabase signed URL.' });
    }
  });

  // -------------------------------------------------------
  // Cloudflare R2 Presigned URLs (authenticated & user-scoped)
  // -------------------------------------------------------
  app.post('/api/storage/r2/presign', rateLimit, async (req, res) => {
    try {
      if (!isCloudflareR2Configured()) {
        res.status(503).json({ error: 'Cloudflare R2 storage is not configured on this server.' });
        return;
      }

      const userId = await resolveAuthenticatedUserId(req);
      if (!userId) {
        res.status(401).json({ error: 'Authentication required to access R2 object URLs.' });
        return;
      }

      const method = req.body?.method === 'PUT' ? 'PUT' : req.body?.method === 'GET' ? 'GET' : '';
      if (!method) {
        res.status(400).json({ error: 'Method must be "GET" or "PUT".' });
        return;
      }

      const rawKey = typeof req.body?.objectKey === 'string' ? req.body.objectKey : '';
      const relativeKey = sanitizeObjectKey(rawKey).replace(/^users\/[^/]+\//, '');
      if (!relativeKey) {
        res.status(400).json({ error: 'A valid objectKey is required.' });
        return;
      }

      const scopedKey = `users/${sanitizeObjectKey(userId)}/${relativeKey}`;
      const expiresInSeconds =
        typeof req.body?.expiresInSeconds === 'number' ? req.body.expiresInSeconds : 300;

      const result = createR2PresignedUrl({
        objectKey: scopedKey,
        method,
        expiresInSeconds,
      });
      res.json(result);
    } catch (error) {
      console.error('Cloudflare R2 presign error:', error);
      res.status(500).json({ error: 'Failed to generate Cloudflare R2 presigned URL.' });
    }
  });

  // -------------------------------------------------------
  // Cloudflare Turnstile Verification
  // -------------------------------------------------------
  app.post('/api/security/turnstile/verify', strictRateLimit, async (req, res) => {
    try {
      if (!isTurnstileConfigured()) {
        res.status(503).json({ error: 'Cloudflare Turnstile is not configured on this server.' });
        return;
      }

      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token || token.length > 4096) {
        res.status(400).json({ error: 'A valid Turnstile token is required.' });
        return;
      }

      const clientIp = getClientIp(req);
      const verification = await verifyTurnstileToken(token, clientIp);
      res.status(verification.success ? 200 : 403).json(verification);
    } catch (error) {
      console.error('Turnstile verification error:', error);
      res.status(502).json({ error: 'Failed to verify Turnstile challenge.' });
    }
  });

  // -------------------------------------------------------
  // AI Semantic Search
  // -------------------------------------------------------
  app.post('/api/ai/search', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const queryText = String(req.body?.query || '').trim().slice(0, 300);
      if (!queryText) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }

      const catalog = sanitizeCatalog(req.body?.files);
      if (catalog.length === 0) {
        res.json({ matches: [], summary: 'Your vault has no indexed files matching this query yet.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the semantic search engine for CLOUDVAULT SM. Given a user natural language query and ONLY the authorized files in their vault catalog, identify and rank the most relevant files. Match by meaning, topic, filename, category, date, summary, keywords, and extracted text preview. Never invent file IDs not present in the catalog. Return concise relevance reasons.',
        input: JSON.stringify({
          query: queryText,
          files: catalog,
        }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: {
                type: 'string',
                description: 'One short sentence summarizing what was found.',
              },
              matches: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    fileId: { type: 'string' },
                    relevance: { type: 'number', description: 'Score from 0 to 100.' },
                    reason: { type: 'string', description: 'Short explanation why this file matches.' },
                  },
                  required: ['fileId', 'relevance', 'reason'],
                },
              },
            },
            required: ['summary', 'matches'],
          },
        },
      });

      const validIds = new Set(catalog.map((f) => f.id));
      const parsed = JSON.parse(interaction.output_text?.trim() || '{"summary":"","matches":[]}') as {
        summary?: string;
        matches?: { fileId: string; relevance: number; reason: string }[];
      };

      const matches = (parsed.matches || [])
        .filter((m) => validIds.has(m.fileId) && m.relevance >= 20)
        .sort((a, b) => b.relevance - a.relevance)
        .slice(0, 20);

      res.json({
        summary: parsed.summary || `Found ${matches.length} relevant file(s).`,
        matches,
      });
    } catch (error) {
      console.error('AI Search error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // AI Document Summarization & Auto-Categorization
  // -------------------------------------------------------
  app.post('/api/ai/summarize', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const filename = String(req.body?.filename || 'Document').slice(0, 240);
      const mimeType = String(req.body?.mimeType || 'text/plain').slice(0, 120);
      const textContent = typeof req.body?.textContent === 'string' ? req.body.textContent.slice(0, 30000) : '';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

      if (!textContent && !base64Data) {
        res.status(400).json({ error: 'Provide document text or file data to analyze.' });
        return;
      }

      if (base64Data) {
        if (base64Data.length > 11_000_000) {
          res.status(413).json({ error: 'Attached file exceeds maximum analysis size (8 MB).' });
          return;
        }
        if (!isAllowedSummarizeMime(mimeType)) {
          res.status(415).json({ error: 'Unsupported attachment type for AI analysis.' });
          return;
        }
      }

      const ai = getGeminiClient();
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      > = [];

      if (base64Data && mimeType.startsWith('image/')) {
        inputBlocks.push({ type: 'image', mime_type: mimeType, data: base64Data });
      } else if (base64Data && mimeType === 'application/pdf') {
        inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: base64Data });
      }

      const prompt = textContent
        ? `Analyze the file "${filename}" (${mimeType}). Produce a concise, helpful summary, extract up to 8 keywords, classify it into a short human-readable document category (e.g. Certificate, Invoice, Research Paper, Source Code, Resume, Contract, Study Notes, Financial Report, Project Image), and provide key extracted plain-text notes.\n\nContent:\n${textContent}`
        : `Analyze the attached file "${filename}" (${mimeType}). Produce a concise, helpful summary, extract up to 8 keywords, classify it into a short human-readable document category, and transcribe/extract key readable text for future semantic search.`;

      inputBlocks.push({ type: 'text', text: prompt });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the document intelligence engine for CLOUDVAULT SM. Never fabricate facts not present in the source file. Keep summaries crisp (2-5 sentences) and actionable.',
        input: inputBlocks,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              aiCategory: { type: 'string' },
              keywords: {
                type: 'array',
                items: { type: 'string' },
              },
              extractedText: { type: 'string' },
            },
            required: ['summary', 'aiCategory', 'keywords', 'extractedText'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        summary?: string;
        aiCategory?: string;
        keywords?: string[];
        extractedText?: string;
      };

      res.json({
        summary: String(parsed.summary || '').slice(0, 3800),
        aiCategory: String(parsed.aiCategory || 'General Document').slice(0, 60),
        keywords: Array.isArray(parsed.keywords)
          ? parsed.keywords.slice(0, 12).map((k) => String(k).slice(0, 50))
          : [],
        extractedText: String(parsed.extractedText || textContent || '').slice(0, 24000),
      });
    } catch (error) {
      console.error('AI Summarize error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // AI Document Question Answering
  // -------------------------------------------------------
  app.post('/api/ai/ask', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const filename = String(req.body?.filename || 'Document').slice(0, 240);
      const question = String(req.body?.question || '').trim().slice(0, 800);
      const contextText = String(req.body?.contextText || '').slice(0, 30000);
      const summary = String(req.body?.summary || '').slice(0, 4000);

      if (!question) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You answer questions strictly based on the provided document content and summary from CLOUDVAULT SM. If the answer is not found in the document, state that clearly. Keep responses concise and well-structured.',
        input: `File: ${filename}\n\nSummary:\n${summary || 'None yet'}\n\nDocument Excerpt:\n${contextText || 'No extracted text available.'}\n\nQuestion: ${question}`,
      });

      res.json({
        answer: interaction.output_text?.trim() || 'I could not find an answer in this document.',
      });
    } catch (error) {
      console.error('AI Ask error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // AI CLOUDVAULT Assistant Chat
  // -------------------------------------------------------
  app.post('/api/ai/assistant', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const message = String(req.body?.message || '').trim().slice(0, 1500);
      if (!message) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      const catalog = sanitizeCatalog(req.body?.files);
      const storage = (req.body?.storage || {}) as {
        usedBytes?: number;
        quotaBytes?: number;
        fileCount?: number;
        folderCount?: number;
        encryptedCount?: number;
        sharedCount?: number;
      };
      const history = Array.isArray(req.body?.history)
        ? (req.body.history as Array<{ role?: string; content?: string }>).slice(-8).map((h) => ({
            role: h.role === 'assistant' ? 'assistant' : 'user',
            content: String(h.content || '').slice(0, 1200),
          }))
        : [];
      const securitySummary = Array.isArray(req.body?.securitySummary)
        ? (req.body.securitySummary as Array<Record<string, unknown>>).slice(0, 30).map((s) => ({
            fileId: String(s.fileId || '').slice(0, 128),
            filename: String(s.filename || '').slice(0, 160),
            status: String(s.status || '').slice(0, 32),
            riskScore: Number(s.riskScore || 0),
          }))
        : [];
      const knowledgeSummary = Array.isArray(req.body?.knowledgeSummary)
        ? (req.body.knowledgeSummary as Array<Record<string, unknown>>).slice(0, 30).map((k) => ({
            fileId: String(k.fileId || '').slice(0, 128),
            documentType: String(k.documentType || '').slice(0, 80),
            topics: Array.isArray(k.topics) ? k.topics.slice(0, 6).map((t) => String(t).slice(0, 48)) : [],
            people: Array.isArray(k.people) ? k.people.slice(0, 6).map((t) => String(t).slice(0, 48)) : [],
            organizations: Array.isArray(k.organizations) ? k.organizations.slice(0, 6).map((t) => String(t).slice(0, 48)) : [],
          }))
        : [];

      const ai = getGeminiClient();
      const contextPayload = {
        storageSummary: {
          used: formatBytes(Number(storage.usedBytes || 0)),
          quota: formatBytes(Number(storage.quotaBytes || 5368709120)),
          available: formatBytes(Math.max(0, Number(storage.quotaBytes || 5368709120) - Number(storage.usedBytes || 0))),
          fileCount: Number(storage.fileCount || catalog.length),
          folderCount: Number(storage.folderCount || 0),
          encryptedCount: Number(storage.encryptedCount || 0),
          sharedCount: Number(storage.sharedCount || 0),
        },
        authorizedFiles: catalog,
        securityScans: securitySummary,
        knowledgeGraphEntities: knowledgeSummary,
        recentConversation: history,
        userQuestion: message,
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the enterprise AI CLOUDVAULT SM Assistant. Help the authenticated user locate files, compare multiple documents, explain security scan results, answer knowledge graph entity questions, recommend storage optimizations, suggest workflow automations, and answer questions strictly using ONLY the authorized files, security scans, knowledge entities, and storage stats provided. Never fabricate files or claim access to other users\' data. Cite matching file IDs in matchedFileIds. If the user explicitly asks to star, move, back up, or move a file to trash, set proposedAction to that single action so the UI can ask for explicit confirmation before executing—never claim an action was already executed. Otherwise set proposedAction to null.',
        input: JSON.stringify(contextPayload),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              matchedFileIds: {
                type: 'array',
                items: { type: 'string' },
              },
              proposedAction: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['star', 'trash', 'backup', 'move'] },
                  fileId: { type: 'string' },
                  targetFolderName: { type: 'string' },
                  reason: { type: 'string' },
                },
                required: ['type', 'fileId', 'reason'],
              },
            },
            required: ['reply', 'matchedFileIds'],
          },
        },
      });

      const validIds = new Set(catalog.map((f) => f.id));
      const parsed = JSON.parse(interaction.output_text?.trim() || '{"reply":"","matchedFileIds":[]}') as {
        reply?: string;
        matchedFileIds?: string[];
        proposedAction?: { type?: string; fileId?: string; targetFolderName?: string; reason?: string } | null;
      };

      let proposedAction: { type: string; fileId: string; targetFolderName?: string; reason: string } | null = null;
      if (
        parsed.proposedAction &&
        typeof parsed.proposedAction.type === 'string' &&
        ['star', 'trash', 'backup', 'move'].includes(parsed.proposedAction.type) &&
        typeof parsed.proposedAction.fileId === 'string' &&
        validIds.has(parsed.proposedAction.fileId)
      ) {
        proposedAction = {
          type: parsed.proposedAction.type,
          fileId: parsed.proposedAction.fileId,
          targetFolderName: typeof parsed.proposedAction.targetFolderName === 'string'
            ? parsed.proposedAction.targetFolderName.slice(0, 120)
            : undefined,
          reason: String(parsed.proposedAction.reason || 'Confirm this vault action.').slice(0, 240),
        };
      }

      res.json({
        reply: String(parsed.reply || 'I reviewed your vault and am ready to help.').slice(0, 7500),
        matchedFileIds: Array.isArray(parsed.matchedFileIds)
          ? parsed.matchedFileIds.filter((id) => validIds.has(id)).slice(0, 10)
          : [],
        proposedAction,
      });
    } catch (error) {
      console.error('AI Assistant error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // Module 01: AI File Intelligence (Deep Document Report)
  // -------------------------------------------------------
  app.post('/api/ai/intelligence', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const filename = String(req.body?.filename || 'Document').slice(0, 240);
      const mimeType = String(req.body?.mimeType || 'text/plain').slice(0, 120);
      const textContent = typeof req.body?.textContent === 'string' ? req.body.textContent.slice(0, 32000) : '';
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

      if (!textContent && !base64Data) {
        res.status(400).json({ error: 'Provide document text or file data for intelligence analysis.' });
        return;
      }
      if (base64Data) {
        if (base64Data.length > 11_000_000) {
          res.status(413).json({ error: 'File exceeds maximum 8 MB analysis limit.' });
          return;
        }
        if (!isAllowedSummarizeMime(mimeType)) {
          res.status(415).json({ error: 'Unsupported attachment format for multimodal intelligence.' });
          return;
        }
      }

      const ai = getGeminiClient();
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
      > = [];
      if (base64Data && mimeType.startsWith('image/')) {
        inputBlocks.push({ type: 'image', mime_type: mimeType, data: base64Data });
      } else if (base64Data && mimeType === 'application/pdf') {
        inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: base64Data });
      }

      inputBlocks.push({
        type: 'text',
        text: `Produce a complete enterprise AI File Intelligence report for "${filename}" (${mimeType}). Extract ONLY facts present in the source—never invent entities, dates, or amounts.\n${textContent ? `\nSource Content:\n${textContent}` : ''}`,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the CLOUDVAULT SM AI File Intelligence engine. Return crisp structured JSON extracting classification, summary, key points, topics, tags, named entities (people, organizations, dates, amounts, locations), language, estimated reading time in minutes, and a concise suggested folder name.',
        input: inputBlocks,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              documentType: { type: 'string' },
              summary: { type: 'string' },
              keyPoints: { type: 'array', items: { type: 'string' } },
              topics: { type: 'array', items: { type: 'string' } },
              tags: { type: 'array', items: { type: 'string' } },
              people: { type: 'array', items: { type: 'string' } },
              organizations: { type: 'array', items: { type: 'string' } },
              dates: { type: 'array', items: { type: 'string' } },
              amounts: { type: 'array', items: { type: 'string' } },
              locations: { type: 'array', items: { type: 'string' } },
              language: { type: 'string' },
              readingTimeMinutes: { type: 'number' },
              suggestedFolder: { type: 'string' },
            },
            required: [
              'documentType', 'summary', 'keyPoints', 'topics', 'tags',
              'people', 'organizations', 'dates', 'amounts', 'locations',
              'language', 'readingTimeMinutes', 'suggestedFolder',
            ],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Record<string, unknown>;
      const list = (k: string, max: number) =>
        Array.isArray(parsed[k])
          ? (parsed[k] as unknown[]).slice(0, max).map((v) => String(v || '').trim()).filter(Boolean)
          : [];

      res.json({
        documentType: String(parsed.documentType || 'General Document').slice(0, 80),
        summary: String(parsed.summary || '').slice(0, 3800),
        keyPoints: list('keyPoints', 15),
        topics: list('topics', 12),
        tags: list('tags', 15),
        people: list('people', 20),
        organizations: list('organizations', 20),
        dates: list('dates', 20),
        amounts: list('amounts', 20),
        locations: list('locations', 20),
        language: String(parsed.language || 'English').slice(0, 60),
        readingTimeMinutes: Math.max(0, Math.min(1000, Number(parsed.readingTimeMinutes) || 1)),
        suggestedFolder: String(parsed.suggestedFolder || 'Documents').slice(0, 120),
      });
    } catch (error) {
      console.error('AI Intelligence error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // Module 02: AI Security Scanner (+ optional VirusTotal v3 hash check)
  // -------------------------------------------------------
  app.post('/api/security/scan', rateLimit, requireAuth, async (req, res) => {
    try {
      const filename = String(req.body?.filename || 'file').slice(0, 240);
      const mimeType = String(req.body?.mimeType || 'application/octet-stream').slice(0, 120);
      const checksumSha256 = String(req.body?.checksumSha256 || '').toLowerCase();
      const headerBytes = Array.isArray(req.body?.headerBytes)
        ? req.body.headerBytes.slice(0, 32).filter((b: unknown) => typeof b === 'number' && b >= 0 && b <= 255)
        : [];
      const textSample = typeof req.body?.textSample === 'string' ? req.body.textSample.slice(0, 60000) : '';

      const base = inspectFileSecurity({
        filename,
        mimeType,
        headerBytes,
        textContent: textSample,
      });

      let externalEngineUsed = false;
      const activeEngines: string[] = ['CLOUDVAULT Static Inspection'];
      let riskScore = base.riskScore;
      let status = base.status;
      const findings = [...base.findings];

      // 1. Live CIRCL Hashlookup SHA-256 threat & software reputation (zero API key required; hash only, never file bytes)
      if (/^[a-f0-9]{64}$/.test(checksumSha256)) {
        try {
          const circlRes = await fetch(`https://hashlookup.circl.lu/lookup/sha256/${checksumSha256}`, {
            signal: AbortSignal.timeout(5000),
          });
          if (circlRes.ok) {
            externalEngineUsed = true;
            activeEngines.push('CIRCL Hashlookup');
            const circlData = (await circlRes.json()) as {
              KnownMalicious?: string;
              source?: string;
              db?: string;
              'hashlookup:trust'?: number;
            };
            if (circlData.KnownMalicious) {
              riskScore = Math.max(riskScore, 90);
              status = 'high_risk';
              findings.unshift({
                code: 'CIRCL_KNOWN_MALICIOUS',
                severity: 'critical',
                title: `Threat intelligence flagged known malicious hash`,
                detail: `CIRCL Hashlookup matched this SHA-256 against threat feed "${String(circlData.KnownMalicious).slice(0, 80)}". Quarantine immediately.`,
              });
            } else {
              const trust = typeof circlData['hashlookup:trust'] === 'number' ? circlData['hashlookup:trust'] : null;
              const src = String(circlData.source || circlData.db || 'NSRL/CIRCL').slice(0, 80);
              findings.push({
                code: 'CIRCL_KNOWN_FILE',
                severity: 'info',
                title: 'CIRCL Hashlookup: recognized software reference',
                detail: `Matched "${src}"${trust !== null ? ` (trust score: ${trust})` : ''} with no KnownMalicious flag.`,
              });
            }
          } else if (circlRes.status === 404) {
            externalEngineUsed = true;
            activeEngines.push('CIRCL Hashlookup');
            findings.push({
              code: 'CIRCL_UNKNOWN',
              severity: 'info',
              title: 'CIRCL Hashlookup: no known malicious match',
              detail: 'SHA-256 hash is not listed in CIRCL known-malicious or NSRL feeds (typical for personal/unique documents).',
            });
          }
        } catch {
          // Gracefully continue if CIRCL Hashlookup is unreachable or times out
        }
      }

      // 2. Optional VirusTotal API v3 hash lookup (never uploads user file bytes, only SHA-256 hash)
      const vtKey = process.env.VIRUSTOTAL_API_KEY?.trim();
      if (vtKey && /^[a-f0-9]{64}$/.test(checksumSha256)) {
        try {
          const vtRes = await fetch(`https://www.virustotal.com/api/v3/files/${checksumSha256}`, {
            headers: { 'x-apikey': vtKey },
            signal: AbortSignal.timeout(7000),
          });
          if (vtRes.ok) {
            externalEngineUsed = true;
            activeEngines.push('VirusTotal API v3');
            const vtData = (await vtRes.json()) as {
              data?: { attributes?: { last_analysis_stats?: { malicious?: number; suspicious?: number } } };
            };
            const stats = vtData.data?.attributes?.last_analysis_stats;
            const malicious = Number(stats?.malicious || 0);
            const suspicious = Number(stats?.suspicious || 0);
            if (malicious > 0) {
              riskScore = Math.max(riskScore, Math.min(100, 75 + malicious * 3));
              status = 'high_risk';
              findings.unshift({
                code: 'VT_MALICIOUS',
                severity: 'critical',
                title: `VirusTotal flagged ${malicious} malicious engine detection(s)`,
                detail: `Hash matched known malicious indicators across ${malicious} engine(s) (${suspicious} suspicious). Quarantine immediately.`,
              });
            } else if (suspicious > 0) {
              riskScore = Math.max(riskScore, 45);
              if (status === 'safe') status = 'suspicious';
              findings.unshift({
                code: 'VT_SUSPICIOUS',
                severity: 'medium',
                title: `VirusTotal flagged ${suspicious} suspicious detection(s)`,
                detail: 'Review this file carefully before opening or sharing.',
              });
            } else {
              findings.push({
                code: 'VT_CLEAN',
                severity: 'info',
                title: 'VirusTotal hash check: 0 malicious hits',
                detail: 'SHA-256 hash had no known malicious detections at scan time.',
              });
            }
          } else if (vtRes.status === 404) {
            externalEngineUsed = true;
            activeEngines.push('VirusTotal API v3');
            findings.push({
              code: 'VT_UNKNOWN',
              severity: 'info',
              title: 'VirusTotal: hash not previously seen',
              detail: 'File hash has no prior VirusTotal report. Rely on static inspection and sender trust.',
            });
          }
        } catch {
          // Gracefully continue with other active layers if VirusTotal times out
        }
      }

      const engineSummary = `${activeEngines.join(' + ')} (hash-only external lookup; file contents never leave your vault).`;

      res.json({
        status,
        riskScore,
        findings: findings.slice(0, 30),
        urlsFound: base.urlsFound,
        piiTypes: base.piiTypes,
        externalEngineUsed,
        engineSummary,
      });
    } catch (error) {
      console.error('Security scan error:', error);
      res.status(500).json({ error: 'Security scan failed.' });
    }
  });

  // -------------------------------------------------------
  // Module 04: Cross-File Intelligence (Multi-Doc Reasoning & Citations)
  // -------------------------------------------------------
  app.post('/api/ai/cross-file', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const mode = String(req.body?.mode || 'qa');
      const prompt = String(req.body?.prompt || '').trim().slice(0, 1000);
      const rawDocs = Array.isArray(req.body?.documents) ? req.body.documents.slice(0, 15) : [];

      if (!prompt || rawDocs.length === 0) {
        res.status(400).json({ error: 'Select at least one file and enter your cross-file question or command.' });
        return;
      }

      const docs = rawDocs.map((d: Record<string, unknown>) => ({
        fileId: String(d.fileId || '').slice(0, 128),
        filename: String(d.filename || 'Untitled').slice(0, 240),
        summary: String(d.summary || '').slice(0, 1800),
        excerpt: String(d.excerpt || '').slice(0, 4000),
        topics: Array.isArray(d.topics) ? d.topics.slice(0, 10) : [],
      })).filter((d: { fileId: string }) => d.fileId.length > 0);

      const validMap = new Map<string, string>(docs.map((d: { fileId: string; filename: string }) => [d.fileId, d.filename]));
      const ai = getGeminiClient();

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the CLOUDVAULT SM Cross-File Intelligence engine. Analyze ONLY the supplied user documents. Never invent facts, numbers, pages, or file IDs. Always cite exact fileId and filename values from the provided list for every key claim. Return structured JSON.',
        input: JSON.stringify({ mode, userCommand: prompt, documents: docs }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              answer: { type: 'string' },
              highlights: { type: 'array', items: { type: 'string' } },
              citations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    fileId: { type: 'string' },
                    filename: { type: 'string' },
                    excerpt: { type: 'string' },
                  },
                  required: ['fileId', 'filename', 'excerpt'],
                },
              },
            },
            required: ['answer', 'highlights', 'citations'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        answer?: string;
        highlights?: string[];
        citations?: Array<{ fileId: string; filename: string; excerpt: string }>;
      };

      const citations = (parsed.citations || [])
        .filter((c) => validMap.has(c.fileId))
        .slice(0, 20)
        .map((c) => ({
          fileId: c.fileId,
          filename: validMap.get(c.fileId) || c.filename,
          excerpt: String(c.excerpt || '').slice(0, 320),
        }));

      res.json({
        answer: String(parsed.answer || 'No grounded findings could be extracted.').slice(0, 11500),
        highlights: Array.isArray(parsed.highlights)
          ? parsed.highlights.slice(0, 15).map((h) => String(h).slice(0, 280))
          : [],
        citations,
      });
    } catch (error) {
      console.error('Cross-File Intelligence error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // Module 06: AI Version Diff Summary
  // -------------------------------------------------------
  app.post('/api/ai/version-diff', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const filename = String(req.body?.filename || 'Document').slice(0, 240);
      const oldLabel = String(req.body?.oldLabel || 'Previous Version').slice(0, 60);
      const newLabel = String(req.body?.newLabel || 'Current Version').slice(0, 60);
      const oldText = String(req.body?.oldText || '').slice(0, 16000);
      const newText = String(req.body?.newText || '').slice(0, 16000);

      if (!oldText && !newText) {
        res.status(400).json({ error: 'Provide text content from both versions to summarize differences.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You summarize document changes between two versions in CLOUDVAULT SM. Be precise and concise: list key additions, removals, and modifications. Never fabricate content not present in the texts.',
        input: `File: ${filename}\n\n--- ${oldLabel} ---\n${oldText}\n\n--- ${newLabel} ---\n${newText}`,
      });

      res.json({
        summary: interaction.output_text?.trim() || 'No significant textual changes detected.',
      });
    } catch (error) {
      console.error('Version diff AI error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // Module 07: OCR Studio (Multimodal Gemini OCR + Table Extraction)
  // -------------------------------------------------------
  app.post('/api/ai/ocr', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const filename = String(req.body?.filename || 'scan').slice(0, 240);
      const mimeType = String(req.body?.mimeType || 'image/png').slice(0, 120);
      const languageHint = String(req.body?.languageHint || 'Auto-detect').slice(0, 60);
      const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

      if (!base64Data) {
        res.status(400).json({ error: 'Image or scanned PDF data is required for OCR.' });
        return;
      }
      if (base64Data.length > 11_000_000) {
        res.status(413).json({ error: 'File exceeds the 8 MB OCR limit.' });
        return;
      }
      if (!isAllowedSummarizeMime(mimeType)) {
        res.status(415).json({ error: 'OCR Studio supports PNG, JPEG, WebP, GIF, and PDF files.' });
        return;
      }

      const ai = getGeminiClient();
      const mediaBlock = mimeType === 'application/pdf'
        ? { type: 'document' as const, mime_type: 'application/pdf', data: base64Data }
        : { type: 'image' as const, mime_type: mimeType, data: base64Data };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the CLOUDVAULT SM OCR Studio engine. Accurately transcribe all visible text preserving reading order and line breaks. Extract any tables as clean Markdown tables in tablesMarkdown. Identify the primary language, honest extraction confidence (high, medium, or low), and a 2-sentence summary.',
        input: [
          mediaBlock,
          {
            type: 'text',
            text: `Perform full OCR extraction on "${filename}". Language hint: ${languageHint}. Return JSON.`,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              extractedText: { type: 'string' },
              tablesMarkdown: { type: 'string' },
              language: { type: 'string' },
              confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
              summary: { type: 'string' },
            },
            required: ['extractedText', 'tablesMarkdown', 'language', 'confidence', 'summary'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        extractedText?: string;
        tablesMarkdown?: string;
        language?: string;
        confidence?: 'high' | 'medium' | 'low';
        summary?: string;
      };

      res.json({
        extractedText: String(parsed.extractedText || '').slice(0, 24500),
        tablesMarkdown: String(parsed.tablesMarkdown || '').slice(0, 9500),
        language: String(parsed.language || languageHint).slice(0, 60),
        confidence: parsed.confidence === 'high' || parsed.confidence === 'low' ? parsed.confidence : 'medium',
        summary: String(parsed.summary || '').slice(0, 2800),
      });
    } catch (error) {
      console.error('OCR Studio error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // Page 10: AI Agent (Multi-Step Planning with Human Approval Gate)
  // -------------------------------------------------------
  app.post('/api/ai/agent', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const goal = String(req.body?.goal || '').trim().slice(0, 800);
      const rawFiles = Array.isArray(req.body?.files) ? req.body.files.slice(0, 40) : [];
      const rawFolders = Array.isArray(req.body?.folders) ? req.body.folders.slice(0, 30) : [];
      const rawScans = Array.isArray(req.body?.scans) ? req.body.scans.slice(0, 40) : [];

      if (!goal) {
        res.status(400).json({ error: 'Enter a goal or workflow task for the AI Agent.' });
        return;
      }

      const files = rawFiles.map((f: Record<string, unknown>) => ({
        id: String(f.id || '').slice(0, 128),
        name: String(f.name || 'Untitled').slice(0, 240),
        category: String(f.category || 'other').slice(0, 40),
        sizeBytes: Number(f.sizeBytes || 0),
        folderId: String(f.folderId || 'root').slice(0, 128),
        isStarred: Boolean(f.isStarred),
        isEncrypted: Boolean(f.isEncrypted),
        aiCategory: String(f.aiCategory || '').slice(0, 60),
      })).filter((f: { id: string }) => f.id.length > 0);

      const fileMap = new Map<string, string>(files.map((f: { id: string; name: string }) => [f.id, f.name]));
      const folders = rawFolders.map((d: Record<string, unknown>) => String(d.name || '').slice(0, 120)).filter(Boolean);
      const scans = rawScans.map((s: Record<string, unknown>) => ({
        fileId: String(s.fileId || '').slice(0, 128),
        status: String(s.status || '').slice(0, 32),
        riskScore: Number(s.riskScore || 0),
      }));

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the CLOUDVAULT SM AI Agent planner. Break the user goal into 1 to 6 concrete executable steps referencing ONLY real file IDs from the provided catalog (use empty string "" for targetFileId on general discover/report steps). Allowed actionType values: discover, summarize, scan, backup, star, trash, move, report. Mark star, trash, backup, and move steps as sensitive: true. Never invent files, folders, or results. Return structured JSON.',
        input: JSON.stringify({ goal, files, folders, scans }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              planSummary: { type: 'string' },
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    actionType: {
                      type: 'string',
                      enum: ['discover', 'summarize', 'scan', 'backup', 'star', 'trash', 'move', 'report'],
                    },
                    targetFileId: { type: 'string' },
                    targetFolderName: { type: 'string' },
                    sensitive: { type: 'boolean' },
                  },
                  required: ['label', 'actionType', 'targetFileId', 'targetFolderName', 'sensitive'],
                },
              },
            },
            required: ['planSummary', 'steps'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        planSummary?: string;
        steps?: Array<{
          label?: string;
          actionType?: string;
          targetFileId?: string;
          targetFolderName?: string;
          sensitive?: boolean;
        }>;
      };

      const allowedActions = new Set(['discover', 'summarize', 'scan', 'backup', 'star', 'trash', 'move', 'report']);
      const sensitiveActions = new Set(['star', 'trash', 'backup', 'move']);

      const steps = (parsed.steps || []).slice(0, 6).map((s) => {
        const actionType = allowedActions.has(String(s.actionType)) ? String(s.actionType) : 'report';
        const validFileId = typeof s.targetFileId === 'string' && fileMap.has(s.targetFileId) ? s.targetFileId : '';
        return {
          label: String(s.label || 'Review vault items').slice(0, 220),
          actionType,
          targetFileId: validFileId,
          targetFilename: validFileId ? (fileMap.get(validFileId) || '') : '',
          targetFolderName: String(s.targetFolderName || '').slice(0, 120),
          sensitive: Boolean(s.sensitive) || sensitiveActions.has(actionType),
          status: 'pending',
          output: '',
        };
      });

      res.json({
        planSummary: String(parsed.planSummary || 'Prepared a step-by-step cloud action plan for your review.').slice(0, 1200),
        steps: steps.length > 0
          ? steps
          : [{
              label: 'Inspect vault catalog and summarize findings',
              actionType: 'discover',
              targetFileId: '',
              targetFilename: '',
              targetFolderName: '',
              sensitive: false,
              status: 'pending',
              output: '',
            }],
      });
    } catch (error) {
      console.error('AI Agent planning error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // Page 11: Universal Search (Cross-Language & Multi-Index Semantic Ranker)
  // -------------------------------------------------------
  app.post('/api/ai/universal-search', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const queryText = String(req.body?.query || '').trim().slice(0, 500);
      const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 60) : [];

      if (!queryText) {
        res.status(400).json({ error: 'Enter a search query.' });
        return;
      }

      const items = rawItems.map((it: Record<string, unknown>) => ({
        id: String(it.id || '').slice(0, 160),
        sourceType: String(it.sourceType || 'file').slice(0, 32),
        title: String(it.title || '').slice(0, 200),
        snippet: String(it.snippet || '').slice(0, 600),
        tags: Array.isArray(it.tags) ? it.tags.slice(0, 12) : [],
      })).filter((it: { id: string }) => it.id.length > 0);

      if (items.length === 0) {
        res.json({ summary: 'No indexed items available to search yet.', matchedIds: [], highlights: [] });
        return;
      }

      const validIds = new Set<string>(items.map((it: { id: string }) => it.id));
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the CLOUDVAULT SM Universal Search semantic engine. Match user queries across languages, synonyms, concepts, visual descriptions, OCR text, AI intelligence entities, and AI Memory facts. Return ONLY item IDs that genuinely exist in the supplied items list, ranked from most relevant to least relevant, plus concise highlight reasons. Never fabricate results.',
        input: JSON.stringify({ query: queryText, items }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              matchedIds: { type: 'array', items: { type: 'string' } },
              highlights: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    reason: { type: 'string' },
                  },
                  required: ['id', 'reason'],
                },
              },
            },
            required: ['summary', 'matchedIds', 'highlights'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        summary?: string;
        matchedIds?: string[];
        highlights?: Array<{ id?: string; reason?: string }>;
      };

      const matchedIds = (parsed.matchedIds || []).filter((id) => validIds.has(id)).slice(0, 25);
      const highlights = (parsed.highlights || [])
        .filter((h) => typeof h.id === 'string' && validIds.has(h.id))
        .slice(0, 25)
        .map((h) => ({ id: String(h.id), reason: String(h.reason || '').slice(0, 220) }));

      res.json({
        summary: String(parsed.summary || '').slice(0, 600),
        matchedIds,
        highlights,
      });
    } catch (error) {
      console.error('Universal search AI error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // Page 23: Predictive Intelligence (AI Storage & Risk Forecast)
  // -------------------------------------------------------
  app.post('/api/ai/predict', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const storageStats = req.body?.storageStats || {};
      const categoryBreakdown = Array.isArray(req.body?.categoryBreakdown) ? req.body.categoryBreakdown.slice(0, 12) : [];
      const recentActivityCount = Number(req.body?.recentActivityCount || 0);
      const anomalies = Array.isArray(req.body?.anomalies) ? req.body.anomalies.slice(0, 10) : [];

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the CLOUDVAULT SM Predictive Intelligence analyst. Use ONLY the provided real metrics and projections. Clearly distinguish linear forecast ESTIMATES from confirmed observed events. Return a crisp narrative, 3-5 practical recommendations, and capacityRisk (low, moderate, high).',
        input: JSON.stringify({ storageStats, categoryBreakdown, recentActivityCount, anomalies }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              narrative: { type: 'string' },
              recommendations: { type: 'array', items: { type: 'string' } },
              capacityRisk: { type: 'string', enum: ['low', 'moderate', 'high'] },
            },
            required: ['narrative', 'recommendations', 'capacityRisk'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        narrative?: string;
        recommendations?: string[];
        capacityRisk?: 'low' | 'moderate' | 'high';
      };

      res.json({
        narrative: String(parsed.narrative || 'Insufficient historical activity for a confident forecast estimate.').slice(0, 2000),
        recommendations: Array.isArray(parsed.recommendations)
          ? parsed.recommendations.slice(0, 6).map((r) => String(r).slice(0, 260))
          : [],
        capacityRisk: parsed.capacityRisk === 'high' || parsed.capacityRisk === 'moderate' ? parsed.capacityRisk : 'low',
      });
    } catch (error) {
      console.error('Predictive Intelligence error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // -------------------------------------------------------
  // AI Knowledge Graph Insights (Real Topology Analysis)
  // -------------------------------------------------------
  app.post('/api/ai/graph-insights', rateLimit, requireAuth, aiUserRateLimit, async (req, res) => {
    try {
      const analytics = req.body?.analytics || {};
      const hubs = Array.isArray(req.body?.topHubs) ? req.body.topHubs.slice(0, 8) : [];
      const orphans = Array.isArray(req.body?.orphanFiles) ? req.body.orphanFiles.slice(0, 10) : [];
      const sampleEdges = Array.isArray(req.body?.sampleEdges) ? req.body.sampleEdges.slice(0, 20) : [];

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are the CLOUDVAULT SM Knowledge Graph analyst. Interpret ONLY the provided real graph statistics, hub nodes, orphan documents, and relationship edges. Provide concise, actionable knowledge-discovery insights, cluster themes, and linking suggestions. Never fabricate nodes or documents. Return structured JSON.',
        input: JSON.stringify({ analytics, topHubs: hubs, orphanFiles: orphans, sampleEdges }),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              insights: { type: 'array', items: { type: 'string' } },
              recommendedActions: { type: 'array', items: { type: 'string' } },
            },
            required: ['summary', 'insights', 'recommendedActions'],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
        summary?: string;
        insights?: string[];
        recommendedActions?: string[];
      };

      res.json({
        summary: String(parsed.summary || 'Graph topology reviewed.').slice(0, 1500),
        insights: Array.isArray(parsed.insights) ? parsed.insights.slice(0, 6).map((s) => String(s).slice(0, 260)) : [],
        recommendedActions: Array.isArray(parsed.recommendedActions)
          ? parsed.recommendedActions.slice(0, 5).map((s) => String(s).slice(0, 240))
          : [],
      });
    } catch (error) {
      console.error('Graph insights AI error:', error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // JSON 404 catch-all for unknown /api/* endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // -------------------------------------------------------
  // Frontend Serving (Vite Dev Middleware or Built dist/)
  // -------------------------------------------------------
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'skip-disabled-hmr-ws',
          apply: 'serve',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs') || id.endsWith('@vite/client')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in middleware mode */',
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return;',
                )
                .replace(
                  'else throw new SendBeforeConnectError("invoke was called before connect");',
                  'else return;',
                );
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          maxAge: '1h',
          setHeaders(res, filePath) {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        level: 'info',
        message: 'CLOUDVAULT SM server started',
        port: PORT,
        env: isProduction ? 'production' : 'development',
        timestamp: new Date().toISOString(),
      }),
    );
  });

  // Graceful shutdown so deployments drain in-flight requests safely
  const shutdown = (signal: string) => {
    console.log(JSON.stringify({ level: 'info', message: `Received ${signal}, shutting down` }));
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
