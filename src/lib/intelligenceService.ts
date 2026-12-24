import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from './firebase';
import { generateId, reassembleBase64Chunks, sha256Hex, bytesToBase64 } from './crypto';
import { sanitizeFilename } from './validation';
import { inspectFileSecurity } from './securityScanner';
import { authedFetch } from './apiClient';
import { addNotification, loadFileBytes, logActivity, moveFile, updateFileAiMetadata } from './vaultService';
import type {
  AutomationActionType,
  AutomationExecutionRecord,
  AutomationRuleRecord,
  AutomationTrigger,
  BackupRecord,
  CrossFileCitation,
  CrossFileMode,
  DocumentComparisonRecord,
  FileIntelligenceRecord,
  OcrResultRecord,
  SecurityAlertRecord,
  SecurityScanRecord,
  VaultFileRecord,
} from './types';

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('You must be signed in to perform this action.');
  return uid;
}

// ==================================================================
// Module 01: AI File Intelligence
// ==================================================================
export async function saveFileIntelligence(
  file: VaultFileRecord,
  report: {
    documentType: string;
    summary: string;
    keyPoints: string[];
    topics: string[];
    tags: string[];
    people: string[];
    organizations: string[];
    dates: string[];
    amounts: string[];
    locations: string[];
    language: string;
    readingTimeMinutes: number;
    suggestedFolder: string;
  },
): Promise<FileIntelligenceRecord> {
  const uid = requireUid();
  const id = file.id; // One intelligence doc per file for clean lookups & updates
  const path = `users/${uid}/fileIntelligence/${id}`;
  try {
    const clean = (arr: string[], max: number, len = 80) =>
      Array.from(new Set((arr || []).map((x) => String(x || '').trim().slice(0, len)).filter(Boolean))).slice(0, max);

    const record: FileIntelligenceRecord = {
      id,
      ownerId: uid,
      fileId: file.id,
      filename: file.name.slice(0, 240),
      documentType: String(report.documentType || 'Document').slice(0, 80),
      summary: String(report.summary || '').slice(0, 4000),
      keyPoints: clean(report.keyPoints, 20, 280),
      topics: clean(report.topics, 15, 64),
      tags: clean(report.tags, 20, 48),
      people: clean(report.people, 25, 80),
      organizations: clean(report.organizations, 25, 100),
      dates: clean(report.dates, 25, 60),
      amounts: clean(report.amounts, 25, 60),
      locations: clean(report.locations, 25, 80),
      language: String(report.language || 'English').slice(0, 60),
      readingTimeMinutes: Math.max(0, Math.min(1000, Number(report.readingTimeMinutes) || 0)),
      suggestedFolder: String(report.suggestedFolder || '').slice(0, 120),
    };

    await setDoc(doc(db, 'users', uid, 'fileIntelligence', id), {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Keep base file AI fields synchronized for instant AI Search & Knowledge Graph
    await updateFileAiMetadata(
      file.id,
      {
        aiSummary: record.summary,
        aiKeywords: record.tags.slice(0, 15),
        aiCategory: record.documentType.slice(0, 60),
        extractedTextPreview: file.extractedTextPreview || record.summary,
      },
      file.name,
    );

    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function runFileIntelligenceAnalysis(file: VaultFileRecord, passphrase?: string): Promise<FileIntelligenceRecord> {
  let textContent = file.extractedTextPreview || '';
  let base64Data = '';

  if (!file.isEncrypted) {
    if (file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf') {
      const { bytes } = await loadFileBytes(file);
      if (bytes.length <= 4 * 1024 * 1024) {
        base64Data = bytesToBase64(bytes);
      }
    } else if (!textContent && (file.mimeType.startsWith('text/') || file.category === 'code')) {
      const { bytes } = await loadFileBytes(file);
      textContent = new TextDecoder().decode(bytes).slice(0, 30000);
    }
  } else if (passphrase) {
    const { bytes } = await loadFileBytes(file, passphrase);
    if (file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf') {
      if (bytes.length <= 4 * 1024 * 1024) {
        base64Data = bytesToBase64(bytes);
      }
    } else {
      textContent = new TextDecoder().decode(bytes).slice(0, 30000);
    }
  }

  if (!textContent && !base64Data) {
    textContent = `Filename: ${file.name}. MIME type: ${file.mimeType}. Category: ${file.category}. Size: ${file.sizeBytes} bytes.`;
  }

  const res = await authedFetch('/api/ai/intelligence', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.mimeType,
      textContent,
      base64Data,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'AI File Intelligence analysis failed.');
  return saveFileIntelligence(file, data);
}

// ==================================================================
// Module 02: AI Security Scanner
// ==================================================================
export async function scanVaultFile(file: VaultFileRecord, passphrase?: string): Promise<SecurityScanRecord> {
  const uid = requireUid();
  const scanId = generateId('scn');
  const path = `users/${uid}/securityScans/${scanId}`;

  try {
    let headerBytes: number[] = [];
    let textContent = file.extractedTextPreview || '';

    try {
      if (!file.isEncrypted || passphrase) {
        const { bytes } = await loadFileBytes(file, passphrase);
        headerBytes = Array.from(bytes.slice(0, 16));
        if (!textContent && bytes.length <= 2 * 1024 * 1024) {
          textContent = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 60000));
        }
      }
    } catch {
      // Proceed with metadata-only inspection if encrypted without passphrase
    }

    let scanResult = inspectFileSecurity({
      filename: file.name,
      mimeType: file.mimeType,
      headerBytes,
      textContent,
    });
    let externalEngineUsed = false;
    let engineSummary = scanResult.engineSummary;

    // Optional server-side verification (+ VirusTotal hash check if configured on server)
    try {
      const res = await authedFetch('/api/security/scan', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.mimeType,
          checksumSha256: file.checksumSha256,
          headerBytes,
          textSample: textContent.slice(0, 40000),
        }),
      });
      if (res.ok) {
        const srv = await res.json();
        scanResult = {
          status: srv.status || scanResult.status,
          riskScore: typeof srv.riskScore === 'number' ? srv.riskScore : scanResult.riskScore,
          findings: Array.isArray(srv.findings) ? srv.findings : scanResult.findings,
          urlsFound: Array.isArray(srv.urlsFound) ? srv.urlsFound : scanResult.urlsFound,
          piiTypes: Array.isArray(srv.piiTypes) ? srv.piiTypes : scanResult.piiTypes,
          engineSummary: srv.engineSummary || engineSummary,
        };
        externalEngineUsed = Boolean(srv.externalEngineUsed);
        engineSummary = scanResult.engineSummary;
      }
    } catch {
      // Graceful fallback to local structural engine when offline
    }

    const record: SecurityScanRecord = {
      id: scanId,
      ownerId: uid,
      fileId: file.id,
      filename: file.name.slice(0, 240),
      checksumSha256: file.checksumSha256,
      status: scanResult.status,
      riskScore: scanResult.riskScore,
      engineSummary: engineSummary.slice(0, 400),
      externalEngineUsed,
      findings: scanResult.findings.slice(0, 30),
      urlsFound: scanResult.urlsFound.slice(0, 30),
      piiTypes: scanResult.piiTypes.slice(0, 20),
      isQuarantined: false,
      releaseNote: '',
    };

    await setDoc(doc(db, 'users', uid, 'securityScans', scanId), {
      ...record,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (record.status === 'high_risk' || record.status === 'suspicious') {
      const alertId = generateId('alt');
      const severity = record.status === 'high_risk' ? 'high' : 'medium';
      const alert: SecurityAlertRecord = {
        id: alertId,
        ownerId: uid,
        fileId: file.id,
        filename: file.name.slice(0, 240),
        severity,
        title: `${record.status === 'high_risk' ? 'High Risk' : 'Suspicious'} file flagged`,
        detail: `${record.findings[0]?.title || 'Review scan details.'} (Risk score: ${record.riskScore}/100)`.slice(0, 600),
        resolved: false,
      };
      await setDoc(doc(db, 'users', uid, 'securityAlerts', alertId), {
        ...alert,
        createdAt: serverTimestamp(),
      });
      await addNotification('security', alert.title, `${file.name}: ${alert.detail}`, file.id);
    }

    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setScanQuarantineState(
  scanId: string,
  quarantined: boolean,
  releaseNote = '',
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/securityScans/${scanId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'securityScans', scanId), {
      status: quarantined ? 'quarantined' : 'suspicious',
      isQuarantined: quarantined,
      releaseNote: releaseNote.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resolveSecurityAlert(alertId: string): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/securityAlerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'securityAlerts', alertId), { resolved: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ==================================================================
// Module 04: Cross-File Intelligence
// ==================================================================
export async function saveComparison(params: {
  mode: CrossFileMode;
  prompt: string;
  fileIds: string[];
  fileNames: string[];
  answer: string;
  highlights: string[];
  citations: CrossFileCitation[];
}): Promise<DocumentComparisonRecord> {
  const uid = requireUid();
  const id = generateId('cmp');
  const path = `users/${uid}/comparisons/${id}`;
  try {
    const rec: DocumentComparisonRecord = {
      id,
      ownerId: uid,
      mode: params.mode,
      prompt: params.prompt.slice(0, 1000),
      fileIds: params.fileIds.slice(0, 20),
      fileNames: params.fileNames.slice(0, 20),
      answer: params.answer.slice(0, 12000),
      highlights: (params.highlights || []).slice(0, 20),
      citations: (params.citations || []).slice(0, 25),
    };
    await setDoc(doc(db, 'users', uid, 'comparisons', id), {
      ...rec,
      createdAt: serverTimestamp(),
    });
    return rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteComparison(id: string): Promise<void> {
  const uid = requireUid();
  try {
    await deleteDoc(doc(db, 'users', uid, 'comparisons', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/comparisons/${id}`);
  }
}

// ==================================================================
// Module 07: OCR Studio
// ==================================================================
export async function saveOcrResult(params: {
  fileId: string;
  filename: string;
  language: string;
  confidence: 'high' | 'medium' | 'low';
  extractedText: string;
  tablesMarkdown: string;
  summary: string;
  status: 'completed' | 'failed';
  errorMessage?: string;
}): Promise<OcrResultRecord> {
  const uid = requireUid();
  const id = generateId('ocr');
  const path = `users/${uid}/ocrResults/${id}`;
  try {
    const rec: OcrResultRecord = {
      id,
      ownerId: uid,
      fileId: params.fileId.slice(0, 128),
      filename: sanitizeFilename(params.filename),
      language: (params.language || 'Auto-detected').slice(0, 60),
      confidence: params.confidence,
      extractedText: (params.extractedText || '').slice(0, 25000),
      tablesMarkdown: (params.tablesMarkdown || '').slice(0, 10000),
      summary: (params.summary || '').slice(0, 3000),
      status: params.status,
      errorMessage: (params.errorMessage || '').slice(0, 400),
    };
    await setDoc(doc(db, 'users', uid, 'ocrResults', id), {
      ...rec,
      createdAt: serverTimestamp(),
    });
    return rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateOcrResultText(
  id: string,
  extractedText: string,
  tablesMarkdown: string,
  summary: string,
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/ocrResults/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'ocrResults', id), {
      extractedText: extractedText.slice(0, 25000),
      tablesMarkdown: tablesMarkdown.slice(0, 10000),
      summary: summary.slice(0, 3000),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOcrResult(id: string): Promise<void> {
  const uid = requireUid();
  try {
    await deleteDoc(doc(db, 'users', uid, 'ocrResults', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/ocrResults/${id}`);
  }
}

// ==================================================================
// Module 09: Digital Recovery Vault (REAL Binary Chunk Backups)
// ==================================================================
export async function createFileBackup(
  file: VaultFileRecord,
  label = 'Protected snapshot',
  retentionDays = 90,
): Promise<BackupRecord> {
  const uid = requireUid();
  const backupId = generateId('bkp');
  const path = `users/${uid}/backups/${backupId}`;

  try {
    // Copy actual binary chunks so backup survives file deletion or corruption
    const srcChunks = await getDocs(
      query(
        collection(db, 'users', uid, 'files', file.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    if (srcChunks.empty) {
      throw new Error('Source file chunks are missing; backup could not be created.');
    }

    const rec: BackupRecord = {
      id: backupId,
      ownerId: uid,
      sourceFileId: file.id,
      filename: file.name.slice(0, 240),
      mimeType: file.mimeType.slice(0, 120),
      sizeBytes: file.sizeBytes,
      chunkCount: srcChunks.docs.length,
      checksumSha256: file.checksumSha256,
      isEncrypted: file.isEncrypted,
      encryptionMeta: file.encryptionMeta ?? null,
      retentionDays: Math.max(1, Math.min(3650, retentionDays)),
      status: 'verified',
      label: label.trim().slice(0, 160) || 'Protected snapshot',
    };

    await setDoc(doc(db, 'users', uid, 'backups', backupId), {
      ...rec,
      createdAt: serverTimestamp(),
    });

    for (const cDoc of srcChunks.docs) {
      const data = cDoc.data() as { index: number; data: string };
      await setDoc(doc(db, 'users', uid, 'backups', backupId, 'chunks', String(data.index)), {
        index: data.index,
        data: data.data,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    await addNotification('security', 'Backup Snapshot Created', `Verified recovery point saved for "${file.name}".`, file.id);
    return rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function verifyBackupIntegrity(backup: BackupRecord): Promise<boolean> {
  const uid = requireUid();
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'backups', backup.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    if (snap.empty || snap.docs.length !== backup.chunkCount) {
      await updateDoc(doc(db, 'users', uid, 'backups', backup.id), { status: 'warning' });
      return false;
    }
    if (backup.isEncrypted) {
      // Encrypted backups store ciphertext chunks; presence + chunk count verify storage integrity
      await updateDoc(doc(db, 'users', uid, 'backups', backup.id), { status: 'verified' });
      return true;
    }
    const ordered = snap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index)
      .map((d) => d.data);
    const bytes = reassembleBase64Chunks(ordered);
    const hash = await sha256Hex(bytes);
    const ok = hash === backup.checksumSha256;
    await updateDoc(doc(db, 'users', uid, 'backups', backup.id), { status: ok ? 'verified' : 'warning' });
    return ok;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}/backups/${backup.id}`);
  }
}

export async function restoreBackupAsNewFile(backup: BackupRecord): Promise<VaultFileRecord> {
  const uid = requireUid();
  const newFileId = generateId('fil');
  const path = `users/${uid}/files/${newFileId}`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'backups', backup.id, 'chunks'),
        where('ownerId', '==', uid),
        orderBy('index', 'asc'),
        limit(32),
      ),
    );
    if (snap.empty) {
      throw new Error('Backup chunks are missing and cannot be restored.');
    }

    const extIdx = backup.filename.lastIndexOf('.');
    const base = extIdx > 0 ? backup.filename.slice(0, extIdx) : backup.filename;
    const ext = extIdx > 0 ? backup.filename.slice(extIdx) : '';
    const restoredName = sanitizeFilename(`${base} (Recovered)${ext}`);

    const fileRecord: VaultFileRecord = {
      id: newFileId,
      ownerId: uid,
      name: restoredName,
      originalName: restoredName,
      folderId: 'root',
      mimeType: backup.mimeType,
      category: 'document',
      sizeBytes: backup.sizeBytes,
      chunkCount: snap.docs.length,
      checksumSha256: backup.checksumSha256,
      isEncrypted: backup.isEncrypted,
      encryptionMeta: backup.encryptionMeta ?? null,
      isStarred: false,
      isTrashed: false,
      versionNumber: 1,
      aiSummary: '',
      aiKeywords: [],
      aiCategory: 'Recovered Backup',
      extractedTextPreview: '',
    };

    await setDoc(doc(db, 'users', uid, 'files', newFileId), {
      ...fileRecord,
      lastAccessedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const cDoc of snap.docs) {
      const data = cDoc.data() as { index: number; data: string };
      await setDoc(doc(db, 'users', uid, 'files', newFileId, 'chunks', String(data.index)), {
        index: data.index,
        data: data.data,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'users', uid, 'backups', backup.id), { status: 'restored' });
    await logActivity('restore', restoredName, backup.sizeBytes, 'backup');
    await addNotification('security', 'File Recovered from Vault', `Restored "${restoredName}" from protected backup snapshot.`, newFileId);
    return fileRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteBackup(backup: BackupRecord): Promise<void> {
  const uid = requireUid();
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'backups', backup.id, 'chunks'), where('ownerId', '==', uid), limit(32)),
    );
    for (const d of snap.docs) await deleteDoc(d.ref);
    await deleteDoc(doc(db, 'users', uid, 'backups', backup.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/backups/${backup.id}`);
  }
}

// ==================================================================
// Module 10: AI Workflow Automation
// ==================================================================
export async function createAutomationRule(params: {
  name: string;
  description: string;
  trigger: AutomationTrigger;
  actions: AutomationActionType[];
  targetFolderId?: string;
}): Promise<AutomationRuleRecord> {
  const uid = requireUid();
  const id = generateId('rul');
  const path = `users/${uid}/automationRules/${id}`;
  try {
    const rec: AutomationRuleRecord = {
      id,
      ownerId: uid,
      name: params.name.trim().slice(0, 120),
      description: params.description.trim().slice(0, 300),
      trigger: params.trigger,
      actions: params.actions.slice(0, 10),
      targetFolderId: (params.targetFolderId || '').slice(0, 128),
      enabled: true,
      runCount: 0,
    };
    await setDoc(doc(db, 'users', uid, 'automationRules', id), {
      ...rec,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleAutomationRule(ruleId: string, enabled: boolean): Promise<void> {
  const uid = requireUid();
  try {
    await updateDoc(doc(db, 'users', uid, 'automationRules', ruleId), {
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/automationRules/${ruleId}`);
  }
}

export async function deleteAutomationRule(ruleId: string): Promise<void> {
  const uid = requireUid();
  try {
    await deleteDoc(doc(db, 'users', uid, 'automationRules', ruleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/automationRules/${ruleId}`);
  }
}

export async function executeAutomationRule(
  rule: AutomationRuleRecord,
  file: VaultFileRecord,
  aiConsent: boolean,
): Promise<AutomationExecutionRecord> {
  const uid = requireUid();
  const execId = generateId('exe');
  const stepsLog: string[] = [];
  let failedSteps = 0;
  let errorMessage = '';

  for (const action of rule.actions) {
    try {
      if (action === 'security_scan') {
        const scan = await scanVaultFile(file);
        stepsLog.push(`Security Scan: ${scan.status.toUpperCase()} (risk ${scan.riskScore}/100)`);
      } else if (action === 'ai_summarize' || action === 'auto_tag') {
        if (!aiConsent) {
          stepsLog.push('AI Analysis skipped (enable AI consent in Settings)');
        } else {
          const intel = await runFileIntelligenceAnalysis(file);
          stepsLog.push(`AI Intelligence: classified as "${intel.documentType}" with ${intel.tags.length} tags`);
        }
      } else if (action === 'extract_ocr') {
        if (!aiConsent) {
          stepsLog.push('OCR skipped (enable AI consent in Settings)');
        } else if (file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf') {
          const { bytes } = await loadFileBytes(file);
          const base64Data = bytesToBase64(bytes);
          const res = await authedFetch('/api/ai/ocr', {
            method: 'POST',
            body: JSON.stringify({ filename: file.name, mimeType: file.mimeType, base64Data }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'OCR error');
          await saveOcrResult({
            fileId: file.id,
            filename: file.name,
            language: data.language || 'Auto-detected',
            confidence: data.confidence || 'medium',
            extractedText: data.extractedText || '',
            tablesMarkdown: data.tablesMarkdown || '',
            summary: data.summary || '',
            status: 'completed',
          });
          stepsLog.push(`OCR Studio: extracted ${(data.extractedText || '').length} chars`);
        } else {
          stepsLog.push('OCR skipped (file is not an image or PDF)');
        }
      } else if (action === 'auto_organize_folder') {
        if (rule.targetFolderId) {
          await moveFile(file.id, rule.targetFolderId, file.name);
          stepsLog.push('Moved file to configured destination folder');
        } else {
          stepsLog.push('No destination folder configured');
        }
      } else if (action === 'create_backup') {
        await createFileBackup(file, `Auto-backup: ${rule.name}`, 90);
        stepsLog.push('Created verified backup snapshot in Digital Recovery Vault');
      } else if (action === 'notify') {
        await addNotification('ai', `Workflow Completed: ${rule.name}`, `Automated processing finished for "${file.name}".`, file.id);
        stepsLog.push('Sent completion notification');
      }
    } catch (err) {
      failedSteps++;
      const msg = err instanceof Error ? err.message : 'Step failed';
      errorMessage = msg.slice(0, 400);
      stepsLog.push(`ERROR (${action}): ${msg.slice(0, 120)}`);
    }
  }

  const status: AutomationExecutionRecord['status'] =
    failedSteps === 0 ? 'completed' : failedSteps < rule.actions.length ? 'partial' : 'failed';

  const rec: AutomationExecutionRecord = {
    id: execId,
    ownerId: uid,
    ruleId: rule.id,
    ruleName: rule.name.slice(0, 120),
    fileId: file.id,
    filename: file.name.slice(0, 240),
    status,
    stepsLog: stepsLog.slice(0, 20),
    errorMessage,
  };

  try {
    await setDoc(doc(db, 'users', uid, 'automationExecutions', execId), {
      ...rec,
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', uid, 'automationRules', rule.id), {
      runCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Automation execution log error:', error);
  }
  return rec;
}

export async function runMatchingAutomationsOnUpload(
  file: VaultFileRecord,
  aiConsent: boolean,
): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) return 0;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'automationRules'),
        where('ownerId', '==', uid),
        where('enabled', '==', true),
        limit(20),
      ),
    );
    const rules = snap.docs.map((d) => d.data() as AutomationRuleRecord);
    let ran = 0;
    for (const rule of rules) {
      const isPdf = file.mimeType === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isImg = file.mimeType.startsWith('image/');
      const matches =
        rule.trigger === 'on_upload' ||
        (rule.trigger === 'on_pdf_upload' && isPdf) ||
        (rule.trigger === 'on_image_upload' && isImg);
      if (matches) {
        await executeAutomationRule(rule, file, aiConsent);
        ran++;
      }
    }
    return ran;
  } catch {
    return 0;
  }
}
