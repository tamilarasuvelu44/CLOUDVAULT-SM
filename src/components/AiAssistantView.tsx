import { useEffect, useRef, useState } from 'react';
import { Send, Trash2, Sparkles, Loader2, ShieldCheck, ArrowUpRight, CheckCircle2, X } from 'lucide-react';
import type {
  ChatMessageRecord,
  FileIntelligenceRecord,
  FileShareRecord,
  FolderRecord,
  SecurityScanRecord,
  UserProfile,
  VaultFileRecord,
} from '../lib/types';
import {
  clearChatHistory,
  moveFile,
  saveChatMessage,
  setFileTrashed,
  toggleStarFile,
} from '../lib/vaultService';
import { createFileBackup } from '../lib/intelligenceService';
import { authedFetch } from '../lib/apiClient';
import { FileTypeIcon } from './FileTypeIcon';

interface ProposedAction {
  type: 'star' | 'trash' | 'backup' | 'move';
  fileId: string;
  targetFolderName?: string;
  reason: string;
}

interface AiAssistantViewProps {
  profile: UserProfile;
  files: VaultFileRecord[];
  folders: FolderRecord[];
  shares: FileShareRecord[];
  scans?: SecurityScanRecord[];
  intelligenceRecords?: FileIntelligenceRecord[];
  messages: ChatMessageRecord[];
  onGrantAiConsent: () => Promise<void>;
  onSelectFile: (file: VaultFileRecord) => void;
  onNotify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
  onRefresh: () => void;
}

const PROMPTS = [
  'How much storage have I used & any optimization tips?',
  'Which files were flagged by the Security Scanner?',
  'Which people or organizations connect across my documents?',
  'Compare my latest uploaded documents briefly',
];

export function AiAssistantView({
  profile,
  files,
  folders,
  shares,
  scans = [],
  intelligenceRecords = [],
  messages,
  onGrantAiConsent,
  onSelectFile,
  onNotify,
  onRefresh,
}: AiAssistantViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingAction, setPendingAction] = useState<ProposedAction | null>(null);
  const [executingAction, setExecutingAction] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeFiles = files.filter((f) => !f.isTrashed);
  const fileMap = new Map(activeFiles.map((f) => [f.id, f]));
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  async function sendPrompt(text: string) {
    const clean = text.trim();
    if (!clean || sending) return;
    if (!profile.aiConsent) {
      await onGrantAiConsent();
    }
    setInput('');
    setSending(true);
    try {
      await saveChatMessage('user', clean, []);

      const catalog = activeFiles.slice(0, 120).map((f) => ({
        id: f.id,
        name: f.name,
        category: f.category,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        folderName: folderMap.get(f.folderId) || 'My Files',
        isStarred: f.isStarred,
        isEncrypted: f.isEncrypted,
        aiSummary: f.aiSummary,
        aiKeywords: f.aiKeywords,
        aiCategory: f.aiCategory,
        extractedTextPreview: f.extractedTextPreview.slice(0, 1000),
        createdAt: f.createdAt?.toDate?.()?.toISOString?.() || '',
      }));

      const res = await authedFetch('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({
          message: clean,
          files: catalog,
          securitySummary: scans.slice(0, 30).map((s) => ({
            fileId: s.fileId,
            filename: s.filename,
            status: s.status,
            riskScore: s.riskScore,
          })),
          knowledgeSummary: intelligenceRecords.slice(0, 30).map((k) => ({
            fileId: k.fileId,
            documentType: k.documentType,
            topics: k.topics.slice(0, 6),
            people: k.people.slice(0, 6),
            organizations: k.organizations.slice(0, 6),
          })),
          storage: {
            usedBytes: profile.usedStorageBytes,
            quotaBytes: profile.storageQuotaBytes,
            fileCount: activeFiles.length,
            folderCount: folders.filter((f) => !f.isTrashed).length,
            encryptedCount: activeFiles.filter((f) => f.isEncrypted).length,
            sharedCount: shares.filter((s) => !s.revoked).length,
          },
          history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Assistant response failed');

      if (data.proposedAction && fileMap.has(data.proposedAction.fileId)) {
        setPendingAction(data.proposedAction as ProposedAction);
      } else {
        setPendingAction(null);
      }

      await saveChatMessage(
        'assistant',
        data.reply || 'I checked your vault and did not find matching details.',
        Array.isArray(data.matchedFileIds) ? data.matchedFileIds : [],
      );
      onRefresh();
    } catch (err) {
      onNotify('error', 'Assistant Error', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setSending(false);
    }
  }

  async function handleClear() {
    if (messages.length === 0) return;
    try {
      await clearChatHistory(messages.map((m) => m.id));
      setPendingAction(null);
      onNotify('success', 'Conversation Cleared', 'Chat history was removed from your vault.');
      onRefresh();
    } catch (err) {
      onNotify('error', 'Clear Failed', err instanceof Error ? err.message : '');
    }
  }

  async function handleConfirmProposedAction() {
    if (!pendingAction) return;
    const targetFile = fileMap.get(pendingAction.fileId);
    if (!targetFile) {
      setPendingAction(null);
      return;
    }
    setExecutingAction(true);
    try {
      if (pendingAction.type === 'star') {
        await toggleStarFile(targetFile.id, true);
        onNotify('success', 'File Starred', `"${targetFile.name}" added to Starred.`);
      } else if (pendingAction.type === 'trash') {
        await setFileTrashed(targetFile, true);
        onNotify('success', 'Moved to Trash', `"${targetFile.name}" moved to Trash.`);
      } else if (pendingAction.type === 'backup') {
        await createFileBackup(targetFile, 'Assistant-confirmed snapshot', 90);
        onNotify('success', 'Backup Created', `Saved recovery snapshot for "${targetFile.name}".`);
      } else if (pendingAction.type === 'move') {
        const dest = folders.find(
          (fld) =>
            !fld.isTrashed &&
            pendingAction.targetFolderName &&
            fld.name.toLowerCase() === pendingAction.targetFolderName.toLowerCase(),
        );
        if (!dest) {
          throw new Error(`Folder "${pendingAction.targetFolderName || ''}" does not exist yet.`);
        }
        await moveFile(targetFile.id, dest.id, targetFile.name);
        onNotify('success', 'File Moved', `"${targetFile.name}" moved to "${dest.name}".`);
      }
      setPendingAction(null);
      onRefresh();
    } catch (err) {
      onNotify('error', 'Action Failed', err instanceof Error ? err.message : 'Unable to execute action.');
    } finally {
      setExecutingAction(false);
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-8.5rem)] min-h-[480px] max-w-4xl">
      <div className="flex items-start justify-between gap-4 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            AI Vault Assistant
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Ask questions about your own files, summaries, organization, and storage quota.
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => void handleClear()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Chat
          </button>
        )}
      </div>

      {!profile.aiConsent && (
        <div className="mb-4 rounded-xl border border-amber-300/60 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            The assistant only accesses your authenticated file metadata with zero server retention (`store: false`).
          </p>
          <button
            type="button"
            onClick={() => void onGrantAiConsent()}
            className="px-3.5 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Allow Assistant
          </button>
        </div>
      )}

      {/* Messages Container */}
      <div className="flex-1 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-blue-600/10 dark:bg-sky-400/15 flex items-center justify-center text-blue-600 dark:text-sky-400">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="max-w-md">
              <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                How can I help with your vault?
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Every response is grounded strictly in your private files and live storage statistics.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-xl">
              {PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => void sendPrompt(p)}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070D24] hover:border-blue-400 dark:hover:border-sky-500/60 px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer flex items-center justify-between gap-2"
                >
                  <span>{p}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-2.5 ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-[#070D24] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                  {msg.role === 'assistant' && msg.matchedFileIds && msg.matchedFileIds.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
                      {msg.matchedFileIds.map((id) => {
                        const f = fileMap.get(id);
                        if (!f) return null;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => onSelectFile(f)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0D1633] border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                          >
                            <FileTypeIcon category={f.category} className="w-3.5 h-3.5" />
                            <span className="truncate max-w-[180px]">{f.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl bg-slate-100 dark:bg-[#070D24] border border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                  Searching your vault...
                </div>
              </div>
            )}
            {pendingAction && fileMap.get(pendingAction.fileId) && (
              <div className="rounded-xl border border-sky-400/50 bg-sky-50/70 dark:bg-sky-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <p className="font-semibold text-sky-900 dark:text-sky-200">
                    Confirm action: <span className="uppercase">{pendingAction.type}</span> &ldquo;{fileMap.get(pendingAction.fileId)!.name}&rdquo;
                    {pendingAction.type === 'move' && pendingAction.targetFolderName ? ` → ${pendingAction.targetFolderName}` : ''}
                  </p>
                  <p className="text-sky-800/80 dark:text-sky-300/80">{pendingAction.reason}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={executingAction}
                    onClick={() => void handleConfirmProposedAction()}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {executingAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    Confirm
                  </button>
                  <button
                    type="button"
                    disabled={executingAction}
                    onClick={() => setPendingAction(null)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Dismiss
                  </button>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendPrompt(input);
        }}
        className="mt-3 flex gap-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask CLOUDVAULT SM about your files..."
          className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B122E] px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <Send className="w-4 h-4" />
          Send
        </button>
      </form>
    </div>
  );
}
