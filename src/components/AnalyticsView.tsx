import { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { FileText, ShieldCheck } from 'lucide-react';
import type { AnalyticsData } from '../types/vault.ts';
import { authFetch } from '../lib/firebase.ts';
import { CATEGORY_COLORS, formatBytes, formatShortDate } from '../lib/format.ts';

interface AnalyticsViewProps {
  refreshTick: number;
  onSelectFile: (fileId: number) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string) => void;
}

export function AnalyticsView({ refreshTick, onSelectFile, onNotify }: AnalyticsViewProps) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await authFetch('/api/analytics');
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Failed to load analytics');
        if (active) setData(json);
      } catch (err) {
        onNotify('error', err instanceof Error ? err.message : 'Unable to load analytics.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshTick, onNotify]);

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937]" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937]" />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Storage analytics</h1>
        <p className="text-sm text-[#64748B] dark:text-[#94A3B8] mt-0.5">
          Real-time metrics computed directly from your stored files, uploads, and security metadata.
        </p>
      </div>

      {/* KPI Row */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-1">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Used capacity</p>
          <p className="font-display text-2xl font-semibold font-mono tabular-nums">
            {formatBytes(data.storage.usedBytes)}
          </p>
          <p className="text-xs text-[#64748B] font-mono tabular-nums">
            of {formatBytes(data.storage.quotaBytes)} ({data.storage.percentUsed.toFixed(1)}%)
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-1">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Free space</p>
          <p className="font-display text-2xl font-semibold font-mono tabular-nums">
            {formatBytes(data.storage.freeBytes)}
          </p>
          <p className="text-xs text-[#64748B] font-mono tabular-nums">
            {data.counts.trashedFiles} files in Trash
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-1">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Total downloads</p>
          <p className="font-display text-2xl font-semibold font-mono tabular-nums">
            {data.totalDownloads}
          </p>
          <p className="text-xs text-[#64748B] font-mono tabular-nums">
            {data.counts.totalFiles} active files
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-1">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">AI indexed</p>
          <p className="font-display text-2xl font-semibold font-mono tabular-nums">
            {data.counts.aiIndexedFiles}
          </p>
          <p className="text-xs text-[#64748B] font-mono tabular-nums">
            {data.counts.encryptedFiles} AES-256 encrypted
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold">Monthly upload activity</h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">File uploads over the last 6 months</p>
          </div>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthlyActivity}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={36} />
                <Tooltip
                  formatter={(value: unknown) => [`${value} uploads`, 'Count']}
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#F1F5F9',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="uploads" fill="#2B50EC" radius={[4, 4, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold">Protection breakdown</h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Active files by encryption & integrity mode</p>
          </div>
          {data.encryptionBreakdown.length === 0 ? (
            <p className="text-xs text-[#64748B] py-10 text-center">No files stored yet.</p>
          ) : (
            <div className="space-y-3">
              {data.encryptionBreakdown.map((item) => {
                const pct =
                  data.counts.totalFiles > 0 ? (item.count / data.counts.totalFiles) * 100 : 0;
                return (
                  <div key={item.mode} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-medium">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#2B50EC] dark:text-[#5B7CFA]" aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[#64748B]">
                        {item.count} · {formatBytes(item.bytes)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#EEF1F5] dark:bg-[#1F2937] overflow-hidden">
                      <div className="h-full bg-[#2B50EC]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {data.categories.length > 0 && (
            <div className="pt-4 border-t border-[#E5E8EE] dark:border-[#1F2937] space-y-2">
              <h3 className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">By category</h3>
              {data.categories.map((cat) => (
                <div key={cat.category} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2">
                    <span
                      className="w-2 h-2 rounded-sm"
                      style={{ backgroundColor: CATEGORY_COLORS[cat.category] || '#2B50EC' }}
                      aria-hidden="true"
                    />
                    <span>{cat.category}</span>
                  </span>
                  <span className="font-mono tabular-nums text-[#64748B]">
                    {cat.count} files · {formatBytes(cat.bytes)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Largest Files */}
      <div className="rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5E8EE] dark:border-[#1F2937]">
          <h2 className="font-display text-base font-semibold">Largest files</h2>
        </div>
        {data.largestFiles.length === 0 ? (
          <p className="p-8 text-center text-xs text-[#64748B]">No active files to rank yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E8EE] dark:border-[#1F2937] text-left text-xs text-[#64748B]">
                  <th className="py-3 px-6 font-medium">File</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">Size</th>
                  <th className="py-3 px-6 font-medium text-right">Uploaded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937]">
                {data.largestFiles.map((f) => (
                  <tr
                    key={f.id}
                    onClick={() => onSelectFile(f.id)}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#161F30] cursor-pointer"
                  >
                    <td className="py-3 px-6 flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                      <span className="font-medium truncate max-w-md">{f.originalName}</span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#64748B]">{f.category}</td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-right">
                      {formatBytes(f.sizeBytes)}
                    </td>
                    <td className="py-3 px-6 text-xs font-mono tabular-nums text-right text-[#64748B]">
                      {formatShortDate(f.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
