import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Search, Sparkles, FileText, Trash2, ArrowRight } from 'lucide-react';
import type { SearchHistoryItem, SmartSearchResultItem } from '../types/vault.ts';
import { authFetch } from '../lib/firebase.ts';
import { CATEGORY_OPTIONS, formatBytes, formatRelativeTime, formatShortDate } from '../lib/format.ts';

interface AiSearchViewProps {
  aiConsentGranted: boolean;
  onGrantAiConsent: () => Promise<void>;
  onSelectFile: (fileId: number) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string) => void;
}

const SUGGESTED_QUERIES = [
  'Find my college certificates',
  'Show PDF files uploaded recently',
  'Find invoices containing payment',
  'Show all programming or Python documents',
  'Find images related to my projects',
  'Search documents about cybersecurity',
];

export function AiSearchView({
  aiConsentGranted,
  onGrantAiConsent,
  onSelectFile,
  onNotify,
}: AiSearchViewProps) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'smart' | 'keyword'>('smart');
  const [category, setCategory] = useState<string>('All');
  const [searching, setSearching] = useState(false);
  const [interpretation, setInterpretation] = useState<string | null>(null);
  const [results, setResults] = useState<SmartSearchResultItem[] | null>(null);
  const [history, setHistory] = useState<SearchHistoryItem[]>([]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await authFetch('/api/ai/search/history');
      if (!res.ok) return;
      const data = await res.json();
      setHistory(data.history || []);
    } catch {
      // Ignore silent history fetch failures
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const runSearch = async (rawQuery: string, nextMode = mode) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) return;
    setQuery(trimmed);
    setSearching(true);
    try {
      const res = await authFetch('/api/ai/search', {
        method: 'POST',
        body: JSON.stringify({ query: trimmed, category, mode: nextMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresConsent) {
          onNotify('info', data.error);
          setMode('keyword');
          return;
        }
        throw new Error(data.error || 'Search failed.');
      }
      setInterpretation(data.interpretation);
      setResults(data.results || []);
      void loadHistory();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(query);
  };

  const handleClearHistory = async () => {
    try {
      await authFetch('/api/ai/search/history', { method: 'DELETE' });
      setHistory([]);
    } catch {
      onNotify('error', 'Unable to clear search history.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">AI search</h1>
        <p className="text-sm text-[#64748B] dark:text-[#94A3B8] mt-0.5">
          Find files with natural language across filenames, categories, summaries, and extracted content. Results are strictly scoped to your account.
        </p>
      </div>

      {!aiConsentGranted && mode === 'smart' && (
        <div className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">Enable AI processing consent for natural-language search</p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Or switch to Keyword search below to query your PostgreSQL vault metadata directly.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onGrantAiConsent()}
            className="px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            Enable AI search
          </button>
        </div>
      )}

      {/* Search Form */}
      <form
        onSubmit={handleSubmit}
        className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask in plain language (e.g., Find my Python notes or invoices from last month)"
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-[#F8FAFC] dark:bg-[#0D131F] text-sm focus:outline-none focus:ring-2 focus:ring-[#2B50EC]/25 focus:border-[#2B50EC]"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-sm font-medium disabled:opacity-50 whitespace-nowrap"
          >
            {mode === 'smart' ? <Sparkles className="w-4 h-4" aria-hidden="true" /> : <Search className="w-4 h-4" aria-hidden="true" />}
            <span>{searching ? 'Searching…' : 'Search vault'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-lg bg-[#F1F5F9] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937]">
            <button
              type="button"
              onClick={() => setMode('smart')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                mode === 'smart'
                  ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm'
                  : 'text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
              }`}
            >
              Semantic AI
            </button>
            <button
              type="button"
              onClick={() => setMode('keyword')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                mode === 'keyword'
                  ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm'
                  : 'text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
              }`}
            >
              Exact Keyword
            </button>
          </div>

          <select
            aria-label="Filter results by file type"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#0D131F] text-xs font-medium"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'All' ? 'All file types' : opt}
              </option>
            ))}
          </select>
        </div>

        <div className="pt-2 border-t border-[#E5E8EE] dark:border-[#1F2937] flex flex-wrap gap-x-4 gap-y-2 text-xs">
          <span className="text-[#64748B] dark:text-[#94A3B8]">Try:</span>
          {SUGGESTED_QUERIES.map((sq) => (
            <button
              key={sq}
              type="button"
              onClick={() => void runSearch(sq)}
              className="text-[#2B50EC] dark:text-[#5B7CFA] hover:underline text-left"
            >
              {sq}
            </button>
          ))}
        </div>
      </form>

      {/* Results */}
      {results !== null && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-4 text-xs text-[#64748B] dark:text-[#94A3B8]">
            <span>{interpretation}</span>
            <span className="font-mono tabular-nums shrink-0">
              {results.length} match{results.length === 1 ? '' : 'es'}
            </span>
          </div>

          {results.length === 0 ? (
            <div className="p-10 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] text-center text-sm text-[#64748B] dark:text-[#94A3B8]">
              No matching files found. Try broader wording or index more documents in the AI Summary tab.
            </div>
          ) : (
            <div className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937] rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] overflow-hidden">
              {results.map((item) => (
                <button
                  key={item.file.id}
                  type="button"
                  onClick={() => onSelectFile(item.file.id)}
                  className="w-full px-5 py-4 flex items-start justify-between gap-4 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#161F30] transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <FileText className="w-4 h-4 text-[#2B50EC] dark:text-[#5B7CFA] mt-0.5 shrink-0" aria-hidden="true" />
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                        {item.file.originalName}
                      </p>
                      <p className="text-xs text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                        {item.reason}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                        {item.relevance} relevance ({item.score}%) · {item.file.aiCategory || item.file.category} · {formatBytes(item.file.sizeBytes)} · {formatShortDate(item.file.createdAt)}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#94A3B8] shrink-0 mt-1" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Search History */}
      {history.length > 0 && (
        <section className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold">Recent searches</h2>
            <button
              type="button"
              onClick={() => void handleClearHistory()}
              className="inline-flex items-center gap-1 text-xs text-[#64748B] hover:text-[#DC2626]"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
          <div className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937]">
            {history.slice(0, 6).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => void runSearch(h.query, h.mode === 'keyword' ? 'keyword' : 'smart')}
                className="w-full py-2 flex items-center justify-between gap-4 text-xs hover:text-[#2B50EC] dark:hover:text-[#5B7CFA] text-left"
              >
                <span className="truncate">{h.query}</span>
                <span className="font-mono tabular-nums text-[#64748B] shrink-0">
                  {h.mode} · {h.resultCount} results · {formatRelativeTime(h.createdAt)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
