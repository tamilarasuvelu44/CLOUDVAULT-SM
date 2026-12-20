import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  files,
  folders,
  fileShares,
  notifications,
  userActivity,
  users,
} from '../db/schema.ts';
import { isServerEncryptionConfigured } from './crypto.ts';

export async function getOrCreateUser(params: {
  uid: string;
  email: string;
  displayName?: string;
  photoUrl?: string;
}) {
  try {
    const existing = await db
      .select()
      .from(users)
      .where(eq(users.uid, params.uid))
      .limit(1);

    if (existing.length > 0) {
      const current = existing[0];
      const nextEmail = params.email || current.email;
      const nextPhoto = current.photoUrl || params.photoUrl || '';
      const nextName = current.displayName || params.displayName || nextEmail.split('@')[0] || 'User';
      if (
        nextEmail !== current.email ||
        nextPhoto !== current.photoUrl ||
        nextName !== current.displayName
      ) {
        const [updated] = await db
          .update(users)
          .set({
            email: nextEmail,
            photoUrl: nextPhoto,
            displayName: nextName,
            updatedAt: new Date(),
          })
          .where(eq(users.id, current.id))
          .returning();
        return updated;
      }
      return current;
    }

    const fallbackName =
      params.displayName?.trim() || params.email.split('@')[0] || 'Vault Member';
    const [inserted] = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email,
        displayName: fallbackName,
        photoUrl: params.photoUrl || '',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: params.email,
          updatedAt: new Date(),
        },
      })
      .returning();

    // Create a welcoming starter notification for brand-new accounts
    await db.insert(notifications).values({
      userId: inserted.id,
      type: 'security',
      title: 'Welcome to CLOUDVAULT SM',
      message: isServerEncryptionConfigured()
        ? 'Your vault is active with SHA-256 integrity checks and AES-256-GCM encryption at rest.'
        : 'Your vault is active with SHA-256 integrity checks and optional client-side AES-256-GCM passphrase encryption.',
    });

    return inserted;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to load user account. Please try again.', { cause: error });
  }
}

export async function createNotification(params: {
  userId: number;
  type: string;
  title: string;
  message: string;
  relatedFileId?: number | null;
}) {
  try {
    await db.insert(notifications).values({
      userId: params.userId,
      type: params.type,
      title: params.title,
      message: params.message,
      relatedFileId: params.relatedFileId ?? null,
    });
  } catch (error) {
    console.error('Failed to create notification:', error);
  }
}

export async function logActivity(params: {
  userId: number;
  action: string;
  targetType: string;
  targetId?: number | null;
  targetName: string;
  details?: string;
}) {
  try {
    await db.insert(userActivity).values({
      userId: params.userId,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      targetName: params.targetName,
      details: params.details ?? '',
    });
  } catch (error) {
    console.error('Failed to log activity:', error);
  }
}

export function serializeFile(
  row: typeof files.$inferSelect,
  folderName?: string | null,
) {
  let keywords: string[] = [];
  let keyFacts: string[] = [];
  try {
    if (row.aiKeywords) {
      const parsed = JSON.parse(row.aiKeywords);
      if (Array.isArray(parsed)) keywords = parsed;
    }
  } catch {
    keywords = [];
  }
  try {
    if (row.aiKeyFacts) {
      const parsed = JSON.parse(row.aiKeyFacts);
      if (Array.isArray(parsed)) keyFacts = parsed;
    }
  } catch {
    keyFacts = [];
  }

  return {
    id: row.id,
    ownerId: row.ownerId,
    folderId: row.folderId,
    folderName: folderName ?? null,
    originalName: row.originalName,
    mimeType: row.mimeType,
    extension: row.extension,
    sizeBytes: Number(row.sizeBytes),
    category: row.category,
    sha256Checksum: row.sha256Checksum,
    encryptionMode: row.encryptionMode,
    encryptionIv: row.encryptionIv,
    encryptionSalt: row.encryptionSalt,
    isStarred: row.isStarred,
    isTrashed: row.isTrashed,
    trashedAt: row.trashedAt ? row.trashedAt.toISOString() : null,
    currentVersion: row.currentVersion,
    aiSummary: row.aiSummary,
    aiCategory: row.aiCategory,
    aiKeywords: keywords,
    aiKeyFacts: keyFacts,
    aiProcessedAt: row.aiProcessedAt ? row.aiProcessedAt.toISOString() : null,
    hasExtractedText: Boolean(row.extractedText && row.extractedText.length > 0),
    downloadCount: row.downloadCount,
    lastAccessedAt: row.lastAccessedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getUserStorageUsedBytes(userId: number): Promise<number> {
  const [result] = await db
    .select({
      total: sql<number>`COALESCE(SUM(${files.sizeBytes}), 0)::bigint`,
    })
    .from(files)
    .where(and(eq(files.ownerId, userId), eq(files.isTrashed, false)));
  return Number(result?.total ?? 0);
}

export async function getStorageSummary(userId: number, userEmail: string, quotaBytes: number) {
  const allUserFiles = await db
    .select()
    .from(files)
    .where(eq(files.ownerId, userId))
    .orderBy(desc(files.createdAt));

  const userFolders = await db
    .select()
    .from(folders)
    .where(and(eq(folders.ownerId, userId), eq(folders.isTrashed, false)));

  const folderMap = new Map<number, string>();
  for (const f of userFolders) folderMap.set(f.id, f.name);

  const activeFiles = allUserFiles.filter((f) => !f.isTrashed);
  const trashedFiles = allUserFiles.filter((f) => f.isTrashed);
  const usedBytes = activeFiles.reduce((acc, f) => acc + Number(f.sizeBytes), 0);
  const freeBytes = Math.max(0, quotaBytes - usedBytes);
  const percentUsed = Math.min(100, quotaBytes > 0 ? (usedBytes / quotaBytes) * 100 : 0);

  const categoryMap = new Map<string, { category: string; count: number; bytes: number }>();
  for (const f of activeFiles) {
    const key = f.category || 'Document';
    const entry = categoryMap.get(key) || { category: key, count: 0, bytes: 0 };
    entry.count += 1;
    entry.bytes += Number(f.sizeBytes);
    categoryMap.set(key, entry);
  }
  const categories = Array.from(categoryMap.values()).sort((a, b) => b.bytes - a.bytes);

  // Build 6-month upload activity timeline from actual database records
  const now = new Date();
  const months: Array<{ key: string; month: string; uploads: number; bytes: number }> = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', { month: 'short' });
    months.push({ key, month: label, uploads: 0, bytes: 0 });
  }
  const monthIdxMap = new Map(months.map((m, i) => [m.key, i]));
  for (const f of activeFiles) {
    const d = f.createdAt;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const idx = monthIdxMap.get(key);
    if (idx !== undefined) {
      months[idx].uploads += 1;
      months[idx].bytes += Number(f.sizeBytes);
    }
  }

  const [sharedByMeRow] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(fileShares)
    .where(and(eq(fileShares.ownerId, userId), eq(fileShares.isRevoked, false)));

  const normalizedEmail = userEmail.toLowerCase();
  const [sharedWithMeRow] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(fileShares)
    .where(
      and(
        eq(fileShares.isRevoked, false),
        or(
          eq(fileShares.sharedWithUserId, userId),
          sql`LOWER(${fileShares.sharedWithEmail}) = ${normalizedEmail}`,
        ),
        or(isNull(fileShares.expiresAt), sql`${fileShares.expiresAt} > NOW()`),
      ),
    );

  const [unreadRow] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));

  const recentActivityRows = await db
    .select()
    .from(userActivity)
    .where(eq(userActivity.userId, userId))
    .orderBy(desc(userActivity.createdAt))
    .limit(12);

  return {
    storage: {
      usedBytes,
      quotaBytes,
      freeBytes,
      percentUsed: Number(percentUsed.toFixed(1)),
    },
    counts: {
      totalFiles: activeFiles.length,
      totalFolders: userFolders.length,
      starredFiles: activeFiles.filter((f) => f.isStarred).length,
      trashedFiles: trashedFiles.length,
      sharedByMe: Number(sharedByMeRow?.count ?? 0),
      sharedWithMe: Number(sharedWithMeRow?.count ?? 0),
      aiIndexedFiles: activeFiles.filter((f) => f.aiProcessedAt !== null).length,
      encryptedFiles: activeFiles.filter((f) => f.encryptionMode !== 'none').length,
    },
    categories,
    monthlyActivity: months.map(({ month, uploads, bytes }) => ({ month, uploads, bytes })),
    recentFiles: activeFiles
      .slice(0, 6)
      .map((f) => serializeFile(f, f.folderId ? folderMap.get(f.folderId) : null)),
    largestFiles: [...activeFiles]
      .sort((a, b) => Number(b.sizeBytes) - Number(a.sizeBytes))
      .slice(0, 6)
      .map((f) => serializeFile(f, f.folderId ? folderMap.get(f.folderId) : null)),
    totalDownloads: activeFiles.reduce((acc, f) => acc + f.downloadCount, 0),
    activeFiles,
    recentActivity: recentActivityRows.map((a) => ({
      id: a.id,
      action: a.action,
      targetType: a.targetType,
      targetId: a.targetId,
      targetName: a.targetName,
      details: a.details,
      createdAt: a.createdAt.toISOString(),
    })),
    unreadNotifications: Number(unreadRow?.count ?? 0),
    serverEncryptionEnabled: isServerEncryptionConfigured(),
  };
}
