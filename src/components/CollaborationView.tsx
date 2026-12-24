import React, { useMemo, useState } from 'react';
import {
  Users,
  Plus,
  Trash2,
  MessageSquare,
  Send,
  FileText,
  Mail,
  Sparkles,
  ArrowUpRight,
  Loader2,
} from 'lucide-react';
import type {
  DocCommentRecord,
  FileIntelligenceRecord,
  VaultFileRecord,
  WorkspaceRecord,
} from '../lib/types';
import {
  addDocComment,
  createWorkspace,
  deleteDocComment,
  deleteWorkspace,
  updateWorkspace,
} from '../lib/platformService';
import { formatRelativeDate } from '../lib/validation';

interface CollaborationViewProps {
  files: VaultFileRecord[];
  intelligenceRecords: FileIntelligenceRecord[];
  workspaces: WorkspaceRecord[];
  comments: DocCommentRecord[];
  onWorkspaceCreated: (ws: WorkspaceRecord) => void;
  onWorkspaceUpdated: (id: string, updates: Partial<WorkspaceRecord>) => void;
  onWorkspaceDeleted: (id: string) => void;
  onCommentCreated: (c: DocCommentRecord) => void;
  onCommentDeleted: (id: string) => void;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const CollaborationView: React.FC<CollaborationViewProps> = ({
  files,
  intelligenceRecords,
  workspaces,
  comments,
  onWorkspaceCreated,
  onWorkspaceUpdated,
  onWorkspaceDeleted,
  onCommentCreated,
  onCommentDeleted,
  onSelectFileDetail,
  onToast,
}) => {
  const [selectedWsId, setSelectedWsId] = useState<string>(workspaces[0]?.id || '');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emailsInput, setEmailsInput] = useState('');
  const [creating, setCreating] = useState(false);

  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [attachFileId, setAttachFileId] = useState('');
  const [commentFileId, setCommentFileId] = useState('');
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const fileById = useMemo(() => new Map(activeFiles.map((f) => [f.id, f])), [activeFiles]);
  const intelByFile = useMemo(
    () => new Map(intelligenceRecords.map((r) => [r.fileId, r])),
    [intelligenceRecords],
  );

  const activeWorkspace = workspaces.find((w) => w.id === selectedWsId) || workspaces[0] || null;
  const workspaceComments = useMemo(
    () => (activeWorkspace ? comments.filter((c) => c.workspaceId === activeWorkspace.id) : []),
    [comments, activeWorkspace],
  );

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      const emails = emailsInput
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.includes('@'));
      const ws = await createWorkspace({
        name: name.trim(),
        description: description.trim(),
        memberEmails: emails,
        fileIds: [],
      });
      onWorkspaceCreated(ws);
      setSelectedWsId(ws.id);
      setName('');
      setDescription('');
      setEmailsInput('');
      onToast('Collaboration workspace created.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create workspace.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleAddMember = async () => {
    if (!activeWorkspace || !newMemberEmail.includes('@')) return;
    const next = Array.from(new Set([...activeWorkspace.memberEmails, newMemberEmail.trim().toLowerCase()]));
    try {
      await updateWorkspace(activeWorkspace.id, { memberEmails: next });
      onWorkspaceUpdated(activeWorkspace.id, { memberEmails: next });
      setNewMemberEmail('');
      onToast('Collaborator email added to workspace roster.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update members.', 'error');
    }
  };

  const handleAttachFile = async () => {
    if (!activeWorkspace || !attachFileId) return;
    const next = Array.from(new Set([...activeWorkspace.fileIds, attachFileId]));
    try {
      await updateWorkspace(activeWorkspace.id, { fileIds: next });
      onWorkspaceUpdated(activeWorkspace.id, { fileIds: next });
      setAttachFileId('');
      onToast('File attached to workspace.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to attach file.', 'error');
    }
  };

  const handleDeleteWorkspace = async (id: string) => {
    try {
      await deleteWorkspace(id);
      onWorkspaceDeleted(id);
      if (selectedWsId === id) setSelectedWsId('');
      onToast('Workspace removed.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete workspace.', 'error');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !commentText.trim()) return;
    const targetFile = commentFileId ? fileById.get(commentFileId) : undefined;
    setPostingComment(true);
    try {
      const c = await addDocComment({
        workspaceId: activeWorkspace.id,
        fileId: targetFile?.id || '',
        filename: targetFile?.name || 'Workspace Note',
        content: commentText.trim(),
      });
      onCommentCreated(c);
      setCommentText('');
      onToast('Annotation added.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to post comment.', 'error');
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (id: string) => {
    try {
      await deleteDocComment(id);
      onCommentDeleted(id);
      onToast('Comment deleted.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete comment.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <Users className="h-6 w-6 text-sky-400" />
          Collaboration Workspace
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Organize project workspaces, attach vault documents, view shared AI summaries, and record review annotations.
        </p>
      </div>

      {/* Create Workspace */}
      <form
        onSubmit={handleCreateWorkspace}
        className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] grid gap-3 md:grid-cols-12"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          placeholder="Workspace name (e.g. Q1 Audit)"
          className="md:col-span-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
        />
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={400}
          placeholder="Short workspace purpose..."
          className="md:col-span-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
        />
        <input
          type="text"
          value={emailsInput}
          onChange={(e) => setEmailsInput(e.target.value)}
          placeholder="Member emails (comma-separated)"
          className="md:col-span-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
        />
        <button
          type="submit"
          disabled={creating || !name.trim()}
          className="md:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
        >
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create
        </button>
      </form>

      {workspaces.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-700 dark:bg-[#0B122E]/60">
          <Users className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">No collaboration workspaces yet.</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Create your first workspace above to group files, collaborator rosters, and document notes.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Sidebar list */}
          <div className="lg:col-span-4 space-y-2">
            {workspaces.map((ws) => (
              <div
                key={ws.id}
                onClick={() => setSelectedWsId(ws.id)}
                className={`cursor-pointer rounded-2xl border p-4 transition ${
                  activeWorkspace?.id === ws.id
                    ? 'border-sky-500 bg-sky-500/10'
                    : 'border-slate-200 bg-white hover:border-sky-400/50 dark:border-slate-800 dark:bg-[#0B122E]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{ws.name}</h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                      {ws.description || 'Project workspace'}
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteWorkspace(ws.id);
                    }}
                    className="rounded-lg p-1 text-slate-400 hover:text-rose-400"
                    title="Delete workspace"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2 flex gap-3 text-[11px] text-slate-500">
                  <span>{ws.memberEmails.length} member(s)</span>
                  <span>{ws.fileIds.length} file(s)</span>
                </div>
              </div>
            ))}
          </div>

          {/* Active workspace panel */}
          {activeWorkspace && (
            <div className="lg:col-span-8 space-y-5">
              {/* Members & Files */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">{activeWorkspace.name}</h2>

                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5" /> Collaborator Roster
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-md bg-emerald-500/15 px-2 py-1 text-xs font-medium text-emerald-400">
                      Owner (You)
                    </span>
                    {activeWorkspace.memberEmails.map((email) => (
                      <span
                        key={email}
                        className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {email}
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2 max-w-md pt-1">
                    <input
                      type="email"
                      value={newMemberEmail}
                      onChange={(e) => setNewMemberEmail(e.target.value)}
                      placeholder="Add collaborator email..."
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
                    />
                    <button
                      onClick={handleAddMember}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 dark:bg-sky-600 dark:hover:bg-sky-500"
                    >
                      Add
                    </button>
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5" /> Attached Vault Files
                  </p>
                  <div className="flex gap-2 max-w-md">
                    <select
                      value={attachFileId}
                      onChange={(e) => setAttachFileId(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
                    >
                      <option value="">Select a file to attach...</option>
                      {activeFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={handleAttachFile}
                      className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400"
                    >
                      Attach
                    </button>
                  </div>
                  <div className="space-y-2 pt-2">
                    {activeWorkspace.fileIds.map((fid) => {
                      const file = fileById.get(fid);
                      const intel = intelByFile.get(fid);
                      if (!file) return null;
                      return (
                        <div
                          key={fid}
                          className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#070D24] flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between"
                        >
                          <div className="space-y-1 min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">{file.name}</p>
                            {(intel?.summary || file.aiSummary) && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 flex items-start gap-1">
                                <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-sky-400" />
                                {intel?.summary || file.aiSummary}
                              </p>
                            )}
                          </div>
                          <button
                            onClick={() => onSelectFileDetail(file)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:text-slate-200"
                          >
                            Open <ArrowUpRight className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Annotations & Comments */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-sky-400" />
                  Document Comments & Review Notes ({workspaceComments.length})
                </h3>
                <form onSubmit={handleAddComment} className="space-y-2">
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <select
                      value={commentFileId}
                      onChange={(e) => setCommentFileId(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white sm:w-52"
                    >
                      <option value="">General Workspace Note</option>
                      {activeWorkspace.fileIds
                        .map((id) => fileById.get(id))
                        .filter((f): f is VaultFileRecord => Boolean(f))
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                    </select>
                    <input
                      type="text"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      maxLength={2000}
                      placeholder="Write a review annotation or action item..."
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={postingComment || !commentText.trim()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" /> Post
                    </button>
                  </div>
                </form>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {workspaceComments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#070D24] flex items-start justify-between gap-2"
                    >
                      <div className="space-y-1 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">{c.authorEmail}</span>
                          <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-400">{c.filename}</span>
                          <span className="text-slate-400">{formatRelativeDate(c.createdAt)}</span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-200">{c.content}</p>
                      </div>
                      <button
                        onClick={() => handleDeleteComment(c.id)}
                        className="rounded p-1 text-slate-400 hover:text-rose-400"
                        title="Delete comment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
