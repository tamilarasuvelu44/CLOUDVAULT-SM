import React, { useMemo, useState } from 'react';
import {
  Radar,
  Search,
  Sparkles,
  FileText,
  BrainCircuit,
  ScanText,
  Brain,
  Loader2,
  Globe2,
  ArrowUpRight,
  Lock,
} from 'lucide-react';
import type {
  AiMemoryRecord,
  FileIntelligenceRecord,
  OcrResultRecord,
  VaultFileRecord,
} from '../lib/types';
import { authedFetch } from '../lib/apiClient';
import { formatBytes } from '../lib/validation';

type SourceFilter = 'all' | 'file' | 'intelligence' | 'ocr' | 'memory';

interface SearchIndexItem {
  id: string;
  sourceType: Exclude<SourceFilter, 'all'>;
  title: string;
  snippet: string;
  tags: string[];
  fileId?: string;
}

interface UniversalSearchViewProps {
  files: VaultFileRecord[];
  intelligenceRecords: FileIntelligenceRecord[];
  ocrResults: OcrResultRecord[];
  memories: AiMemoryRecord[];
  aiConsent: boolean;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onNavigateSection: (section: 'ai-memory' | 'ocr-studio' | 'file-intelligence') => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const UniversalSearchView: React.FC<UniversalSearchViewProps> = ({
  files,
  intelligenceRecords,
  ocrResults,
  memories,
  aiConsent,
  onSelectFileDetail,
  onNavigateSection,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [searchingAi, setSearchingAi] = useState(false);
  const [aiSummary, setAiSummary] = useState('');
  const [aiMatches, setAiMatches] = useState<string[]>([]);
  const [aiReasons, setAiReasons] = useState<Record<string, string>>({});

  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const fileById = useMemo(() => new Map(activeFiles.map((f) => [f.id, f])), [activeFiles]);

  const indexItems = useMemo<SearchIndexItem[]>(() => {
    const list: SearchIndexItem[] = [];
    for (const f of activeFiles) {
      list.push({
        id: `file:${f.id}`,
        sourceType: 'file',
        title: f.name,
        snippet: `${f.aiSummary || f.extractedTextPreview || `${f.category} file (${formatBytes(f.sizeBytes)})`}`.slice(0, 600),
        tags: [...f.aiKeywords, f.category, f.aiCategory].filter(Boolean),
        fileId: f.id,
      });
    }
    for (const r of intelligenceRecords) {
      list.push({
        id: `intel:${r.id}`,
        sourceType: 'intelligence',
        title: `${r.filename} — ${r.documentType}`,
        snippet: `${r.summary} ${r.people.join(', ')} ${r.organizations.join(', ')}`.slice(0, 600),
        tags: [...r.topics, ...r.tags],
        fileId: r.fileId,
      });
    }
    for (const o of ocrResults) {
      list.push({
        id: `ocr:${o.id}`,
        sourceType: 'ocr',
        title: `OCR: ${o.filename}`,
        snippet: `${o.extractedText || o.summary}`.slice(0, 600),
        tags: [o.language, 'OCR'],
        fileId: o.fileId,
      });
    }
    for (const m of memories) {
      if (m.status === 'outdated') continue;
      list.push({
        id: `mem:${m.id}`,
        sourceType: 'memory',
        title: `Memory: ${m.topic}`,
        snippet: m.fact.slice(0, 600),
        tags: [m.topic, m.sourceFilename].filter(Boolean),
        fileId: m.sourceFileId || undefined,
      });
    }
    return list;
  }, [activeFiles, intelligenceRecords, ocrResults, memories]);

  const itemById = useMemo(() => new Map(indexItems.map((it) => [it.id, it])), [indexItems]);

  // Instant local keyword filtering
  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return indexItems.filter((it) => {
      if (sourceFilter !== 'all' && it.sourceType !== sourceFilter) return false;
      if (!q) return true;
      const haystack = `${it.title} ${it.snippet} ${it.tags.join(' ')}`.toLowerCase();
      return q.split(/\s+/).every((token) => haystack.includes(token));
    });
  }, [indexItems, query, sourceFilter]);

  const displayedResults = useMemo(() => {
    if (aiMatches.length > 0 && query.trim()) {
      const ordered = aiMatches
        .map((id) => itemById.get(id))
        .filter((x): x is SearchIndexItem => Boolean(x))
        .filter((x) => sourceFilter === 'all' || x.sourceType === sourceFilter);
      const seen = new Set(ordered.map((o) => o.id));
      return [...ordered, ...localMatches.filter((m) => !seen.has(m.id))];
    }
    return localMatches;
  }, [aiMatches, itemById, localMatches, query, sourceFilter]);

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    if (!aiConsent) {
      onToast('Showing instant local matches. Enable AI Consent in Settings for cross-language semantic search.', 'info');
      return;
    }
    setSearchingAi(true);
    try {
      const res = await authedFetch('/api/ai/universal-search', {
        method: 'POST',
        body: JSON.stringify({
          query: query.trim(),
          items: indexItems.slice(0, 60),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Universal AI search failed.');
      setAiSummary(String(data.summary || ''));
      setAiMatches(Array.isArray(data.matchedIds) ? data.matchedIds : []);
      const reasons: Record<string, string> = {};
      if (Array.isArray(data.highlights)) {
        for (const h of data.highlights) {
          if (h?.id && h?.reason) reasons[String(h.id)] = String(h.reason);
        }
      }
      setAiReasons(reasons);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Semantic search failed; showing local matches.', 'error');
    } finally {
      setSearchingAi(false);
    }
  };

  const badgeMeta = (type: SearchIndexItem['sourceType']) => {
    switch (type) {
      case 'intelligence':
        return { label: 'Intelligence', icon: Brain, cls: 'bg-indigo-500/10 text-indigo-400' };
      case 'ocr':
        return { label: 'OCR Text', icon: ScanText, cls: 'bg-emerald-500/10 text-emerald-400' };
      case 'memory':
        return { label: 'AI Memory', icon: BrainCircuit, cls: 'bg-amber-500/10 text-amber-400' };
      default:
        return { label: 'File', icon: FileText, cls: 'bg-sky-500/10 text-sky-400' };
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <Radar className="h-6 w-6 text-sky-400" />
          Universal Search
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Search across filenames, metadata, OCR text, AI Intelligence entities, and AI Memory in one unified index.
        </p>
      </div>

      {/* Unified Search Bar */}
      <form
        onSubmit={handleSemanticSearch}
        className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) {
                  setAiMatches([]);
                  setAiSummary('');
                  setAiReasons({});
                }
              }}
              placeholder="Search in any language by concept, person, OCR phrase, or memory fact..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={searchingAi || !query.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-sky-400 disabled:opacity-50"
          >
            {searchingAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            AI Semantic Rank
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {([
              ['all', `All (${indexItems.length})`],
              ['file', `Files (${activeFiles.length})`],
              ['intelligence', `Intelligence (${intelligenceRecords.length})`],
              ['ocr', `OCR (${ocrResults.length})`],
              ['memory', `Memory (${memories.filter((m) => m.status === 'active').length})`],
            ] as Array<[SourceFilter, string]>).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSourceFilter(val)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  sourceFilter === val
                    ? 'bg-sky-500 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-400 dark:border-slate-700 dark:bg-[#070D24] dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Globe2 className="h-3.5 w-3.5 text-sky-400" />
            Cross-language AI ranking {aiConsent ? 'ready' : 'requires AI consent'}
          </span>
        </div>

        {aiSummary && (
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-slate-800 dark:text-sky-100">
            <span className="font-semibold text-sky-500 dark:text-sky-300">AI Insight: </span>
            {aiSummary}
          </div>
        )}
      </form>

      {/* Results */}
      {displayedResults.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-700 dark:bg-[#0B122E]/60">
          <Radar className="mx-auto h-10 w-10 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
            No matching results across your unified index.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          {displayedResults.slice(0, 40).map((it) => {
            const meta = badgeMeta(it.sourceType);
            const Icon = meta.icon;
            const file = it.fileId ? fileById.get(it.fileId) : undefined;
            const reason = aiReasons[it.id];
            return (
              <div
                key={it.id}
                className="flex flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-sky-400/60 dark:border-slate-800 dark:bg-[#0B122E] sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
                      <Icon className="h-3 w-3" /> {meta.label}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">{it.title}</h3>
                    {file?.isEncrypted && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                        <Lock className="h-3 w-3" /> Encrypted
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">{it.snippet}</p>
                  {reason && (
                    <p className="text-xs text-sky-500 dark:text-sky-300">
                      <Sparkles className="mr-1 inline h-3 w-3" />
                      {reason}
                    </p>
                  )}
                </div>
                <div className="shrink-0 flex items-center gap-2">
                  {file ? (
                    <button
                      onClick={() => onSelectFileDetail(file)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-400 hover:text-sky-400 dark:border-slate-700 dark:text-slate-200"
                    >
                      Open <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  ) : it.sourceType === 'memory' ? (
                    <button
                      onClick={() => onNavigateSection('ai-memory')}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:text-slate-200"
                    >
                      View Memory <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
