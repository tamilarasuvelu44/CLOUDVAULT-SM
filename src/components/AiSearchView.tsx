import { useState } from 'react';
import { Search, Sparkles, Loader2, Clock, ShieldCheck, ArrowUpRight } from 'lucide-react';
import type {
  FolderRecord,
  SearchHistoryRecord,
  VaultFileRecord,
} from '../lib/types';
import { formatBytes, formatRelativeDate } from '../lib/validation';
import { logActivity, saveSearchHistory } from '../lib/vaultService';
import { authedFetch } from '../lib/apiClient';
import { FileTypeIcon } from './FileTypeIcon';

interface AiSearchViewProps {
  files: VaultFileRecord[];
  folders: FolderRecord[];
  searchHistory: SearchHistoryRecord[];
  aiConsent: boolean;
  onGrantAiConsent: () => Promise<void>;
  onSelectFile: (file: VaultFileRecord) => void;
  onNotify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
  onRefresh: () => void;
}

interface SearchMatchResult {
  file: VaultFileRecord;
  relevance: number;
  reason: string;
}

const SUGGESTIONS = [
  'Find my college certificates or resumes',
  'Show PDF files uploaded recently',
  'Find invoices containing payment details',
  'Show Python programming documents',
  'Find images related to my projects',
  'Search notes about cybersecurity',
];

export function AiSearchView({
  files,
  folders,
  searchHistory,
  aiConsent,
  onGrantAiConsent,
  onSelectFile,
  onNotify,
  onRefresh,
}: AiSearchViewProps) {
  const [queryText, setQueryText] = useState('');
  const [mode, setMode] = useState<'semantic' | 'keyword'>('semantic');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searching, setSearching] = useState(false);
  const [summary, setSummary] = useState('');
  const [results, setResults] = useState<SearchMatchResult[] | null>(null);
  const [error, setError] = useState('');

  const folderNameMap = new Map(folders.map((f) => [f.id, f.name]));
  const activeFiles = files.filter((f) => !f.isTrashed);

  async function runSearch(rawQuery: string) {
    const clean = rawQuery.trim();
    if (!clean) return;
    setQueryText(clean);
    setError('');
    setSearching(true);

    const eligible =
      categoryFilter === 'all'
        ? activeFiles
        : activeFiles.filter((f) => f.category === categoryFilter);

    try {
      if (mode === 'keyword') {
        const needle = clean.toLowerCase();
        const hits: SearchMatchResult[] = eligible
          .filter(
            (f) =>
              f.name.toLowerCase().includes(needle) ||
              f.aiSummary.toLowerCase().includes(needle) ||
              f.aiCategory.toLowerCase().includes(needle) ||
              f.aiKeywords.some((k) => k.toLowerCase().includes(needle)) ||
              f.extractedTextPreview.toLowerCase().includes(needle),
          )
          .map((file) => ({
            file,
            relevance: file.name.toLowerCase().includes(needle) ? 95 : 75,
            reason: file.name.toLowerCase().includes(needle)
              ? 'Matched filename directly'
              : 'Matched indexed content or metadata',
          }));
        setResults(hits);
        setSummary(`Found ${hits.length} exact keyword match(es) across your authorized files.`);
        await saveSearchHistory(clean, 'keyword', hits.length);
        onRefresh();
        return;
      }

      if (!aiConsent) {
        await onGrantAiConsent();
      }

      const catalog = eligible.slice(0, 120).map((f) => ({
        id: f.id,
        name: f.name,
        category: f.category,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        folderName: folderNameMap.get(f.folderId) || 'My Files',
        isStarred: f.isStarred,
        isEncrypted: f.isEncrypted,
        aiSummary: f.aiSummary,
        aiKeywords: f.aiKeywords,
        aiCategory: f.aiCategory,
        extractedTextPreview: f.extractedTextPreview.slice(0, 1000),
        createdAt: f.createdAt?.toDate?.()?.toISOString?.() || '',
      }));

      const res = await authedFetch('/api/ai/search', {
        method: 'POST',
        body: JSON.stringify({ query: clean, files: catalog }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Semantic search failed');

      const fileMap = new Map(eligible.map((f) => [f.id, f]));
      const ranked: SearchMatchResult[] = (data.matches || [])
        .map((m: { fileId: string; relevance: number; reason: string }) => {
          const f = fileMap.get(m.fileId);
          return f ? { file: f, relevance: Math.round(m.relevance), reason: m.reason } : null;
        })
        .filter((x: SearchMatchResult | null): x is SearchMatchResult => x !== null);

      setResults(ranked);
      setSummary(data.summary || `Found ${ranked.length} relevant file(s).`);
      await saveSearchHistory(clean, 'semantic', ranked.length);
      await logActivity('ai_search', clean.slice(0, 120));
      onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Search failed.';
      setError(msg);
      onNotify('error', 'Search Error', msg);
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          AI Smart Search
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Find documents by meaning, topic, filename, category, or extracted text—strictly inside your private vault.
        </p>
      </div>

      {!aiConsent && mode === 'semantic' && (
        <div className="rounded-xl border border-amber-300/60 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Semantic search sends your query and authorized file metadata/excerpts to the server-side AI model with zero retention (`store: false`).
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onGrantAiConsent()}
            className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Enable AI Search
          </button>
        </div>
      )}

      {/* Search Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(queryText);
        }}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-4 space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Ask in natural language, e.g. 'Find invoices containing payment'..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#070D24] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !queryText.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Search Vault
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setMode('semantic')}
              className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                mode === 'semantic'
                  ? 'bg-white dark:bg-[#0B122E] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Semantic AI
            </button>
            <button
              type="button"
              onClick={() => setMode('keyword')}
              className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                mode === 'keyword'
                  ? 'bg-white dark:bg-[#0B122E] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Exact Keyword
            </button>
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter file type"
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#070D24] text-xs"
          >
            <option value="all">All file types</option>
            <option value="document">Documents</option>
            <option value="image">Images</option>
            <option value="spreadsheet">Spreadsheets</option>
            <option value="code">Code &amp; JSON</option>
            <option value="presentation">Presentations</option>
          </select>
        </div>
      </form>

      {/* Suggestions */}
      {results === null && (
        <div className="space-y-3">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Try a natural language search
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void runSearch(s)}
                className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-400 dark:hover:border-sky-500/60 transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="truncate">{s}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 p-4 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Results */}
      {results !== null && (
        <div className="space-y-3">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{summary}</p>
          {results.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              No matching files found. Try uploading more files or switching to broader terms.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E]">
              {results.map((r) => (
                <button
                  key={r.file.id}
                  type="button"
                  onClick={() => onSelectFile(r.file)}
                  className="w-full p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors flex items-start justify-between gap-4 cursor-pointer"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0 mt-0.5">
                      <FileTypeIcon category={r.file.category} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {r.file.name}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        {r.reason}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                        {formatBytes(r.file.sizeBytes)} · {r.file.aiCategory || r.file.category} ·{' '}
                        {formatRelativeDate(r.file.updatedAt || r.file.createdAt)}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-blue-600 dark:text-sky-400 tabular-nums shrink-0">
                    {r.relevance}%
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search History */}
      {searchHistory.length > 0 && (
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            Recent Searches
          </p>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E]">
            {searchHistory.slice(0, 6).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => void runSearch(h.query)}
                className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
              >
                <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                  {h.query}
                </span>
                <span className="text-slate-400 tabular-nums shrink-0">
                  {h.mode} · {h.resultCount} hits
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
