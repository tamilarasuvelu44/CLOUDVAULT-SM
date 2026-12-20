import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  aiMessages,
  fileBlobs,
  files,
  fileShares,
  fileVersions,
  folders,
  notifications,
  searchHistory,
  shareAccessLogs,
  users,
} from './src/db/schema.ts';
import { requireAuth, optionalAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  computeSha256,
  generateShareToken,
  generateStorageKey,
  hashPassword,
  hashShareToken,
  isServerEncryptionConfigured,
  maybeDecryptBufferServerSide,
  maybeEncryptBufferServerSide,
  verifyPassword,
} from './src/server/crypto.ts';
import {
  ALLOWED_EXTENSIONS,
  detectCategory,
  extractTextFromBuffer,
  getExtension,
  isPreviewableMime,
  MAX_FILE_SIZE_BYTES,
  safeContentDisposition,
  sanitizeFilename,
} from './src/server/extract.ts';
import {
  analyzeFileWithGemini,
  askFileQuestionWithGemini,
  smartSearchWithGemini,
  vaultAssistantChatWithGemini,
  type SearchableFileDoc,
} from './src/server/gemini.ts';
import {
  createNotification,
  getOrCreateUser,
  getStorageSummary,
  getUserStorageUsedBytes,
  logActivity,
  serializeFile,
} from './src/server/db-helpers.ts';

const app = express();
const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

app.set('trust proxy', 1);
app.disable('x-powered-by');

// Safe security headers (no X-Frame-Options to remain compatible with AI Studio preview iframe)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 10,
  },
});

function parseIntId(raw: string | string[] | undefined): number | null {
  const s = Array.isArray(raw) ? raw[0] : raw;
  if (!s) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

// Helper to resolve authenticated DB user inside protected routes
async function ensureDbUser(req: AuthRequest) {
  const decoded = req.user!;
  return getOrCreateUser({
    uid: decoded.uid,
    email: decoded.email ?? '',
    displayName: typeof decoded.name === 'string' ? decoded.name : undefined,
    photoUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
  });
}

// ---------------------------------------------------------------------------
// 1. Health check
// ---------------------------------------------------------------------------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    service: 'CLOUDVAULT SM',
    timestamp: new Date().toISOString(),
    serverEncryptionEnabled: isServerEncryptionConfigured(),
  });
});

// ---------------------------------------------------------------------------
// 2. Auth & User Profile / Settings
// ---------------------------------------------------------------------------
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    res.json({
      user: {
        ...user,
        storageQuotaBytes: Number(user.storageQuotaBytes),
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
        serverEncryptionEnabled: isServerEncryptionConfigured(),
      },
    });
  } catch (error) {
    console.error('GET /api/auth/me failed:', error);
    res.status(500).json({ error: 'Unable to load your profile right now.' });
  }
});

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  theme: z.enum(['light', 'dark', 'system']).optional(),
  notificationsEnabled: z.boolean().optional(),
  emailAlertsEnabled: z.boolean().optional(),
  aiConsentGranted: z.boolean().optional(),
});

app.patch('/api/settings/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile settings payload.' });
      return;
    }
    const user = await ensureDbUser(req);
    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.displayName !== undefined) updates.displayName = parsed.data.displayName;
    if (parsed.data.theme !== undefined) updates.theme = parsed.data.theme;
    if (parsed.data.notificationsEnabled !== undefined) {
      updates.notificationsEnabled = parsed.data.notificationsEnabled;
    }
    if (parsed.data.emailAlertsEnabled !== undefined) {
      updates.emailAlertsEnabled = parsed.data.emailAlertsEnabled;
    }
    if (parsed.data.aiConsentGranted !== undefined) {
      updates.aiConsentGranted = parsed.data.aiConsentGranted;
    }

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, user.id))
      .returning();

    await logActivity({
      userId: user.id,
      action: 'Updated account settings',
      targetType: 'account',
      targetName: updated.displayName || updated.email,
    });

    res.json({
      user: {
        ...updated,
        storageQuotaBytes: Number(updated.storageQuotaBytes),
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
        serverEncryptionEnabled: isServerEncryptionConfigured(),
      },
    });
  } catch (error) {
    console.error('PATCH /api/settings/profile failed:', error);
    res.status(500).json({ error: 'Unable to update settings.' });
  }
});

app.delete('/api/settings/account', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    await db.delete(users).where(eq(users.id, user.id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('DELETE /api/settings/account failed:', error);
    res.status(500).json({ error: 'Failed to delete account data.' });
  }
});

// ---------------------------------------------------------------------------
// 3. Dashboard & Analytics
// ---------------------------------------------------------------------------
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const summary = await getStorageSummary(user.id, user.email, Number(user.storageQuotaBytes));
    res.json({
      storage: summary.storage,
      counts: summary.counts,
      categories: summary.categories,
      monthlyActivity: summary.monthlyActivity,
      recentFiles: summary.recentFiles,
      recentActivity: summary.recentActivity,
      unreadNotifications: summary.unreadNotifications,
      serverEncryptionEnabled: summary.serverEncryptionEnabled,
    });
  } catch (error) {
    console.error('GET /api/dashboard failed:', error);
    res.status(500).json({ error: 'Unable to load dashboard overview.' });
  }
});

app.get('/api/analytics', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const summary = await getStorageSummary(user.id, user.email, Number(user.storageQuotaBytes));
    const modeMap = new Map<string, { mode: string; label: string; count: number; bytes: number }>();
    const modeLabel = (m: string) => {
      if (m === 'client-aes-256-gcm') return 'Client-side AES-256-GCM';
      if (m === 'server-aes-256-gcm') return 'Server-managed AES-256-GCM';
      return 'SHA-256 Integrity Verified';
    };
    for (const f of summary.activeFiles) {
      const key = f.encryptionMode || 'none';
      const entry = modeMap.get(key) || { mode: key, label: modeLabel(key), count: 0, bytes: 0 };
      entry.count += 1;
      entry.bytes += Number(f.sizeBytes);
      modeMap.set(key, entry);
    }

    res.json({
      storage: summary.storage,
      counts: summary.counts,
      totalDownloads: summary.totalDownloads,
      categories: summary.categories,
      monthlyActivity: summary.monthlyActivity,
      largestFiles: summary.largestFiles,
      encryptionBreakdown: Array.from(modeMap.values()),
      recentActivity: summary.recentActivity,
    });
  } catch (error) {
    console.error('GET /api/analytics failed:', error);
    res.status(500).json({ error: 'Unable to load storage analytics.' });
  }
});

// ---------------------------------------------------------------------------
// 4. Folders CRUD
// ---------------------------------------------------------------------------
const folderSchema = z.object({
  name: z.string().trim().min(1, 'Folder name is required').max(80),
  parentId: z.number().int().positive().nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

app.get('/api/folders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const rows = await db
      .select()
      .from(folders)
      .where(and(eq(folders.ownerId, user.id), eq(folders.isTrashed, false)))
      .orderBy(asc(folders.name));

    const fileCounts = await db
      .select({
        folderId: files.folderId,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(files)
      .where(and(eq(files.ownerId, user.id), eq(files.isTrashed, false)))
      .groupBy(files.folderId);

    const countMap = new Map<number, number>();
    for (const r of fileCounts) {
      if (r.folderId !== null) countMap.set(r.folderId, Number(r.count));
    }

    res.json({
      folders: rows.map((f) => ({
        id: f.id,
        ownerId: f.ownerId,
        parentId: f.parentId,
        name: f.name,
        color: f.color,
        isTrashed: f.isTrashed,
        fileCount: countMap.get(f.id) || 0,
        createdAt: f.createdAt.toISOString(),
        updatedAt: f.updatedAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/folders failed:', error);
    res.status(500).json({ error: 'Unable to load folders.' });
  }
});

app.post('/api/folders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = folderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid folder name.' });
      return;
    }
    const user = await ensureDbUser(req);
    if (parsed.data.parentId) {
      const [parent] = await db
        .select()
        .from(folders)
        .where(and(eq(folders.id, parsed.data.parentId), eq(folders.ownerId, user.id)))
        .limit(1);
      if (!parent) {
        res.status(404).json({ error: 'Parent folder not found.' });
        return;
      }
    }

    const [created] = await db
      .insert(folders)
      .values({
        ownerId: user.id,
        parentId: parsed.data.parentId ?? null,
        name: parsed.data.name,
        color: parsed.data.color ?? '#2B50EC',
      })
      .returning();

    await logActivity({
      userId: user.id,
      action: 'Created folder',
      targetType: 'folder',
      targetId: created.id,
      targetName: created.name,
    });

    res.status(201).json({
      folder: {
        ...created,
        fileCount: 0,
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('POST /api/folders failed:', error);
    res.status(500).json({ error: 'Unable to create folder.' });
  }
});

app.patch('/api/folders/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const folderId = parseIntId(req.params['id']);
    if (!folderId) {
      res.status(400).json({ error: 'Invalid folder ID.' });
      return;
    }
    const parsed = folderSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid folder update.' });
      return;
    }
    const user = await ensureDbUser(req);
    const updates: Partial<typeof folders.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.name !== undefined) updates.name = parsed.data.name;
    if (parsed.data.color !== undefined) updates.color = parsed.data.color;

    const [updated] = await db
      .update(folders)
      .set(updates)
      .where(and(eq(folders.id, folderId), eq(folders.ownerId, user.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Folder not found.' });
      return;
    }

    await logActivity({
      userId: user.id,
      action: 'Renamed folder',
      targetType: 'folder',
      targetId: updated.id,
      targetName: updated.name,
    });

    res.json({
      folder: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('PATCH /api/folders/:id failed:', error);
    res.status(500).json({ error: 'Unable to update folder.' });
  }
});

app.delete('/api/folders/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const folderId = parseIntId(req.params['id']);
    if (!folderId) {
      res.status(400).json({ error: 'Invalid folder ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    // Detach files to root safely before deleting the folder
    await db
      .update(files)
      .set({ folderId: null, updatedAt: new Date() })
      .where(and(eq(files.folderId, folderId), eq(files.ownerId, user.id)));

    // Detach child folders
    await db
      .update(folders)
      .set({ parentId: null, updatedAt: new Date() })
      .where(and(eq(folders.parentId, folderId), eq(folders.ownerId, user.id)));

    const [deleted] = await db
      .delete(folders)
      .where(and(eq(folders.id, folderId), eq(folders.ownerId, user.id)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'Folder not found.' });
      return;
    }

    await logActivity({
      userId: user.id,
      action: 'Deleted folder',
      targetType: 'folder',
      targetName: deleted.name,
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('DELETE /api/folders/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete folder.' });
  }
});

// ---------------------------------------------------------------------------
// 5. Files CRUD, Upload, Download, Preview, Copy
// ---------------------------------------------------------------------------
app.get('/api/files', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const view = typeof req.query['view'] === 'string' ? req.query['view'] : 'all';
    const category = typeof req.query['category'] === 'string' ? req.query['category'] : '';
    const search = typeof req.query['search'] === 'string' ? req.query['search'].trim() : '';
    const folderIdRaw = typeof req.query['folderId'] === 'string' ? req.query['folderId'] : '';
    const sortBy = typeof req.query['sort'] === 'string' ? req.query['sort'] : 'createdAt';
    const order = req.query['order'] === 'asc' ? 'asc' : 'desc';
    const page = Math.max(1, Number(req.query['page']) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query['limit']) || 50));

    const conditions = [eq(files.ownerId, user.id)];

    if (view === 'trash') {
      conditions.push(eq(files.isTrashed, true));
    } else {
      conditions.push(eq(files.isTrashed, false));
      if (view === 'starred') {
        conditions.push(eq(files.isStarred, true));
      }
      if (folderIdRaw === 'root') {
        conditions.push(isNull(files.folderId));
      } else if (folderIdRaw && /^\d+$/.test(folderIdRaw)) {
        conditions.push(eq(files.folderId, Number(folderIdRaw)));
      }
    }

    if (category && category !== 'All') {
      conditions.push(eq(files.category, category));
    }

    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(files.originalName, pattern),
          ilike(files.category, pattern),
          ilike(files.aiCategory, pattern),
          ilike(files.aiKeywords, pattern),
          ilike(files.aiSummary, pattern),
          ilike(files.extractedText, pattern),
        )!,
      );
    }

    const sortColumn =
      sortBy === 'name'
        ? files.originalName
        : sortBy === 'size'
          ? files.sizeBytes
          : sortBy === 'category'
            ? files.category
            : view === 'recent'
              ? files.lastAccessedAt
              : files.createdAt;

    const rows = await db
      .select()
      .from(files)
      .where(and(...conditions))
      .orderBy(order === 'asc' ? asc(sortColumn) : desc(sortColumn))
      .limit(limit)
      .offset((page - 1) * limit);

    const [countRow] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(files)
      .where(and(...conditions));

    const userFolders = await db
      .select({ id: folders.id, name: folders.name })
      .from(folders)
      .where(eq(folders.ownerId, user.id));
    const folderMap = new Map(userFolders.map((f) => [f.id, f.name]));

    res.json({
      files: rows.map((r) => serializeFile(r, r.folderId ? folderMap.get(r.folderId) : null)),
      total: Number(countRow?.count ?? 0),
      page,
      limit,
    });
  } catch (error) {
    console.error('GET /api/files failed:', error);
    res.status(500).json({ error: 'Unable to load files.' });
  }
});

app.post(
  '/api/files/upload',
  requireAuth,
  (req: Request, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'File exceeds the 10 MB maximum upload limit.' });
          return;
        }
        res.status(400).json({ error: 'File upload failed validation.' });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res: Response) => {
    try {
      const uploaded = req.file;
      if (!uploaded) {
        res.status(400).json({ error: 'No file provided for upload.' });
        return;
      }
      const user = await ensureDbUser(req);

      const originalFilenameRaw =
        typeof req.body?.originalName === 'string' && req.body.originalName.trim()
          ? req.body.originalName
          : uploaded.originalname;
      const safeName = sanitizeFilename(originalFilenameRaw);
      const ext = getExtension(safeName);

      if (!ALLOWED_EXTENSIONS.has(ext)) {
        res.status(400).json({
          error: `File type ".${ext || 'unknown'}" is not supported. Allowed types: ${Array.from(ALLOWED_EXTENSIONS).join(', ').toUpperCase()}.`,
        });
        return;
      }

      const clientEncrypted = req.body?.clientEncrypted === 'true';
      const clientIv = typeof req.body?.encryptionIv === 'string' ? req.body.encryptionIv : null;
      const clientSalt = typeof req.body?.encryptionSalt === 'string' ? req.body.encryptionSalt : null;
      const originalMimeType =
        typeof req.body?.originalMimeType === 'string' && req.body.originalMimeType.trim()
          ? req.body.originalMimeType.trim()
          : uploaded.mimetype || 'application/octet-stream';
      const originalSize =
        clientEncrypted && req.body?.originalSizeBytes
          ? Number(req.body.originalSizeBytes)
          : uploaded.buffer.byteLength;

      const folderId =
        req.body?.folderId && /^\d+$/.test(String(req.body.folderId))
          ? Number(req.body.folderId)
          : null;

      if (folderId !== null) {
        const [folder] = await db
          .select()
          .from(folders)
          .where(and(eq(folders.id, folderId), eq(folders.ownerId, user.id)))
          .limit(1);
        if (!folder) {
          res.status(404).json({ error: 'Target folder not found.' });
          return;
        }
      }

      const usedBytes = await getUserStorageUsedBytes(user.id);
      const quotaBytes = Number(user.storageQuotaBytes);
      if (usedBytes + uploaded.buffer.byteLength > quotaBytes) {
        res.status(413).json({
          error: 'Upload exceeds your account storage quota. Delete unused files in Trash or free up space.',
        });
        return;
      }

      const category = detectCategory(ext, originalMimeType);
      const sha256Checksum = computeSha256(uploaded.buffer);
      const storageKey = generateStorageKey();

      // Extract searchable text only when content is not client-side encrypted
      const extractedText = clientEncrypted
        ? ''
        : await extractTextFromBuffer(uploaded.buffer, ext, originalMimeType);

      let storedBuffer: Buffer = uploaded.buffer;
      let encryptionMode: string = clientEncrypted ? 'client-aes-256-gcm' : 'none';
      let encryptionIv: string | null = clientEncrypted ? clientIv : null;
      let encryptionAuthTag: string | null = null;
      let encryptionSalt: string | null = clientEncrypted ? clientSalt : null;
      let encryptionKeyWrap: string | null = null;

      if (!clientEncrypted) {
        const enc = maybeEncryptBufferServerSide(uploaded.buffer);
        storedBuffer = enc.buffer;
        encryptionMode = enc.encryptionMode;
        encryptionIv = enc.encryptionIv;
        encryptionAuthTag = enc.encryptionAuthTag;
        encryptionKeyWrap = enc.encryptionKeyWrap;
      }

      await db.insert(fileBlobs).values({
        storageKey,
        ownerId: user.id,
        dataBase64: storedBuffer.toString('base64'),
        byteLength: storedBuffer.byteLength,
      });

      const [createdFile] = await db
        .insert(files)
        .values({
          ownerId: user.id,
          folderId,
          originalName: safeName,
          storageKey,
          mimeType: originalMimeType,
          extension: ext,
          sizeBytes: originalSize || uploaded.buffer.byteLength,
          category,
          sha256Checksum,
          encryptionMode,
          encryptionIv,
          encryptionAuthTag,
          encryptionSalt,
          encryptionKeyWrap,
          currentVersion: 1,
          extractedText: extractedText || null,
        })
        .returning();

      await db.insert(fileVersions).values({
        fileId: createdFile.id,
        ownerId: user.id,
        versionNumber: 1,
        storageKey,
        originalName: safeName,
        mimeType: originalMimeType,
        sizeBytes: createdFile.sizeBytes,
        sha256Checksum,
        encryptionMode,
        encryptionIv,
        encryptionAuthTag,
        encryptionSalt,
        encryptionKeyWrap,
        note: clientEncrypted ? 'Initial upload (client-side encrypted)' : 'Initial upload',
      });

      await logActivity({
        userId: user.id,
        action: 'Uploaded file',
        targetType: 'file',
        targetId: createdFile.id,
        targetName: safeName,
        details: clientEncrypted
          ? 'Encrypted in browser with AES-256-GCM before upload'
          : encryptionMode === 'server-aes-256-gcm'
            ? 'Encrypted at rest with AES-256-GCM'
            : 'Verified with SHA-256 checksum',
      });

      await createNotification({
        userId: user.id,
        type: 'upload',
        title: 'File uploaded',
        message: `${safeName} was added to your vault.`,
        relatedFileId: createdFile.id,
      });

      const newPercent = ((usedBytes + uploaded.buffer.byteLength) / Math.max(1, quotaBytes)) * 100;
      if (newPercent >= 80) {
        await createNotification({
          userId: user.id,
          type: 'storage',
          title: 'Storage quota approaching limit',
          message: `Your vault is now ${newPercent.toFixed(1)}% full. Consider clearing old versions or trash.`,
        });
      }

      res.status(201).json({ file: serializeFile(createdFile) });
    } catch (error) {
      console.error('POST /api/files/upload failed:', error);
      res.status(500).json({ error: 'Unable to store the uploaded file.' });
    }
  },
);

app.get('/api/files/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    if (!fileId) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    const [fileRow] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .limit(1);

    if (!fileRow) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    let folderName: string | null = null;
    if (fileRow.folderId) {
      const [f] = await db
        .select({ name: folders.name })
        .from(folders)
        .where(eq(folders.id, fileRow.folderId))
        .limit(1);
      folderName = f?.name ?? null;
    }

    const versions = await db
      .select()
      .from(fileVersions)
      .where(and(eq(fileVersions.fileId, fileId), eq(fileVersions.ownerId, user.id)))
      .orderBy(desc(fileVersions.versionNumber));

    const shares = await db
      .select()
      .from(fileShares)
      .where(and(eq(fileShares.fileId, fileId), eq(fileShares.ownerId, user.id)))
      .orderBy(desc(fileShares.createdAt));

    res.json({
      file: serializeFile(fileRow, folderName),
      versions: versions.map((v) => ({
        id: v.id,
        fileId: v.fileId,
        versionNumber: v.versionNumber,
        originalName: v.originalName,
        mimeType: v.mimeType,
        sizeBytes: Number(v.sizeBytes),
        sha256Checksum: v.sha256Checksum,
        encryptionMode: v.encryptionMode,
        note: v.note,
        createdAt: v.createdAt.toISOString(),
      })),
      shares: shares.map((s) => ({
        id: s.id,
        fileId: s.fileId,
        fileName: fileRow.originalName,
        fileMimeType: fileRow.mimeType,
        fileExtension: fileRow.extension,
        fileSizeBytes: Number(fileRow.sizeBytes),
        fileCategory: fileRow.category,
        sharedWithEmail: s.sharedWithEmail,
        shareLabel: s.shareLabel,
        permission: s.permission,
        hasPassword: Boolean(s.passwordHash),
        expiresAt: s.expiresAt ? s.expiresAt.toISOString() : null,
        isRevoked: s.isRevoked,
        accessCount: s.accessCount,
        lastAccessedAt: s.lastAccessedAt ? s.lastAccessedAt.toISOString() : null,
        createdAt: s.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/files/:id failed:', error);
    res.status(500).json({ error: 'Unable to load file details.' });
  }
});

const patchFileSchema = z.object({
  originalName: z.string().trim().min(1).max(180).optional(),
  folderId: z.number().int().positive().nullable().optional(),
  isStarred: z.boolean().optional(),
  isTrashed: z.boolean().optional(),
});

app.patch('/api/files/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    if (!fileId) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const parsed = patchFileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid file update request.' });
      return;
    }
    const user = await ensureDbUser(req);
    const [existing] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const updates: Partial<typeof files.$inferInsert> = { updatedAt: new Date() };
    let activityAction = 'Updated file';

    if (parsed.data.originalName !== undefined) {
      updates.originalName = sanitizeFilename(parsed.data.originalName);
      activityAction = 'Renamed file';
    }
    if (parsed.data.folderId !== undefined) {
      if (parsed.data.folderId !== null) {
        const [f] = await db
          .select({ id: folders.id })
          .from(folders)
          .where(and(eq(folders.id, parsed.data.folderId), eq(folders.ownerId, user.id)))
          .limit(1);
        if (!f) {
          res.status(404).json({ error: 'Destination folder not found.' });
          return;
        }
      }
      updates.folderId = parsed.data.folderId;
      activityAction = 'Moved file';
    }
    if (parsed.data.isStarred !== undefined) {
      updates.isStarred = parsed.data.isStarred;
      activityAction = parsed.data.isStarred ? 'Starred file' : 'Unstarred file';
    }
    if (parsed.data.isTrashed !== undefined) {
      updates.isTrashed = parsed.data.isTrashed;
      updates.trashedAt = parsed.data.isTrashed ? new Date() : null;
      activityAction = parsed.data.isTrashed ? 'Moved file to Trash' : 'Restored file';
    }

    const [updated] = await db
      .update(files)
      .set(updates)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .returning();

    await logActivity({
      userId: user.id,
      action: activityAction,
      targetType: 'file',
      targetId: updated.id,
      targetName: updated.originalName,
    });

    if (parsed.data.isTrashed === true) {
      await createNotification({
        userId: user.id,
        type: 'delete',
        title: 'File moved to Trash',
        message: `${updated.originalName} can be restored anytime from Trash.`,
        relatedFileId: updated.id,
      });
    }

    res.json({ file: serializeFile(updated) });
  } catch (error) {
    console.error('PATCH /api/files/:id failed:', error);
    res.status(500).json({ error: 'Unable to update file.' });
  }
});

app.post('/api/files/:id/copy', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    if (!fileId) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    const [orig] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .limit(1);

    if (!orig) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const [blob] = await db
      .select()
      .from(fileBlobs)
      .where(and(eq(fileBlobs.storageKey, orig.storageKey), eq(fileBlobs.ownerId, user.id)))
      .limit(1);

    if (!blob) {
      res.status(404).json({ error: 'Stored file payload missing.' });
      return;
    }

    const newStorageKey = generateStorageKey();
    const ext = orig.extension ? `.${orig.extension}` : '';
    const baseName = ext ? orig.originalName.slice(0, -ext.length) : orig.originalName;
    const copyName = sanitizeFilename(`${baseName} (Copy)${ext}`);

    await db.insert(fileBlobs).values({
      storageKey: newStorageKey,
      ownerId: user.id,
      dataBase64: blob.dataBase64,
      byteLength: blob.byteLength,
    });

    const [copied] = await db
      .insert(files)
      .values({
        ownerId: user.id,
        folderId: orig.folderId,
        originalName: copyName,
        storageKey: newStorageKey,
        mimeType: orig.mimeType,
        extension: orig.extension,
        sizeBytes: orig.sizeBytes,
        category: orig.category,
        sha256Checksum: orig.sha256Checksum,
        encryptionMode: orig.encryptionMode,
        encryptionIv: orig.encryptionIv,
        encryptionAuthTag: orig.encryptionAuthTag,
        encryptionSalt: orig.encryptionSalt,
        encryptionKeyWrap: orig.encryptionKeyWrap,
        currentVersion: 1,
        extractedText: orig.extractedText,
        aiSummary: orig.aiSummary,
        aiCategory: orig.aiCategory,
        aiKeywords: orig.aiKeywords,
        aiKeyFacts: orig.aiKeyFacts,
        aiProcessedAt: orig.aiProcessedAt,
      })
      .returning();

    await db.insert(fileVersions).values({
      fileId: copied.id,
      ownerId: user.id,
      versionNumber: 1,
      storageKey: newStorageKey,
      originalName: copyName,
      mimeType: orig.mimeType,
      sizeBytes: orig.sizeBytes,
      sha256Checksum: orig.sha256Checksum,
      encryptionMode: orig.encryptionMode,
      encryptionIv: orig.encryptionIv,
      encryptionAuthTag: orig.encryptionAuthTag,
      encryptionSalt: orig.encryptionSalt,
      encryptionKeyWrap: orig.encryptionKeyWrap,
      note: `Copied from ${orig.originalName}`,
    });

    await logActivity({
      userId: user.id,
      action: 'Copied file',
      targetType: 'file',
      targetId: copied.id,
      targetName: copyName,
    });

    res.status(201).json({ file: serializeFile(copied) });
  } catch (error) {
    console.error('POST /api/files/:id/copy failed:', error);
    res.status(500).json({ error: 'Unable to copy file.' });
  }
});

app.delete('/api/files/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    if (!fileId) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    const [existing] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const versions = await db
      .select({ storageKey: fileVersions.storageKey })
      .from(fileVersions)
      .where(and(eq(fileVersions.fileId, fileId), eq(fileVersions.ownerId, user.id)));

    const keysToDelete = Array.from(
      new Set([existing.storageKey, ...versions.map((v) => v.storageKey)]),
    );

    await db.delete(files).where(and(eq(files.id, fileId), eq(files.ownerId, user.id)));
    if (keysToDelete.length > 0) {
      await db
        .delete(fileBlobs)
        .where(and(eq(fileBlobs.ownerId, user.id), inArray(fileBlobs.storageKey, keysToDelete)));
    }

    await logActivity({
      userId: user.id,
      action: 'Permanently deleted file',
      targetType: 'file',
      targetName: existing.originalName,
    });

    res.json({ deleted: true });
  } catch (error) {
    console.error('DELETE /api/files/:id failed:', error);
    res.status(500).json({ error: 'Unable to delete file permanently.' });
  }
});

async function sendFilePayload(
  res: Response,
  fileRow: typeof files.$inferSelect,
  blobRow: typeof fileBlobs.$inferSelect,
  asAttachment: boolean,
) {
  const storedBuffer = Buffer.from(blobRow.dataBase64, 'base64');
  const outBuffer =
    fileRow.encryptionMode === 'server-aes-256-gcm'
      ? maybeDecryptBufferServerSide({
          stored: storedBuffer,
          encryptionMode: fileRow.encryptionMode,
          encryptionIv: fileRow.encryptionIv,
          encryptionAuthTag: fileRow.encryptionAuthTag,
          encryptionKeyWrap: fileRow.encryptionKeyWrap,
        })
      : storedBuffer;

  const verifyChecksum = computeSha256(outBuffer);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Vault-Checksum', verifyChecksum);
  res.setHeader('X-Vault-Encryption', fileRow.encryptionMode);
  if (fileRow.encryptionIv) res.setHeader('X-Vault-Iv', fileRow.encryptionIv);
  if (fileRow.encryptionSalt) res.setHeader('X-Vault-Salt', fileRow.encryptionSalt);

  const previewable = isPreviewableMime(fileRow.mimeType, fileRow.extension);
  const mode = asAttachment || !previewable || fileRow.encryptionMode === 'client-aes-256-gcm'
    ? 'attachment'
    : 'inline';

  res.setHeader(
    'Content-Type',
    fileRow.encryptionMode === 'client-aes-256-gcm'
      ? 'application/octet-stream'
      : fileRow.mimeType || 'application/octet-stream',
  );
  res.setHeader('Content-Disposition', safeContentDisposition(mode, fileRow.originalName));
  res.send(outBuffer);
}

app.get('/api/files/:id/content', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    if (!fileId) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    const [fileRow] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .limit(1);

    if (!fileRow) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const [blobRow] = await db
      .select()
      .from(fileBlobs)
      .where(and(eq(fileBlobs.storageKey, fileRow.storageKey), eq(fileBlobs.ownerId, user.id)))
      .limit(1);

    if (!blobRow) {
      res.status(404).json({ error: 'File data unavailable.' });
      return;
    }

    const asAttachment = req.query['download'] === '1';
    await db
      .update(files)
      .set({
        lastAccessedAt: new Date(),
        downloadCount: asAttachment ? sql`${files.downloadCount} + 1` : files.downloadCount,
      })
      .where(eq(files.id, fileRow.id));

    await sendFilePayload(res, fileRow, blobRow, asAttachment);
  } catch (error) {
    console.error('GET /api/files/:id/content failed:', error);
    res.status(500).json({ error: 'Unable to retrieve file content.' });
  }
});

// ---------------------------------------------------------------------------
// 6. File Version Control
// ---------------------------------------------------------------------------
app.get('/api/files/:id/versions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    if (!fileId) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    const rows = await db
      .select()
      .from(fileVersions)
      .where(and(eq(fileVersions.fileId, fileId), eq(fileVersions.ownerId, user.id)))
      .orderBy(desc(fileVersions.versionNumber));

    res.json({
      versions: rows.map((v) => ({
        id: v.id,
        fileId: v.fileId,
        versionNumber: v.versionNumber,
        originalName: v.originalName,
        mimeType: v.mimeType,
        sizeBytes: Number(v.sizeBytes),
        sha256Checksum: v.sha256Checksum,
        encryptionMode: v.encryptionMode,
        note: v.note,
        createdAt: v.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/files/:id/versions failed:', error);
    res.status(500).json({ error: 'Unable to load version history.' });
  }
});

app.post(
  '/api/files/:id/versions',
  requireAuth,
  upload.single('file'),
  async (req: AuthRequest, res: Response) => {
    try {
      const fileId = parseIntId(req.params['id']);
      if (!fileId || !req.file) {
        res.status(400).json({ error: 'File ID and replacement file are required.' });
        return;
      }
      const user = await ensureDbUser(req);
      const [fileRow] = await db
        .select()
        .from(files)
        .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
        .limit(1);
      if (!fileRow) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : '';
      const nextVersion = fileRow.currentVersion + 1;
      const safeName = sanitizeFilename(req.file.originalname || fileRow.originalName);
      const ext = getExtension(safeName) || fileRow.extension;
      const sha256Checksum = computeSha256(req.file.buffer);
      const storageKey = generateStorageKey();
      const extractedText = await extractTextFromBuffer(
        req.file.buffer,
        ext,
        req.file.mimetype || fileRow.mimeType,
      );
      const enc = maybeEncryptBufferServerSide(req.file.buffer);

      await db.insert(fileBlobs).values({
        storageKey,
        ownerId: user.id,
        dataBase64: enc.buffer.toString('base64'),
        byteLength: enc.buffer.byteLength,
      });

      const [newVersion] = await db
        .insert(fileVersions)
        .values({
          fileId: fileRow.id,
          ownerId: user.id,
          versionNumber: nextVersion,
          storageKey,
          originalName: safeName,
          mimeType: req.file.mimetype || fileRow.mimeType,
          sizeBytes: req.file.buffer.byteLength,
          sha256Checksum,
          encryptionMode: enc.encryptionMode,
          encryptionIv: enc.encryptionIv,
          encryptionAuthTag: enc.encryptionAuthTag,
          encryptionKeyWrap: enc.encryptionKeyWrap,
          note: note || `Uploaded version ${nextVersion}`,
        })
        .returning();

      const [updatedFile] = await db
        .update(files)
        .set({
          storageKey,
          sizeBytes: req.file.buffer.byteLength,
          sha256Checksum,
          encryptionMode: enc.encryptionMode,
          encryptionIv: enc.encryptionIv,
          encryptionAuthTag: enc.encryptionAuthTag,
          encryptionKeyWrap: enc.encryptionKeyWrap,
          currentVersion: nextVersion,
          extractedText: extractedText || fileRow.extractedText,
          updatedAt: new Date(),
        })
        .where(eq(files.id, fileRow.id))
        .returning();

      await logActivity({
        userId: user.id,
        action: `Uploaded version v${nextVersion}`,
        targetType: 'file',
        targetId: fileRow.id,
        targetName: fileRow.originalName,
        details: note,
      });

      res.status(201).json({
        file: serializeFile(updatedFile),
        version: {
          ...newVersion,
          sizeBytes: Number(newVersion.sizeBytes),
          createdAt: newVersion.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('POST /api/files/:id/versions failed:', error);
      res.status(500).json({ error: 'Unable to upload new file version.' });
    }
  },
);

app.post(
  '/api/files/:id/versions/:versionId/restore',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const fileId = parseIntId(req.params['id']);
      const versionId = parseIntId(req.params['versionId']);
      if (!fileId || !versionId) {
        res.status(400).json({ error: 'Invalid ID.' });
        return;
      }
      const user = await ensureDbUser(req);
      const [fileRow] = await db
        .select()
        .from(files)
        .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
        .limit(1);
      const [ver] = await db
        .select()
        .from(fileVersions)
        .where(
          and(
            eq(fileVersions.id, versionId),
            eq(fileVersions.fileId, fileId),
            eq(fileVersions.ownerId, user.id),
          ),
        )
        .limit(1);

      if (!fileRow || !ver) {
        res.status(404).json({ error: 'File or version not found.' });
        return;
      }

      const [updated] = await db
        .update(files)
        .set({
          storageKey: ver.storageKey,
          sizeBytes: ver.sizeBytes,
          mimeType: ver.mimeType,
          sha256Checksum: ver.sha256Checksum,
          encryptionMode: ver.encryptionMode,
          encryptionIv: ver.encryptionIv,
          encryptionAuthTag: ver.encryptionAuthTag,
          encryptionSalt: ver.encryptionSalt,
          encryptionKeyWrap: ver.encryptionKeyWrap,
          currentVersion: ver.versionNumber,
          updatedAt: new Date(),
        })
        .where(eq(files.id, fileId))
        .returning();

      await logActivity({
        userId: user.id,
        action: `Restored version v${ver.versionNumber}`,
        targetType: 'file',
        targetId: fileId,
        targetName: fileRow.originalName,
      });

      res.json({ file: serializeFile(updated) });
    } catch (error) {
      console.error('Restore version failed:', error);
      res.status(500).json({ error: 'Unable to restore version.' });
    }
  },
);

app.get(
  '/api/files/:id/versions/:versionId/download',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const fileId = parseIntId(req.params['id']);
      const versionId = parseIntId(req.params['versionId']);
      if (!fileId || !versionId) {
        res.status(400).json({ error: 'Invalid ID.' });
        return;
      }
      const user = await ensureDbUser(req);
      const [ver] = await db
        .select()
        .from(fileVersions)
        .where(
          and(
            eq(fileVersions.id, versionId),
            eq(fileVersions.fileId, fileId),
            eq(fileVersions.ownerId, user.id),
          ),
        )
        .limit(1);
      if (!ver) {
        res.status(404).json({ error: 'Version not found.' });
        return;
      }
      const [blob] = await db
        .select()
        .from(fileBlobs)
        .where(and(eq(fileBlobs.storageKey, ver.storageKey), eq(fileBlobs.ownerId, user.id)))
        .limit(1);
      if (!blob) {
        res.status(404).json({ error: 'Version data unavailable.' });
        return;
      }

      const stored = Buffer.from(blob.dataBase64, 'base64');
      const out =
        ver.encryptionMode === 'server-aes-256-gcm'
          ? maybeDecryptBufferServerSide({
              stored,
              encryptionMode: ver.encryptionMode,
              encryptionIv: ver.encryptionIv,
              encryptionAuthTag: ver.encryptionAuthTag,
              encryptionKeyWrap: ver.encryptionKeyWrap,
            })
          : stored;

      res.setHeader('Content-Type', ver.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        safeContentDisposition('attachment', `v${ver.versionNumber}_${ver.originalName}`),
      );
      res.send(out);
    } catch (error) {
      console.error('Download version failed:', error);
      res.status(500).json({ error: 'Unable to download version.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 7. Secure File Sharing
// ---------------------------------------------------------------------------
const createShareSchema = z.object({
  sharedWithEmail: z.string().trim().email().optional().or(z.literal('')),
  shareLabel: z.string().trim().max(80).optional(),
  permission: z.enum(['view', 'download']).default('view'),
  password: z.string().min(4).max(100).optional().or(z.literal('')),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

app.post('/api/files/:id/shares', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    if (!fileId) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const parsed = createShareSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please check sharing options (password must be 4+ characters).' });
      return;
    }
    const user = await ensureDbUser(req);
    const [fileRow] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .limit(1);
    if (!fileRow) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const { token, tokenHash } = generateShareToken();
    const recipientEmail = parsed.data.sharedWithEmail?.toLowerCase() || null;
    let recipientUserId: number | null = null;
    if (recipientEmail) {
      const [rec] = await db
        .select({ id: users.id })
        .from(users)
        .where(sql`LOWER(${users.email}) = ${recipientEmail}`)
        .limit(1);
      recipientUserId = rec?.id ?? null;
    }

    let passwordHash: string | null = null;
    let passwordSalt: string | null = null;
    if (parsed.data.password) {
      const hashed = hashPassword(parsed.data.password);
      passwordHash = hashed.hash;
      passwordSalt = hashed.salt;
    }

    const expiresAt = parsed.data.expiresInDays
      ? new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const [created] = await db
      .insert(fileShares)
      .values({
        fileId: fileRow.id,
        ownerId: user.id,
        sharedWithUserId: recipientUserId,
        sharedWithEmail: recipientEmail,
        shareLabel: parsed.data.shareLabel || (recipientEmail ? `Shared with ${recipientEmail}` : 'Share link'),
        tokenHash,
        permission: parsed.data.permission,
        passwordHash,
        passwordSalt,
        expiresAt,
      })
      .returning();

    if (recipientUserId) {
      await createNotification({
        userId: recipientUserId,
        type: 'share',
        title: 'File shared with you',
        message: `${user.displayName || user.email} shared "${fileRow.originalName}" with you.`,
      });
    }

    await createNotification({
      userId: user.id,
      type: 'share',
      title: 'Share link created',
      message: `Created a secure ${parsed.data.permission} link for "${fileRow.originalName}".`,
      relatedFileId: fileRow.id,
    });

    await logActivity({
      userId: user.id,
      action: 'Created secure share',
      targetType: 'share',
      targetId: created.id,
      targetName: fileRow.originalName,
      details: recipientEmail ? `Shared with ${recipientEmail}` : 'Created shareable link',
    });

    res.status(201).json({
      share: {
        id: created.id,
        fileId: created.fileId,
        fileName: fileRow.originalName,
        fileMimeType: fileRow.mimeType,
        fileExtension: fileRow.extension,
        fileSizeBytes: Number(fileRow.sizeBytes),
        fileCategory: fileRow.category,
        sharedWithEmail: created.sharedWithEmail,
        shareLabel: created.shareLabel,
        permission: created.permission,
        hasPassword: Boolean(created.passwordHash),
        expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
        isRevoked: created.isRevoked,
        accessCount: created.accessCount,
        lastAccessedAt: null,
        createdAt: created.createdAt.toISOString(),
      },
      // Raw token returned ONLY ONCE at creation; only SHA-256 hash is stored in DB
      token,
    });
  } catch (error) {
    console.error('POST /api/files/:id/shares failed:', error);
    res.status(500).json({ error: 'Unable to create share link.' });
  }
});

app.get('/api/shares/by-me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const rows = await db
      .select({
        share: fileShares,
        file: files,
      })
      .from(fileShares)
      .innerJoin(files, eq(fileShares.fileId, files.id))
      .where(eq(fileShares.ownerId, user.id))
      .orderBy(desc(fileShares.createdAt));

    res.json({
      shares: rows.map(({ share, file }) => ({
        id: share.id,
        fileId: file.id,
        fileName: file.originalName,
        fileMimeType: file.mimeType,
        fileExtension: file.extension,
        fileSizeBytes: Number(file.sizeBytes),
        fileCategory: file.category,
        sharedWithEmail: share.sharedWithEmail,
        shareLabel: share.shareLabel,
        permission: share.permission,
        hasPassword: Boolean(share.passwordHash),
        expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
        isRevoked: share.isRevoked,
        accessCount: share.accessCount,
        lastAccessedAt: share.lastAccessedAt ? share.lastAccessedAt.toISOString() : null,
        createdAt: share.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/shares/by-me failed:', error);
    res.status(500).json({ error: 'Unable to load shared links.' });
  }
});

app.get('/api/shares/with-me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const emailLower = user.email.toLowerCase();
    const rows = await db
      .select({
        share: fileShares,
        file: files,
        owner: users,
      })
      .from(fileShares)
      .innerJoin(files, eq(fileShares.fileId, files.id))
      .innerJoin(users, eq(fileShares.ownerId, users.id))
      .where(
        and(
          eq(fileShares.isRevoked, false),
          or(
            eq(fileShares.sharedWithUserId, user.id),
            sql`LOWER(${fileShares.sharedWithEmail}) = ${emailLower}`,
          ),
          or(isNull(fileShares.expiresAt), sql`${fileShares.expiresAt} > NOW()`),
        ),
      )
      .orderBy(desc(fileShares.createdAt));

    res.json({
      shares: rows.map(({ share, file, owner }) => ({
        id: share.id,
        fileId: file.id,
        fileName: file.originalName,
        fileMimeType: file.mimeType,
        fileExtension: file.extension,
        fileSizeBytes: Number(file.sizeBytes),
        fileCategory: file.category,
        ownerEmail: owner.email,
        ownerName: owner.displayName || owner.email,
        sharedWithEmail: share.sharedWithEmail,
        shareLabel: share.shareLabel,
        permission: share.permission,
        hasPassword: Boolean(share.passwordHash),
        expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
        isRevoked: share.isRevoked,
        accessCount: share.accessCount,
        lastAccessedAt: share.lastAccessedAt ? share.lastAccessedAt.toISOString() : null,
        createdAt: share.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/shares/with-me failed:', error);
    res.status(500).json({ error: 'Unable to load files shared with you.' });
  }
});

// Download/preview for registered recipients in "Shared With Me"
app.get('/api/shares/:shareId/recipient-content', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const shareId = parseIntId(req.params['shareId']);
    if (!shareId) {
      res.status(400).json({ error: 'Invalid share ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    const emailLower = user.email.toLowerCase();
    const [row] = await db
      .select({ share: fileShares, file: files })
      .from(fileShares)
      .innerJoin(files, eq(fileShares.fileId, files.id))
      .where(
        and(
          eq(fileShares.id, shareId),
          eq(fileShares.isRevoked, false),
          or(
            eq(fileShares.sharedWithUserId, user.id),
            sql`LOWER(${fileShares.sharedWithEmail}) = ${emailLower}`,
          ),
        ),
      )
      .limit(1);

    if (!row) {
      res.status(404).json({ error: 'Shared file not found or access revoked.' });
      return;
    }
    if (row.share.expiresAt && row.share.expiresAt.getTime() < Date.now()) {
      res.status(410).json({ error: 'This share link has expired.' });
      return;
    }
    const wantDownload = req.query['download'] === '1';
    if (wantDownload && row.share.permission !== 'download') {
      res.status(403).json({ error: 'Download permission is not granted for this share.' });
      return;
    }

    const [blob] = await db
      .select()
      .from(fileBlobs)
      .where(eq(fileBlobs.storageKey, row.file.storageKey))
      .limit(1);
    if (!blob) {
      res.status(404).json({ error: 'Shared file data unavailable.' });
      return;
    }

    await db
      .update(fileShares)
      .set({ accessCount: sql`${fileShares.accessCount} + 1`, lastAccessedAt: new Date() })
      .where(eq(fileShares.id, row.share.id));

    await db.insert(shareAccessLogs).values({
      shareId: row.share.id,
      fileId: row.file.id,
      viewerEmail: user.email,
      action: wantDownload ? 'download' : 'view',
    });

    await sendFilePayload(res, row.file, blob, wantDownload);
  } catch (error) {
    console.error('Recipient share access failed:', error);
    res.status(500).json({ error: 'Unable to open shared file.' });
  }
});

app.delete('/api/shares/:shareId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const shareId = parseIntId(req.params['shareId']);
    if (!shareId) {
      res.status(400).json({ error: 'Invalid share ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    const [updated] = await db
      .update(fileShares)
      .set({ isRevoked: true })
      .where(and(eq(fileShares.id, shareId), eq(fileShares.ownerId, user.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Share not found.' });
      return;
    }

    await logActivity({
      userId: user.id,
      action: 'Revoked share link',
      targetType: 'share',
      targetId: updated.id,
      targetName: updated.shareLabel || 'Shared file',
    });

    res.json({ revoked: true });
  } catch (error) {
    console.error('DELETE /api/shares/:shareId failed:', error);
    res.status(500).json({ error: 'Unable to revoke share.' });
  }
});

app.get('/api/shares/:shareId/logs', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const shareId = parseIntId(req.params['shareId']);
    if (!shareId) {
      res.status(400).json({ error: 'Invalid share ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    const [share] = await db
      .select()
      .from(fileShares)
      .where(and(eq(fileShares.id, shareId), eq(fileShares.ownerId, user.id)))
      .limit(1);
    if (!share) {
      res.status(404).json({ error: 'Share not found.' });
      return;
    }

    const logs = await db
      .select()
      .from(shareAccessLogs)
      .where(eq(shareAccessLogs.shareId, shareId))
      .orderBy(desc(shareAccessLogs.accessedAt))
      .limit(50);

    res.json({
      logs: logs.map((l) => ({
        ...l,
        accessedAt: l.accessedAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/shares/:shareId/logs failed:', error);
    res.status(500).json({ error: 'Unable to load access logs.' });
  }
});

// Public token-validated share endpoints
app.get('/api/public/share/:token', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rawToken = String(req.params['token'] || '');
    if (!rawToken || rawToken.length < 16) {
      res.status(404).json({ error: 'Invalid share link.' });
      return;
    }
    const tokenHash = hashShareToken(rawToken);
    const [row] = await db
      .select({ share: fileShares, file: files, owner: users })
      .from(fileShares)
      .innerJoin(files, eq(fileShares.fileId, files.id))
      .innerJoin(users, eq(fileShares.ownerId, users.id))
      .where(eq(fileShares.tokenHash, tokenHash))
      .limit(1);

    if (!row || row.share.isRevoked) {
      res.status(404).json({ error: 'This share link is invalid or has been revoked.' });
      return;
    }
    if (row.share.expiresAt && row.share.expiresAt.getTime() < Date.now()) {
      res.status(410).json({ error: 'This share link has expired.' });
      return;
    }

    res.json({
      share: {
        fileName: row.file.originalName,
        mimeType: row.file.mimeType,
        extension: row.file.extension,
        sizeBytes: Number(row.file.sizeBytes),
        category: row.file.category,
        permission: row.share.permission,
        requiresPassword: Boolean(row.share.passwordHash),
        expiresAt: row.share.expiresAt ? row.share.expiresAt.toISOString() : null,
        encryptionMode: row.file.encryptionMode,
        encryptionIv: row.file.encryptionIv,
        encryptionSalt: row.file.encryptionSalt,
        sha256Checksum: row.file.sha256Checksum,
        ownerName: row.owner.displayName || row.owner.email,
        shareLabel: row.share.shareLabel,
        createdAt: row.share.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('GET /api/public/share/:token failed:', error);
    res.status(500).json({ error: 'Unable to validate share link.' });
  }
});

app.post('/api/public/share/:token/content', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rawToken = String(req.params['token'] || '');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const wantDownload = req.body?.download === true;

    const tokenHash = hashShareToken(rawToken);
    const [row] = await db
      .select({ share: fileShares, file: files })
      .from(fileShares)
      .innerJoin(files, eq(fileShares.fileId, files.id))
      .where(eq(fileShares.tokenHash, tokenHash))
      .limit(1);

    if (!row || row.share.isRevoked) {
      res.status(404).json({ error: 'This share link is invalid or has been revoked.' });
      return;
    }
    if (row.share.expiresAt && row.share.expiresAt.getTime() < Date.now()) {
      res.status(410).json({ error: 'This share link has expired.' });
      return;
    }
    if (wantDownload && row.share.permission !== 'download') {
      res.status(403).json({ error: 'This link only allows read-only viewing.' });
      return;
    }

    const viewerEmail = req.user?.email || 'Link recipient';

    if (row.share.passwordHash && row.share.passwordSalt) {
      if (!password || !verifyPassword(password, row.share.passwordHash, row.share.passwordSalt)) {
        await db.insert(shareAccessLogs).values({
          shareId: row.share.id,
          fileId: row.file.id,
          viewerEmail,
          action: 'denied_password',
        });
        res.status(401).json({ error: 'Incorrect share password.' });
        return;
      }
    }

    const [blob] = await db
      .select()
      .from(fileBlobs)
      .where(eq(fileBlobs.storageKey, row.file.storageKey))
      .limit(1);
    if (!blob) {
      res.status(404).json({ error: 'Shared file data unavailable.' });
      return;
    }

    await db
      .update(fileShares)
      .set({ accessCount: sql`${fileShares.accessCount} + 1`, lastAccessedAt: new Date() })
      .where(eq(fileShares.id, row.share.id));

    await db.insert(shareAccessLogs).values({
      shareId: row.share.id,
      fileId: row.file.id,
      viewerEmail,
      action: wantDownload ? 'download' : 'view',
    });

    await createNotification({
      userId: row.share.ownerId,
      type: 'share',
      title: 'Shared file accessed',
      message: `${viewerEmail} ${wantDownload ? 'downloaded' : 'viewed'} "${row.file.originalName}".`,
      relatedFileId: row.file.id,
    });

    await sendFilePayload(res, row.file, blob, wantDownload);
  } catch (error) {
    console.error('POST /api/public/share/:token/content failed:', error);
    res.status(500).json({ error: 'Unable to retrieve shared file.' });
  }
});

// ---------------------------------------------------------------------------
// 8. AI Document Intelligence, Smart Search & Assistant Chat
// ---------------------------------------------------------------------------
async function getUserFileCatalog(userId: number): Promise<SearchableFileDoc[]> {
  const rows = await db
    .select({ file: files, folderName: folders.name })
    .from(files)
    .leftJoin(folders, eq(files.folderId, folders.id))
    .where(and(eq(files.ownerId, userId), eq(files.isTrashed, false)))
    .orderBy(desc(files.createdAt));

  return rows.map(({ file, folderName }) => ({
    id: file.id,
    originalName: file.originalName,
    extension: file.extension,
    category: file.category,
    aiCategory: file.aiCategory,
    aiSummary: file.aiSummary,
    aiKeywords: file.aiKeywords,
    extractedText: file.extractedText,
    sizeBytes: Number(file.sizeBytes),
    createdAt: file.createdAt.toISOString(),
    folderName,
  }));
}

app.post('/api/ai/analyze/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    if (!fileId) {
      res.status(400).json({ error: 'Invalid file ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    if (!user.aiConsentGranted) {
      res.status(403).json({
        error: 'Please enable AI Processing Consent in Settings before analyzing documents.',
        requiresConsent: true,
      });
      return;
    }

    const [fileRow] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .limit(1);
    if (!fileRow) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    if (fileRow.encryptionMode === 'client-aes-256-gcm') {
      res.status(400).json({
        error: 'This file is encrypted end-to-end with your passphrase and cannot be read by server AI.',
      });
      return;
    }

    let binaryBuffer: Buffer | undefined;
    if (!fileRow.extractedText) {
      const [blob] = await db
        .select()
        .from(fileBlobs)
        .where(and(eq(fileBlobs.storageKey, fileRow.storageKey), eq(fileBlobs.ownerId, user.id)))
        .limit(1);
      if (blob) {
        const stored = Buffer.from(blob.dataBase64, 'base64');
        binaryBuffer =
          fileRow.encryptionMode === 'server-aes-256-gcm'
            ? maybeDecryptBufferServerSide({
                stored,
                encryptionMode: fileRow.encryptionMode,
                encryptionIv: fileRow.encryptionIv,
                encryptionAuthTag: fileRow.encryptionAuthTag,
                encryptionKeyWrap: fileRow.encryptionKeyWrap,
              })
            : stored;
      }
    }

    const analysis = await analyzeFileWithGemini({
      filename: fileRow.originalName,
      mimeType: fileRow.mimeType,
      ext: fileRow.extension,
      extractedText: fileRow.extractedText || '',
      binaryBuffer,
    });

    const [updated] = await db
      .update(files)
      .set({
        aiSummary: analysis.summary,
        aiCategory: analysis.category,
        aiKeywords: JSON.stringify(analysis.keywords),
        aiKeyFacts: JSON.stringify(analysis.keyFacts),
        extractedText: fileRow.extractedText || analysis.extractedTextSnippet || null,
        aiProcessedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(files.id, fileRow.id))
      .returning();

    await logActivity({
      userId: user.id,
      action: 'Analyzed document with AI',
      targetType: 'ai',
      targetId: fileRow.id,
      targetName: fileRow.originalName,
      details: `Categorized as ${analysis.category}`,
    });

    res.json({ file: serializeFile(updated) });
  } catch (error) {
    console.error('POST /api/ai/analyze/:id failed:', error);
    const msg = error instanceof Error ? error.message : 'Unable to analyze this file right now.';
    res.status(500).json({ error: msg });
  }
});

const askFileSchema = z.object({ question: z.string().trim().min(2).max(1000) });

app.post('/api/ai/ask-file/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fileId = parseIntId(req.params['id']);
    const parsed = askFileSchema.safeParse(req.body);
    if (!fileId || !parsed.success) {
      res.status(400).json({ error: 'Please provide a valid question.' });
      return;
    }
    const user = await ensureDbUser(req);
    if (!user.aiConsentGranted) {
      res.status(403).json({
        error: 'Please enable AI Processing Consent in Settings before asking questions about documents.',
        requiresConsent: true,
      });
      return;
    }
    const [fileRow] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.ownerId, user.id)))
      .limit(1);
    if (!fileRow) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    if (fileRow.encryptionMode === 'client-aes-256-gcm') {
      res.status(400).json({ error: 'Client-encrypted files cannot be queried by server AI.' });
      return;
    }

    let binaryBuffer: Buffer | undefined;
    if (!fileRow.extractedText && (fileRow.mimeType === 'application/pdf' || fileRow.mimeType.startsWith('image/'))) {
      const [blob] = await db
        .select()
        .from(fileBlobs)
        .where(and(eq(fileBlobs.storageKey, fileRow.storageKey), eq(fileBlobs.ownerId, user.id)))
        .limit(1);
      if (blob) {
        const stored = Buffer.from(blob.dataBase64, 'base64');
        binaryBuffer =
          fileRow.encryptionMode === 'server-aes-256-gcm'
            ? maybeDecryptBufferServerSide({
                stored,
                encryptionMode: fileRow.encryptionMode,
                encryptionIv: fileRow.encryptionIv,
                encryptionAuthTag: fileRow.encryptionAuthTag,
                encryptionKeyWrap: fileRow.encryptionKeyWrap,
              })
            : stored;
      }
    }

    const answer = await askFileQuestionWithGemini({
      question: parsed.data.question,
      filename: fileRow.originalName,
      mimeType: fileRow.mimeType,
      ext: fileRow.extension,
      extractedText: fileRow.extractedText || '',
      aiSummary: fileRow.aiSummary,
      binaryBuffer,
    });

    res.json({ answer });
  } catch (error) {
    console.error('POST /api/ai/ask-file/:id failed:', error);
    const msg = error instanceof Error ? error.message : 'Unable to answer question right now.';
    res.status(500).json({ error: msg });
  }
});

const smartSearchSchema = z.object({
  query: z.string().trim().min(1).max(300),
  category: z.string().optional(),
  mode: z.enum(['smart', 'keyword']).default('smart'),
});

app.post('/api/ai/search', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = smartSearchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a search query.' });
      return;
    }
    const user = await ensureDbUser(req);

    const conditions = [eq(files.ownerId, user.id), eq(files.isTrashed, false)];
    if (parsed.data.category && parsed.data.category !== 'All') {
      conditions.push(eq(files.category, parsed.data.category));
    }

    const allRows = await db
      .select({ file: files, folderName: folders.name })
      .from(files)
      .leftJoin(folders, eq(files.folderId, folders.id))
      .where(and(...conditions))
      .orderBy(desc(files.createdAt));

    const fileMap = new Map(allRows.map(({ file, folderName }) => [file.id, { file, folderName }]));

    if (parsed.data.mode === 'keyword') {
      const q = parsed.data.query.toLowerCase();
      const matches = allRows
        .filter(({ file, folderName }) => {
          const hay = [
            file.originalName,
            file.extension,
            file.category,
            file.aiCategory,
            file.aiKeywords,
            file.aiSummary,
            file.extractedText,
            folderName,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        })
        .map(({ file, folderName }) => ({
          file: serializeFile(file, folderName),
          score: file.originalName.toLowerCase().includes(q) ? 95 : 75,
          relevance: 'High' as const,
          reason: file.originalName.toLowerCase().includes(q)
            ? `Filename matches "${parsed.data.query}".`
            : `Document metadata or text contains "${parsed.data.query}".`,
        }));

      await db.insert(searchHistory).values({
        userId: user.id,
        query: parsed.data.query,
        mode: 'keyword',
        resultCount: matches.length,
      });

      res.json({
        interpretation: `Keyword search across filenames, categories, and indexed content for "${parsed.data.query}".`,
        results: matches,
      });
      return;
    }

    if (!user.aiConsentGranted) {
      res.status(403).json({
        error: 'Please enable AI Processing Consent in Settings to use natural-language AI search, or switch to Keyword search.',
        requiresConsent: true,
      });
      return;
    }

    const catalog: SearchableFileDoc[] = allRows.map(({ file, folderName }) => ({
      id: file.id,
      originalName: file.originalName,
      extension: file.extension,
      category: file.category,
      aiCategory: file.aiCategory,
      aiSummary: file.aiSummary,
      aiKeywords: file.aiKeywords,
      extractedText: file.extractedText,
      sizeBytes: Number(file.sizeBytes),
      createdAt: file.createdAt.toISOString(),
      folderName,
    }));

    const aiRes = await smartSearchWithGemini(parsed.data.query, catalog);
    const results = aiRes.matches
      .map((m) => {
        const entry = fileMap.get(m.fileId);
        if (!entry) return null;
        return {
          file: serializeFile(entry.file, entry.folderName),
          score: m.score,
          relevance: m.relevance,
          reason: m.reason,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    await db.insert(searchHistory).values({
      userId: user.id,
      query: parsed.data.query,
      mode: 'smart',
      resultCount: results.length,
    });

    res.json({ interpretation: aiRes.interpretation, results });
  } catch (error) {
    console.error('POST /api/ai/search failed:', error);
    const msg = error instanceof Error ? error.message : 'Unable to perform smart search.';
    res.status(500).json({ error: msg });
  }
});

app.get('/api/ai/search/history', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const rows = await db
      .select()
      .from(searchHistory)
      .where(eq(searchHistory.userId, user.id))
      .orderBy(desc(searchHistory.createdAt))
      .limit(12);
    res.json({
      history: rows.map((h) => ({
        ...h,
        createdAt: h.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/ai/search/history failed:', error);
    res.status(500).json({ error: 'Unable to load search history.' });
  }
});

app.delete('/api/ai/search/history', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    await db.delete(searchHistory).where(eq(searchHistory.userId, user.id));
    res.json({ cleared: true });
  } catch (error) {
    console.error('DELETE /api/ai/search/history failed:', error);
    res.status(500).json({ error: 'Unable to clear search history.' });
  }
});

app.get('/api/ai/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const rows = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.userId, user.id))
      .orderBy(asc(aiMessages.createdAt))
      .limit(100);

    const userFiles = await db
      .select({
        id: files.id,
        originalName: files.originalName,
        category: files.category,
        extension: files.extension,
        sizeBytes: files.sizeBytes,
      })
      .from(files)
      .where(eq(files.ownerId, user.id));
    const fileMap = new Map(userFiles.map((f) => [f.id, f]));

    res.json({
      messages: rows.map((m) => {
        let refIds: number[] = [];
        try {
          const parsed = JSON.parse(m.referencedFileIds);
          if (Array.isArray(parsed)) refIds = parsed.filter((x): x is number => typeof x === 'number');
        } catch {
          refIds = [];
        }
        return {
          id: m.id,
          role: m.role as 'user' | 'assistant',
          content: m.content,
          referencedFiles: refIds
            .map((id) => fileMap.get(id))
            .filter((f): f is NonNullable<typeof f> => Boolean(f))
            .map((f) => ({ ...f, sizeBytes: Number(f.sizeBytes) })),
          createdAt: m.createdAt.toISOString(),
        };
      }),
    });
  } catch (error) {
    console.error('GET /api/ai/chat failed:', error);
    res.status(500).json({ error: 'Unable to load assistant history.' });
  }
});

const chatMsgSchema = z.object({ message: z.string().trim().min(1).max(2000) });

app.post('/api/ai/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = chatMsgSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a message.' });
      return;
    }
    const user = await ensureDbUser(req);
    if (!user.aiConsentGranted) {
      res.status(403).json({
        error: 'Please enable AI Processing Consent before chatting with the vault assistant.',
        requiresConsent: true,
      });
      return;
    }

    const prior = await db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.userId, user.id))
      .orderBy(desc(aiMessages.createdAt))
      .limit(8);

    const summary = await getStorageSummary(user.id, user.email, Number(user.storageQuotaBytes));
    const catalog = await getUserFileCatalog(user.id);

    const [userMsg] = await db
      .insert(aiMessages)
      .values({
        userId: user.id,
        role: 'user',
        content: parsed.data.message,
        referencedFileIds: '[]',
      })
      .returning();

    const aiRes = await vaultAssistantChatWithGemini({
      userMessage: parsed.data.message,
      history: prior
        .reverse()
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
      storageContext: {
        usedBytes: summary.storage.usedBytes,
        quotaBytes: summary.storage.quotaBytes,
        totalFiles: summary.counts.totalFiles,
        totalFolders: summary.counts.totalFolders,
        trashedFiles: summary.counts.trashedFiles,
        sharedByMeCount: summary.counts.sharedByMe,
      },
      filesCatalog: catalog,
    });

    const [assistantMsg] = await db
      .insert(aiMessages)
      .values({
        userId: user.id,
        role: 'assistant',
        content: aiRes.reply,
        referencedFileIds: JSON.stringify(aiRes.referencedFileIds),
      })
      .returning();

    const catalogMap = new Map(catalog.map((f) => [f.id, f]));
    res.json({
      userMessage: {
        id: userMsg.id,
        role: 'user' as const,
        content: userMsg.content,
        referencedFiles: [],
        createdAt: userMsg.createdAt.toISOString(),
      },
      assistantMessage: {
        id: assistantMsg.id,
        role: 'assistant' as const,
        content: assistantMsg.content,
        referencedFiles: aiRes.referencedFileIds
          .map((id) => catalogMap.get(id))
          .filter((f): f is SearchableFileDoc => Boolean(f))
          .map((f) => ({
            id: f.id,
            originalName: f.originalName,
            category: f.category,
            extension: f.extension,
            sizeBytes: f.sizeBytes,
          })),
        createdAt: assistantMsg.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('POST /api/ai/chat failed:', error);
    const msg = error instanceof Error ? error.message : 'Unable to reach AI assistant.';
    res.status(500).json({ error: msg });
  }
});

app.delete('/api/ai/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    await db.delete(aiMessages).where(eq(aiMessages.userId, user.id));
    res.json({ cleared: true });
  } catch (error) {
    console.error('DELETE /api/ai/chat failed:', error);
    res.status(500).json({ error: 'Unable to clear conversation.' });
  }
});

// ---------------------------------------------------------------------------
// 9. Notifications
// ---------------------------------------------------------------------------
app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, user.id))
      .orderBy(desc(notifications.createdAt))
      .limit(40);
    res.json({
      notifications: rows.map((n) => ({
        ...n,
        createdAt: n.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/notifications failed:', error);
    res.status(500).json({ error: 'Unable to load notifications.' });
  }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const notifId = parseIntId(req.params['id']);
    if (!notifId) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    const user = await ensureDbUser(req);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notifId), eq(notifications.userId, user.id)));
    res.json({ updated: true });
  } catch (error) {
    console.error('PATCH /api/notifications/:id/read failed:', error);
    res.status(500).json({ error: 'Unable to mark notification as read.' });
  }
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await ensureDbUser(req);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, user.id));
    res.json({ updated: true });
  } catch (error) {
    console.error('POST /api/notifications/read-all failed:', error);
    res.status(500).json({ error: 'Unable to mark notifications as read.' });
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------------------------------------------------------------------------
// 10. Static / Vite dev middleware bootstrap
// ---------------------------------------------------------------------------
async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CLOUDVAULT SM server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CLOUDVAULT SM server:', err);
  process.exit(1);
});
