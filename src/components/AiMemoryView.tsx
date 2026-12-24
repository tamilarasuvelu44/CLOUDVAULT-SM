import React, { useMemo, useState } from 'react';
import {
  BrainCircuit,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Edit3,
  Check,
  X,
  RotateCcw,
  AlertCircle,
  FileText,
  Tag,
  CheckCircle2,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import type { AiMemoryRecord, FileIntelligenceRecord, VaultFileRecord } from '../lib/types';
import { createAiMemory, deleteAiMemory, updateAiMemory } from '../lib/platformService';
import { formatRelativeDate } from '../lib/validation';

interface AiMemoryViewProps {
  files: VaultFileRecord[];
  intelligenceRecords: FileIntelligenceRecord[];
  memories: AiMemoryRecord[];
  onMemoryCreated: (record: AiMemoryRecord) => void;
  onMemoryUpdated: (id: string, updates: Partial<AiMemoryRecord>) => void;
  onMemoryDeleted: (id: string) => void;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AiMemoryView: React.FC<AiMemoryViewProps> = ({
  files,
  intelligenceRecords,
  memories,
  onMemoryCreated,
  onMemoryUpdated,
  onMemoryDeleted,
  onSelectFileDetail,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [topicFilter, setTopicFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'outdated'>('all');

  const [newFact, setNewFact] = useState('');
  const [newTopic, setNewTopic] = useState('General');
  const [newSourceFileId, setNewSourceFileId] = useState('');
  const [newConfidence, setNewConfidence] = useState<'high' | 'medium' | 'low'>('high');
  const [saving, setSaving] = useState(false);
  const [extracting, setExtracting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFact, setEditFact] = useState('');
  const [editTopic, setEditTopic] = useState('');

  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const fileById = useMemo(() => new Map(activeFiles.map((f) => [f.id, f])), [activeFiles]);

  const topics = useMemo(() => {
    const set = new Set<string>();
    memories.forEach((m) => {
      if (m.topic) set.add(m.topic);
    });
    return Array.from(set).sort();
  }, [memories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (topicFilter !== 'all' && m.topic !== topicFilter) return false;
      if (!q) return true;
      return (
        m.fact.toLowerCase().includes(q) ||
        m.topic.toLowerCase().includes(q) ||
        m.sourceFilename.toLowerCase().includes(q)
      );
    });
  }, [memories, search, topicFilter, statusFilter]);

  const stats = useMemo(
    () => ({
      total: memories.length,
      active: memories.filter((m) => m.status === 'active').length,
      outdated: memories.filter((m) => m.status === 'outdated').length,
      topics: topics.length,
    }),
    [memories, topics],
  );

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFact.trim()) return;
    setSaving(true);
    try {
      const source = newSourceFileId ? fileById.get(newSourceFileId) : undefined;
      const rec = await createAiMemory({
        fact: newFact,
        topic: newTopic,
        sourceFileId: source?.id || '',
        sourceFilename: source?.name || '',
        confidence: newConfidence,
      });
      onMemoryCreated(rec);
      setNewFact('');
      setNewSourceFileId('');
      onToast('Saved fact to AI Memory.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save memory fact.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExtractFromIntelligence = async () => {
    if (intelligenceRecords.length === 0) {
      onToast('Run AI File Intelligence on a document first to extract facts.', 'info');
      return;
    }
    setExtracting(true);
    try {
      const existingFacts = new Set(memories.map((m) => m.fact.trim().toLowerCase()));
      let created = 0;
      for (const report of intelligenceRecords) {
        if (!fileById.has(report.fileId)) continue;
        const primaryTopic = report.topics[0] || report.documentType || 'General';
        for (const kp of report.keyPoints.slice(0, 3)) {
          const clean = kp.trim();
          if (!clean || existingFacts.has(clean.toLowerCase())) continue;
          const rec = await createAiMemory({
            fact: clean,
            topic: primaryTopic.slice(0, 64),
            sourceFileId: report.fileId,
            sourceFilename: report.filename,
            confidence: 'medium',
          });
          onMemoryCreated(rec);
          existingFacts.add(clean.toLowerCase());
          created += 1;
          if (created >= 12) break;
        }
        if (created >= 12) break;
      }
      if (created > 0) {
        onToast(`Imported ${created} fact${created === 1 ? '' : 's'} from File Intelligence reports.`, 'success');
      } else {
        onToast('All current key points are already saved in AI Memory.', 'info');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to import intelligence facts.', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const startEdit = (m: AiMemoryRecord) => {
    setEditingId(m.id);
    setEditFact(m.fact);
    setEditTopic(m.topic);
  };

  const saveEdit = async (id: string) => {
    if (!editFact.trim()) return;
    try {
      await updateAiMemory(id, { fact: editFact.trim(), topic: editTopic.trim() || 'General' });
      onMemoryUpdated(id, { fact: editFact.trim(), topic: editTopic.trim() || 'General' });
      setEditingId(null);
      onToast('Memory fact updated.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update fact.', 'error');
    }
  };

  const toggleStatus = async (m: AiMemoryRecord) => {
    const next = m.status === 'active' ? 'outdated' : 'active';
    try {
      await updateAiMemory(m.id, { status: next });
      onMemoryUpdated(m.id, { status: next });
      onToast(next === 'outdated' ? 'Marked as outdated.' : 'Restored as active knowledge.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to change status.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAiMemory(id);
      onMemoryDeleted(id);
      onToast('Memory fact permanently deleted.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete fact.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <BrainCircuit className="h-6 w-6 text-sky-400" />
            AI Memory
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Persistent, user-controlled knowledge facts extracted from your documents with source links.
          </p>
        </div>
        <button
          onClick={handleExtractFromIntelligence}
          disabled={extracting}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-400 disabled:opacity-50"
        >
          {extracting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Import from Intelligence
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Total Facts', value: stats.total, tone: 'text-sky-400' },
          { label: 'Active Knowledge', value: stats.active, tone: 'text-emerald-400' },
          { label: 'Outdated', value: stats.outdated, tone: 'text-amber-400' },
          { label: 'Topics Indexed', value: stats.topics, tone: 'text-indigo-400' },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]"
          >
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {item.label}
            </p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${item.tone}`}>{item.value}</p>
          </div>
        ))}
      </div>

      {/* Add Fact Form */}
      <form
        onSubmit={handleAddMemory}
        className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]"
      >
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Plus className="h-4 w-4 text-sky-400" />
          Store New Knowledge Fact
        </div>
        <div className="grid gap-3 md:grid-cols-12">
          <textarea
            value={newFact}
            onChange={(e) => setNewFact(e.target.value)}
            maxLength={1200}
            rows={2}
            placeholder="Record an important decision, deadline, renewal date, key figure, or project rule..."
            className="md:col-span-6 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
          />
          <input
            type="text"
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            maxLength={64}
            placeholder="Topic (e.g. Finance, Legal)"
            className="md:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
          />
          <select
            value={newSourceFileId}
            onChange={(e) => setNewSourceFileId(e.target.value)}
            className="md:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
          >
            <option value="">No source file</option>
            {activeFiles.slice(0, 60).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <div className="md:col-span-2 flex gap-2">
            <select
              value={newConfidence}
              onChange={(e) => setNewConfidence(e.target.value as 'high' | 'medium' | 'low')}
              className="w-1/2 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2.5 text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <button
              type="submit"
              disabled={saving || !newFact.trim()}
              className="w-1/2 inline-flex items-center justify-center rounded-xl bg-blue-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
            </button>
          </div>
        </div>
      </form>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search stored facts, topics, or source files..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-[#0B122E] dark:text-white"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={topicFilter}
            onChange={(e) => setTopicFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-[#0B122E] dark:text-slate-200"
          >
            <option value="all">All Topics</option>
            {topics.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'outdated')}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-[#0B122E] dark:text-slate-200"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="outdated">Outdated Only</option>
          </select>
        </div>
      </div>

      {/* Memory List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-700 dark:bg-[#0B122E]/60">
          <BrainCircuit className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
            No AI Memory facts match your current view.
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Add a fact above or click Import from Intelligence to seed memory from analyzed documents.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {filtered.map((m) => {
            const sourceFile = m.sourceFileId ? fileById.get(m.sourceFileId) : undefined;
            const sourceDeleted = Boolean(m.sourceFileId && !sourceFile);
            const isEditing = editingId === m.id;
            return (
              <div
                key={m.id}
                className={`rounded-2xl border p-4 transition ${
                  m.status === 'outdated'
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B122E]'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2.5">
                    <textarea
                      value={editFact}
                      onChange={(e) => setEditFact(e.target.value)}
                      rows={2}
                      maxLength={1200}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={editTopic}
                        onChange={(e) => setEditTopic(e.target.value)}
                        maxLength={64}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
                      />
                      <button
                        onClick={() => saveEdit(m.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        <Check className="h-3.5 w-3.5" /> Save
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      >
                        <X className="h-3.5 w-3.5" /> Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-2 min-w-0">
                      <p className={`text-sm leading-relaxed ${m.status === 'outdated' ? 'line-through text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-slate-100'}`}>
                        {m.fact}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-2 py-0.5 font-medium text-sky-600 dark:text-sky-300">
                          <Tag className="h-3 w-3" /> {m.topic}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                            m.status === 'active'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                              : 'bg-amber-500/10 text-amber-600 dark:text-amber-300'
                          }`}
                        >
                          {m.status === 'active' ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                          {m.status === 'active' ? 'Active' : 'Outdated'}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300 capitalize">
                          {m.confidence} confidence
                        </span>
                        {sourceFile ? (
                          <button
                            onClick={() => onSelectFileDetail(sourceFile)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-0.5 text-slate-600 hover:border-sky-400 hover:text-sky-400 dark:border-slate-700 dark:text-slate-300"
                          >
                            <FileText className="h-3 w-3" /> {sourceFile.name}
                          </button>
                        ) : sourceDeleted ? (
                          <span className="inline-flex items-center gap-1 text-amber-500">
                            <ShieldAlert className="h-3 w-3" /> Source removed ({m.sourceFilename || 'deleted'})
                          </span>
                        ) : null}
                        {m.updatedAt && (
                          <span className="text-slate-400">{formatRelativeDate(m.updatedAt)}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => startEdit(m)}
                        title="Edit fact"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-sky-400 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => toggleStatus(m)}
                        title={m.status === 'active' ? 'Mark outdated' : 'Mark active'}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-amber-400 dark:hover:bg-slate-800"
                      >
                        <RotateCcw className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(m.id)}
                        title="Delete fact"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-400 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
