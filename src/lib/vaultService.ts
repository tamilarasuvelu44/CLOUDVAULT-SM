import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from './firebase';
import {
  CHUNK_RAW_BYTES,
  DEFAULT_QUOTA_BYTES,
  MAX_FILE_SIZE_BYTES,
  decryptBytesAesGcm,
  encryptBytesAesGcm,
  generateId,
  generateShareToken,
  hashPassword,
  reassembleBase64Chunks,
  sha256Hex,
  splitIntoBase64Chunks,
} from './crypto';
import {
  detectCategory,
  extractPlainTextPreview,
  MAX_DISPLAY_NAME_LEN,
  MAX_EXTRACTED_TEXT_LEN,
  MAX_KEYWORDS,
  MAX_NOTE_LEN,
  MAX_QUERY_LEN,
  MAX_SUMMARY_LEN,
  sanitizeFilename,
  sanitizeFolderName,
} from './validation';
import type {
  ActivityAction,
  EncryptionMeta,
  FileShareRecord,
  FileVersionRecord,
  FolderRecord,
  NotificationType,
  UserProfile,
  VaultFileRecord,
} from './types';

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('You must be signed in to perform this action.');
  return uid;
}

// ------------------------------------------------------------------
// User Profile & Preferences
// ------------------------------------------------------------------
export async function ensureUserProfile(): Promise<UserProfile> {
  const user = auth.currentUser;
  if (!user) throw new Error('No authenticated user found.');
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existingProfile = snap.data() as UserProfile;
      if ((existingProfile.storageQuotaBytes || 0) !== DEFAULT_QUOTA_BYTES) {
        await updateDoc(ref, {
          storageQuotaBytes: DEFAULT_QUOTA_BYTES,
          updatedAt: serverTimestamp(),
        });
        return { ...existingProfile, storageQuotaBytes: DEFAULT_QUOTA_BYTES };
      }
      return existingProfile;
    }
    const profileData: UserProfile = {
      uid: user.uid,
      email: (user.email || 'user@cloudvault.local').slice(0, 254),
      displayName: (user.displayName || user.email?.split('@')[0] || 'Vault Member').slice(
        0,
        MAX_DISPLAY_NAME_LEN,
      ),
      photoURL: (user.photoURL || '').slice(0, 2048),
      theme: 'dark',
      storageQuotaBytes: DEFAULT_QUOTA_BYTES,
      usedStorageBytes: 0,
      aiConsent: false,
      notificationsEnabled: true,
      shareAlertsEnabled: true,
    };
    await setDoc(ref, {
      ...profileData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await addNotification(
      'security',
      'Welcome to CLOUDVAULT SM',
      'Your private encrypted vault is ready with 5 GB of persistent cloud storage.',
      '',
    );
    return profileData;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  updates: Partial<
    Pick<
      UserProfile,
      'displayName' | 'photoURL' | 'theme' | 'aiConsent' | 'notificationsEnabled' | 'shareAlertsEnabled'
    >
  >,
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}`;
  try {
    const sanitized: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof updates.displayName === 'string') {
      sanitized.displayName = updates.displayName.trim().slice(0, MAX_DISPLAY_NAME_LEN) || 'Vault Member';
    }
    if (typeof updates.photoURL === 'string') {
      sanitized.photoURL = updates.photoURL.slice(0, 2048);
    }
    if (updates.theme === 'light' || updates.theme === 'dark') {
      sanitized.theme = updates.theme;
    }
    if (typeof updates.aiConsent === 'boolean') sanitized.aiConsent = updates.aiConsent;
    if (typeof updates.notificationsEnabled === 'boolean') {
      sanitized.notificationsEnabled = updates.notificationsEnabled;
    }
    if (typeof updates.shareAlertsEnabled === 'boolean') {
      sanitized.shareAlertsEnabled = updates.shareAlertsEnabled;
    }
    await updateDoc(doc(db, 'users', uid), sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function syncUsedStorage(uid: string, deltaBytes: number): Promise<void> {
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) return;
  const current = Number(snap.data().usedStorageBytes || 0);
  const next = Math.max(0, current + deltaBytes);
  await updateDoc(userRef, { usedStorageBytes: next, updatedAt: serverTimestamp() });
}

// ------------------------------------------------------------------
// Notifications & Activity Audit
// ------------------------------------------------------------------
export async function addNotification(
  type: NotificationType,
  title: string,
  message: string,
  fileId = '',
): Promise<void> {
  const uid = requireUid();
  const id = generateId('ntf');
  const path = `users/${uid}/notifications/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'notifications', id), {
      id,
      ownerId: uid,
      type,
      title: title.slice(0, 120),
      message: message.slice(0, 500),
      isRead: false,
      fileId: fileId.slice(0, 128),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-blocking notification failure logging with structured context
    console.warn('Notification error:', path, error);
  }
}

export async function logActivity(
  action: ActivityAction,
  targetName: string,
  sizeBytes = 0,
  category = 'other',
): Promise<void> {
  const uid = requireUid();
  const id = generateId('act');
  try {
    await setDoc(doc(db, 'users', uid, 'activity', id), {
      id,
      ownerId: uid,
      action,
      targetName: sanitizeFilename(targetName),
      sizeBytes: Math.max(0, Math.min(sizeBytes, MAX_FILE_SIZE_BYTES)),
      category: category.slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Activity log error:', error);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), { isRead: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(notificationIds: string[]): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/notifications`;
  try {
    const batch = writeBatch(db);
    notificationIds.slice(0, 100).forEach((id) => {
      batch.update(doc(db, 'users', uid, 'notifications', id), { isRead: true });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ------------------------------------------------------------------
// Folders
// ------------------------------------------------------------------
export async function createFolder(
  name: string,
  parentId = 'root',
  color = '#2563EB',
): Promise<FolderRecord> {
  const uid = requireUid();
  const safeName = sanitizeFolderName(name);
  if (!safeName) throw new Error('Please enter a valid folder name.');
  const id = generateId('fld');
  const path = `users/${uid}/folders/${id}`;
  try {
    const folder: FolderRecord = {
      id,
      ownerId: uid,
      name: safeName,
      parentId: parentId || 'root',
      color: color.slice(0, 20),
      isTrashed: false,
    };
    await setDoc(doc(db, 'users', uid, 'folders', id), {
      ...folder,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity('upload', `Folder: ${safeName}`, 0, 'folder');
    return folder;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function renameFolder(folderId: string, newName: string): Promise<void> {
  const uid = requireUid();
  const safeName = sanitizeFolderName(newName);
  if (!safeName) throw new Error('Folder name cannot be empty.');
  const path = `users/${uid}/folders/${folderId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'folders', folderId), {
      name: safeName,
      updatedAt: serverTimestamp(),
    });
    await logActivity('rename', `Folder: ${safeName}`, 0, 'folder');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setFolderTrashed(folderId: string, isTrashed: boolean): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/folders/${folderId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'folders', folderId), {
      isTrashed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFolderPermanently(folderId: string): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/folders/${folderId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'folders', folderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ------------------------------------------------------------------
// Files Upload, Chunks, Encryption & Version Control
// ------------------------------------------------------------------
export interface UploadOptions {
  file: File;
  folderId?: string;
  encryptPassphrase?: string;
  usedStorageBytes: number;
  storageQuotaBytes: number;
  onProgress?: (percent: number, label: string) => void;
}

export async function uploadVaultFile(opts: UploadOptions): Promise<VaultFileRecord> {
  const uid = requireUid();
  const { file, folderId = 'root', encryptPassphrase, usedStorageBytes, storageQuotaBytes, onProgress } = opts;

  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`"${file.name}" exceeds the 8 MB per-file cloud limit.`);
  }
  if (usedStorageBytes + file.size > storageQuotaBytes) {
    await addNotification(
      'storage',
      'Storage Limit Reached',
      `Not enough vault space to upload "${file.name}". Free up space in Trash or remove large files.`,
      '',
    );
    throw new Error('Not enough available storage in your vault.');
  }

  onProgress?.(10, 'Reading file...');
  const safeName = sanitizeFilename(file.name);
  const mimeType = (file.type || 'application/octet-stream').slice(0, 120);
  const category = detectCategory(safeName, mimeType);
  const buffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(buffer);

  onProgress?.(25, 'Computing SHA-256 checksum...');
  const checksumSha256 = await sha256Hex(rawBytes);

  let payloadBytes: Uint8Array = rawBytes;
  let isEncrypted = false;
  let encryptionMeta: EncryptionMeta | null = null;
  let extractedTextPreview = '';

  if (encryptPassphrase && encryptPassphrase.trim().length > 0) {
    onProgress?.(40, 'Encrypting with AES-256-GCM...');
    const enc = await encryptBytesAesGcm(rawBytes, encryptPassphrase.trim());
    payloadBytes = enc.ciphertext;
    isEncrypted = true;
    encryptionMeta = enc.meta;
  } else {
    extractedTextPreview = await extractPlainTextPreview(file);
  }

  const base64Chunks = splitIntoBase64Chunks(payloadBytes);
  if (base64Chunks.length > 32) {
    throw new Error('Encrypted payload exceeded maximum chunk count.');
  }

  const fileId = generateId('fil');
  const filePath = `users/${uid}/files/${fileId}`;

  try {
    const fileRecord: VaultFileRecord = {
      id: fileId,
      ownerId: uid,
      name: safeName,
      originalName: safeName,
      folderId: folderId || 'root',
      mimeType,
      category,
      sizeBytes: file.size,
      chunkCount: base64Chunks.length,
      checksumSha256,
      isEncrypted,
      encryptionMeta,
      isStarred: false,
      isTrashed: false,
      versionNumber: 1,
      aiSummary: '',
      aiKeywords: [],
      aiCategory: '',
      extractedTextPreview: extractedTextPreview.slice(0, MAX_EXTRACTED_TEXT_LEN),
    };

    onProgress?.(55, 'Saving metadata...');
    await setDoc(doc(db, 'users', uid, 'files', fileId), {
      ...fileRecord,
      lastAccessedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Save chunks sequentially with progress feedback
    for (let i = 0; i < base64Chunks.length; i++) {
      const pct = 55 + Math.round(((i + 1) / base64Chunks.length) * 35);
      onProgress?.(pct, `Uploading encrypted chunk ${i + 1}/${base64Chunks.length}...`);
      await setDoc(doc(db, 'users', uid, 'files', fileId, 'chunks', String(i)), {
        index: i,
        data: base64Chunks[i],
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    onProgress?.(95, 'Updating storage usage...');
    await syncUsedStorage(uid, file.size);
    await logActivity('upload', safeName, file.size, category);
    await addNotification(
      'upload',
      'File Uploaded',
      `"${safeName}" (${isEncrypted ? 'AES-256-GCM encrypted' : 'SHA-256 verified'}) was saved to your vault.`,
      fileId,
    );

    // Check storage threshold warning (>= 80%)
    if ((usedStorageBytes + file.size) / storageQuotaBytes >= 0.8) {
      await addNotification(
        'storage',
        'Storage Almost Full',
        `You have used over 80% of your vault capacity. Consider reviewing large files.`,
        fileId,
      );
    }

    onProgress?.(100, 'Complete');
    return fileRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, filePath);
  }
}

export async function loadFileBytes(
  file: VaultFileRecord,
  passphrase?: string,
): Promise<{ bytes: Uint8Array; integrityVerified: boolean }> {
  const uid = requireUid();
  const path = `users/${uid}/files/${file.id}/chunks`;
  try {
    const q = query(
      collection(db, 'users', uid, 'files', file.id, 'chunks'),
      where('ownerId', '==', uid),
      orderBy('index', 'asc'),
      limit(32),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      throw new Error('File payload chunks could not be found.');
    }
    const orderedChunks = snap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index)
      .map((d) => d.data);

    let bytes = reassembleBase64Chunks(orderedChunks);

    if (file.isEncrypted) {
      if (!passphrase || !file.encryptionMeta) {
        throw new Error('PASSPHRASE_REQUIRED');
      }
      try {
        bytes = await decryptBytesAesGcm(bytes, passphrase.trim(), file.encryptionMeta);
      } catch {
        throw new Error('INVALID_PASSPHRASE');
      }
    }

    const computedHash = await sha256Hex(bytes);
    const integrityVerified = computedHash === file.checksumSha256;

    // Update last accessed quietly
    updateDoc(doc(db, 'users', uid, 'files', file.id), {
      lastAccessedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    return { bytes, integrityVerified };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'PASSPHRASE_REQUIRED' || error.message === 'INVALID_PASSPHRASE')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function uploadNewFileVersion(
  existingFile: VaultFileRecord,
  newFile: File,
  note: string,
  encryptPassphrase?: string,
  onProgress?: (percent: number, label: string) => void,
): Promise<number> {
  const uid = requireUid();
  if (newFile.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('New version exceeds the 8 MB per-file limit.');
  }
  const path = `users/${uid}/files/${existingFile.id}`;
  try {
    onProgress?.(15, 'Archiving current version...');
    // Step 1: Archive current chunks into immutable versions/{versionId}
    const currentChunksSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'files', existingFile.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    const versionId = generateId('ver');
    await setDoc(doc(db, 'users', uid, 'files', existingFile.id, 'versions', versionId), {
      id: versionId,
      ownerId: uid,
      fileId: existingFile.id,
      versionNumber: existingFile.versionNumber,
      name: existingFile.name,
      mimeType: existingFile.mimeType,
      sizeBytes: existingFile.sizeBytes,
      chunkCount: existingFile.chunkCount,
      checksumSha256: existingFile.checksumSha256,
      isEncrypted: existingFile.isEncrypted,
      encryptionMeta: existingFile.encryptionMeta ?? null,
      uploadedByEmail: (auth.currentUser?.email || '').slice(0, 254),
      note: (note || `Archived before v${existingFile.versionNumber + 1}`).slice(0, MAX_NOTE_LEN),
      createdAt: serverTimestamp(),
    });
    for (const chunkDoc of currentChunksSnap.docs) {
      const data = chunkDoc.data() as { index: number; data: string };
      await setDoc(
        doc(db, 'users', uid, 'files', existingFile.id, 'versions', versionId, 'chunks', String(data.index)),
        { index: data.index, data: data.data, ownerId: uid, createdAt: serverTimestamp() },
      );
    }

    // Step 2: Process new version bytes
    onProgress?.(45, 'Processing new version...');
    const rawBytes = new Uint8Array(await newFile.arrayBuffer());
    const checksumSha256 = await sha256Hex(rawBytes);
    let payloadBytes: Uint8Array = rawBytes;
    let isEncrypted = false;
    let encryptionMeta: EncryptionMeta | null = null;
    let extractedTextPreview = '';

    if (encryptPassphrase && encryptPassphrase.trim()) {
      const enc = await encryptBytesAesGcm(rawBytes, encryptPassphrase.trim());
      payloadBytes = enc.ciphertext;
      isEncrypted = true;
      encryptionMeta = enc.meta;
    } else {
      extractedTextPreview = await extractPlainTextPreview(newFile);
    }

    const newChunks = splitIntoBase64Chunks(payloadBytes);
    const nextVersionNumber = existingFile.versionNumber + 1;
    const safeName = sanitizeFilename(newFile.name);
    const mimeType = (newFile.type || 'application/octet-stream').slice(0, 120);
    const category = detectCategory(safeName, mimeType);

    // Delete old extra chunks if new version has fewer
    for (const oldDoc of currentChunksSnap.docs) {
      const idx = Number(oldDoc.id);
      if (idx >= newChunks.length) {
        await deleteDoc(oldDoc.ref);
      }
    }
    // Write new chunks
    for (let i = 0; i < newChunks.length; i++) {
      onProgress?.(55 + Math.round(((i + 1) / newChunks.length) * 35), `Uploading chunk ${i + 1}/${newChunks.length}...`);
      await setDoc(doc(db, 'users', uid, 'files', existingFile.id, 'chunks', String(i)), {
        index: i,
        data: newChunks[i],
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    // Update parent metadata
    await updateDoc(doc(db, 'users', uid, 'files', existingFile.id), {
      name: safeName,
      mimeType,
      category,
      sizeBytes: newFile.size,
      chunkCount: newChunks.length,
      checksumSha256,
      isEncrypted,
      encryptionMeta,
      versionNumber: nextVersionNumber,
      aiSummary: '',
      aiKeywords: [],
      aiCategory: '',
      extractedTextPreview: extractedTextPreview.slice(0, MAX_EXTRACTED_TEXT_LEN),
      lastAccessedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const delta = newFile.size - existingFile.sizeBytes;
    if (delta !== 0) await syncUsedStorage(uid, delta);
    await logActivity('version', safeName, newFile.size, category);
    await addNotification(
      'upload',
      'New Version Uploaded',
      `Version ${nextVersionNumber} of "${safeName}" is now active. Previous version preserved.`,
      existingFile.id,
    );
    onProgress?.(100, 'Complete');
    return nextVersionNumber;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listFileVersions(fileId: string): Promise<FileVersionRecord[]> {
  const uid = requireUid();
  const path = `users/${uid}/files/${fileId}/versions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'files', fileId, 'versions'),
      where('ownerId', '==', uid),
      orderBy('versionNumber', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FileVersionRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function restoreFileVersion(
  existingFile: VaultFileRecord,
  version: FileVersionRecord,
): Promise<number> {
  const uid = requireUid();
  const path = `users/${uid}/files/${existingFile.id}`;
  try {
    // Archive current version first so nothing is lost
    const currentChunksSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'files', existingFile.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    const backupId = generateId('ver');
    await setDoc(doc(db, 'users', uid, 'files', existingFile.id, 'versions', backupId), {
      id: backupId,
      ownerId: uid,
      fileId: existingFile.id,
      versionNumber: existingFile.versionNumber,
      name: existingFile.name,
      mimeType: existingFile.mimeType,
      sizeBytes: existingFile.sizeBytes,
      chunkCount: existingFile.chunkCount,
      checksumSha256: existingFile.checksumSha256,
      isEncrypted: existingFile.isEncrypted,
      encryptionMeta: existingFile.encryptionMeta ?? null,
      uploadedByEmail: (auth.currentUser?.email || '').slice(0, 254),
      note: `Backup before restoring v${version.versionNumber}`.slice(0, MAX_NOTE_LEN),
      createdAt: serverTimestamp(),
    });
    for (const cDoc of currentChunksSnap.docs) {
      const data = cDoc.data() as { index: number; data: string };
      await setDoc(
        doc(db, 'users', uid, 'files', existingFile.id, 'versions', backupId, 'chunks', String(data.index)),
        { index: data.index, data: data.data, ownerId: uid, createdAt: serverTimestamp() },
      );
    }

    // Load target version chunks and write back to active chunks
    const verChunksSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'files', existingFile.id, 'versions', version.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    const verDocs = verChunksSnap.docs;
    for (const oldDoc of currentChunksSnap.docs) {
      if (Number(oldDoc.id) >= verDocs.length) {
        await deleteDoc(oldDoc.ref);
      }
    }
    for (const vDoc of verDocs) {
      const data = vDoc.data() as { index: number; data: string };
      await setDoc(doc(db, 'users', uid, 'files', existingFile.id, 'chunks', String(data.index)), {
        index: data.index,
        data: data.data,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    const nextVer = existingFile.versionNumber + 1;
    await updateDoc(doc(db, 'users', uid, 'files', existingFile.id), {
      name: version.name,
      mimeType: version.mimeType,
      category: detectCategory(version.name, version.mimeType),
      sizeBytes: version.sizeBytes,
      chunkCount: version.chunkCount,
      checksumSha256: version.checksumSha256,
      isEncrypted: version.isEncrypted,
      encryptionMeta: version.encryptionMeta ?? null,
      versionNumber: nextVer,
      aiSummary: '',
      aiKeywords: [],
      aiCategory: '',
      extractedTextPreview: '',
      lastAccessedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const delta = version.sizeBytes - existingFile.sizeBytes;
    if (delta !== 0) await syncUsedStorage(uid, delta);
    await logActivity('restore', `${version.name} (v${version.versionNumber})`, version.sizeBytes);
    await addNotification(
      'upload',
      'Version Restored',
      `Restored "${version.name}" from v${version.versionNumber} as v${nextVer}.`,
      existingFile.id,
    );
    return nextVer;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function renameFile(fileId: string, newName: string): Promise<void> {
  const uid = requireUid();
  const safeName = sanitizeFilename(newName);
  const path = `users/${uid}/files/${fileId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'files', fileId), {
      name: safeName,
      updatedAt: serverTimestamp(),
    });
    await logActivity('rename', safeName);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function moveFile(fileId: string, targetFolderId: string, fileName: string): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/files/${fileId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'files', fileId), {
      folderId: targetFolderId || 'root',
      updatedAt: serverTimestamp(),
    });
    await logActivity('move', fileName);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleStarFile(fileId: string, isStarred: boolean): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/files/${fileId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'files', fileId), {
      isStarred,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setFileTrashed(file: VaultFileRecord, isTrashed: boolean): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/files/${file.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'files', file.id), {
      isTrashed,
      updatedAt: serverTimestamp(),
    });
    await logActivity(isTrashed ? 'delete' : 'restore', file.name, file.sizeBytes, file.category);
    await addNotification(
      'delete',
      isTrashed ? 'Moved to Trash' : 'File Restored',
      isTrashed
        ? `"${file.name}" was moved to Trash. You can restore it anytime.`
        : `"${file.name}" was restored to your vault.`,
      file.id,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function copyFile(file: VaultFileRecord, targetFolderId?: string): Promise<VaultFileRecord> {
  const uid = requireUid();
  const copyId = generateId('fil');
  const path = `users/${uid}/files/${copyId}`;
  try {
    const extIdx = file.name.lastIndexOf('.');
    const baseName = extIdx > 0 ? file.name.slice(0, extIdx) : file.name;
    const ext = extIdx > 0 ? file.name.slice(extIdx) : '';
    const copyName = sanitizeFilename(`${baseName} (Copy)${ext}`);

    const copyRecord: VaultFileRecord = {
      ...file,
      id: copyId,
      name: copyName,
      originalName: copyName,
      folderId: targetFolderId || file.folderId,
      versionNumber: 1,
      isStarred: false,
      isTrashed: false,
    };

    await setDoc(doc(db, 'users', uid, 'files', copyId), {
      id: copyRecord.id,
      ownerId: uid,
      name: copyRecord.name,
      originalName: copyRecord.originalName,
      folderId: copyRecord.folderId,
      mimeType: copyRecord.mimeType,
      category: copyRecord.category,
      sizeBytes: copyRecord.sizeBytes,
      chunkCount: copyRecord.chunkCount,
      checksumSha256: copyRecord.checksumSha256,
      isEncrypted: copyRecord.isEncrypted,
      encryptionMeta: copyRecord.encryptionMeta ?? null,
      isStarred: false,
      isTrashed: false,
      versionNumber: 1,
      aiSummary: copyRecord.aiSummary || '',
      aiKeywords: copyRecord.aiKeywords || [],
      aiCategory: copyRecord.aiCategory || '',
      extractedTextPreview: copyRecord.extractedTextPreview || '',
      lastAccessedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const srcChunks = await getDocs(
      query(
        collection(db, 'users', uid, 'files', file.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    for (const cDoc of srcChunks.docs) {
      const data = cDoc.data() as { index: number; data: string };
      await setDoc(doc(db, 'users', uid, 'files', copyId, 'chunks', String(data.index)), {
        index: data.index,
        data: data.data,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    await syncUsedStorage(uid, file.sizeBytes);
    await logActivity('upload', copyName, file.sizeBytes, file.category);
    return copyRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteFilePermanently(file: VaultFileRecord): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/files/${file.id}`;
  try {
    // Clean chunks
    const chunkSnap = await getDocs(
      query(collection(db, 'users', uid, 'files', file.id, 'chunks'), where('ownerId', '==', uid), limit(32)),
    );
    for (const d of chunkSnap.docs) await deleteDoc(d.ref);

    // Clean versions & version chunks
    const verSnap = await getDocs(
      query(collection(db, 'users', uid, 'files', file.id, 'versions'), where('ownerId', '==', uid), limit(50)),
    );
    for (const v of verSnap.docs) {
      const vChunks = await getDocs(
        query(collection(db, 'users', uid, 'files', file.id, 'versions', v.id, 'chunks'), where('ownerId', '==', uid), limit(32)),
      );
      for (const vc of vChunks.docs) await deleteDoc(vc.ref);
      await deleteDoc(v.ref);
    }

    await deleteDoc(doc(db, 'users', uid, 'files', file.id));
    await syncUsedStorage(uid, -file.sizeBytes);
    await logActivity('delete', file.name, file.sizeBytes, file.category);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateFileAiMetadata(
  fileId: string,
  meta: {
    aiSummary: string;
    aiKeywords: string[];
    aiCategory: string;
    extractedTextPreview: string;
  },
  filename: string,
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/files/${fileId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'files', fileId), {
      aiSummary: meta.aiSummary.slice(0, MAX_SUMMARY_LEN),
      aiKeywords: meta.aiKeywords.slice(0, MAX_KEYWORDS).map((k) => k.slice(0, 64)),
      aiCategory: meta.aiCategory.slice(0, 60),
      extractedTextPreview: meta.extractedTextPreview.slice(0, MAX_EXTRACTED_TEXT_LEN),
      updatedAt: serverTimestamp(),
    });
    await logActivity('ai_summary', filename, 0, 'ai');
    await addNotification(
      'ai',
      'AI Analysis Complete',
      `Generated summary, keywords, and category for "${filename}".`,
      fileId,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ------------------------------------------------------------------
// Secure Sharing (SHA-256 Token Hash + Optional PBKDF2 Password)
// ------------------------------------------------------------------
export interface CreateShareOptions {
  file: VaultFileRecord;
  allowDownload: boolean;
  password?: string;
  expiresInHours?: number | null;
  sharedWithEmail?: string;
  isOneTime?: boolean;
  maxViews?: number;
}

export async function createSecureShare(
  opts: CreateShareOptions,
): Promise<{ shareUrl: string; token: string; tokenHash: string; share: FileShareRecord }> {
  const uid = requireUid();
  const ownerEmail = auth.currentUser?.email || '';
  if (!ownerEmail) throw new Error('Verified email required to create secure shares.');

  const token = generateShareToken();
  const tokenHash = await sha256Hex(token);
  const path = `shares/${tokenHash}`;

  try {
    let passwordHash = '';
    let passwordSalt = '';
    const isPasswordProtected = Boolean(opts.password && opts.password.trim().length > 0);
    if (isPasswordProtected && opts.password) {
      const hashed = await hashPassword(opts.password.trim());
      passwordHash = hashed.hash;
      passwordSalt = hashed.salt;
    }

    const expiresAt =
      opts.expiresInHours && opts.expiresInHours > 0
        ? Timestamp.fromDate(new Date(Date.now() + opts.expiresInHours * 3600 * 1000))
        : null;

    const isOneTime = Boolean(opts.isOneTime);
    const maxViews = isOneTime ? 1 : Math.max(0, Math.min(10000, Number(opts.maxViews || 0)));

    const shareRecord: FileShareRecord = {
      id: tokenHash,
      ownerId: uid,
      ownerEmail: ownerEmail.slice(0, 254),
      fileId: opts.file.id,
      filename: opts.file.name,
      mimeType: opts.file.mimeType,
      category: opts.file.category,
      sizeBytes: opts.file.sizeBytes,
      chunkCount: opts.file.chunkCount,
      checksumSha256: opts.file.checksumSha256,
      isEncrypted: opts.file.isEncrypted,
      encryptionMeta: opts.file.encryptionMeta ?? null,
      allowDownload: opts.allowDownload,
      isPasswordProtected,
      passwordHash,
      passwordSalt,
      sharedWithEmail: (opts.sharedWithEmail || '').trim().toLowerCase().slice(0, 254),
      isOneTime,
      maxViews,
      viewCount: 0,
      expiresAt,
      revoked: false,
    };

    await setDoc(doc(db, 'shares', tokenHash), {
      ...shareRecord,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Copy active chunks under /shares/{tokenHash}/chunks for controlled access
    const srcChunks = await getDocs(
      query(
        collection(db, 'users', uid, 'files', opts.file.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    for (const cDoc of srcChunks.docs) {
      const data = cDoc.data() as { index: number; data: string };
      await setDoc(doc(db, 'shares', tokenHash, 'chunks', String(data.index)), {
        index: data.index,
        data: data.data,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    await logActivity('share', opts.file.name, opts.file.sizeBytes, opts.file.category);
    await addNotification(
      'share',
      'Secure Share Link Created',
      `Created a ${isOneTime ? 'one-time ' : ''}${opts.allowDownload ? 'view & download' : 'read-only'} share for "${opts.file.name}".`,
      opts.file.id,
    );

    const shareUrl = `${window.location.origin}/?share=${encodeURIComponent(token)}`;
    return { shareUrl, token, tokenHash, share: shareRecord };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function consumeOneTimeShare(share: FileShareRecord): Promise<void> {
  if (!share.isOneTime) return;
  const currentViews = typeof share.viewCount === 'number' ? share.viewCount : 0;
  try {
    await updateDoc(doc(db, 'shares', share.id), {
      viewCount: currentViews + 1,
      revoked: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Could not finalize one-time share consumption:', error);
  }
}

export async function revokeShare(tokenHash: string, filename: string): Promise<void> {
  const path = `shares/${tokenHash}`;
  try {
    await updateDoc(doc(db, 'shares', tokenHash), {
      revoked: true,
      updatedAt: serverTimestamp(),
    });
    await logActivity('revoke', filename);
    await addNotification('security', 'Share Access Revoked', `Access to "${filename}" share link has been revoked.`, '');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getShareByToken(
  token: string,
): Promise<{ share: FileShareRecord; tokenHash: string } | null> {
  const cleanToken = token.trim();
  if (!cleanToken) return null;
  const tokenHash = await sha256Hex(cleanToken);
  const path = `shares/${tokenHash}`;
  try {
    const snap = await getDoc(doc(db, 'shares', tokenHash));
    if (!snap.exists()) return null;
    return { share: snap.data() as FileShareRecord, tokenHash };
  } catch (error) {
    // Expected when share is revoked or expired under Master Gate
    console.warn('Share fetch blocked or missing:', path, error);
    return null;
  }
}

export async function loadSharedFileBytes(
  share: FileShareRecord,
  passphrase?: string,
): Promise<{ bytes: Uint8Array; integrityVerified: boolean }> {
  const path = `shares/${share.id}/chunks`;
  try {
    const q = query(collection(db, 'shares', share.id, 'chunks'), orderBy('index', 'asc'), limit(32));
    const snap = await getDocs(q);
    if (snap.empty) throw new Error('Shared file content is unavailable.');
    const ordered = snap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index)
      .map((d) => d.data);
    let bytes = reassembleBase64Chunks(ordered);
    if (share.isEncrypted) {
      if (!passphrase || !share.encryptionMeta) throw new Error('PASSPHRASE_REQUIRED');
      try {
        bytes = await decryptBytesAesGcm(bytes, passphrase.trim(), share.encryptionMeta);
      } catch {
        throw new Error('INVALID_PASSPHRASE');
      }
    }
    const computedHash = await sha256Hex(bytes);
    return { bytes, integrityVerified: computedHash === share.checksumSha256 };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'PASSPHRASE_REQUIRED' || error.message === 'INVALID_PASSPHRASE')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function logShareAccess(
  tokenHash: string,
  action: 'view' | 'download',
  viewerLabel: string,
): Promise<void> {
  const id = generateId('log');
  try {
    await setDoc(doc(db, 'shares', tokenHash, 'accessLogs', id), {
      id,
      action,
      viewerLabel: viewerLabel.slice(0, 254),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Share access log error:', error);
  }
}

export async function listShareAccessLogs(tokenHash: string) {
  const path = `shares/${tokenHash}/accessLogs`;
  try {
    const q = query(
      collection(db, 'shares', tokenHash, 'accessLogs'),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as { id: string; action: 'view' | 'download'; viewerLabel: string; createdAt?: Timestamp | null });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ------------------------------------------------------------------
// Search History & AI Assistant Chat History
// ------------------------------------------------------------------
export async function saveSearchHistory(
  searchQuery: string,
  mode: 'semantic' | 'keyword',
  resultCount: number,
): Promise<void> {
  const uid = requireUid();
  const id = generateId('srch');
  try {
    await setDoc(doc(db, 'users', uid, 'searchHistory', id), {
      id,
      ownerId: uid,
      query: searchQuery.trim().slice(0, MAX_QUERY_LEN),
      mode,
      resultCount: Math.max(0, resultCount),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Search history error:', error);
  }
}

export async function saveChatMessage(
  role: 'user' | 'assistant',
  content: string,
  matchedFileIds: string[] = [],
): Promise<void> {
  const uid = requireUid();
  const id = generateId('msg');
  const path = `users/${uid}/chatMessages/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'chatMessages', id), {
      id,
      ownerId: uid,
      role,
      content: content.slice(0, 8000),
      matchedFileIds: matchedFileIds.slice(0, 20),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearChatHistory(messageIds: string[]): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/chatMessages`;
  try {
    const batch = writeBatch(db);
    messageIds.slice(0, 150).forEach((id) => {
      batch.delete(doc(db, 'users', uid, 'chatMessages', id));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Re-export chunk size helper for analytics/UI display
export { CHUNK_RAW_BYTES };
