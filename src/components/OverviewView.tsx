import { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Upload,
  FolderOpen,
  Star,
  Lock,
  ArrowUpRight,
  FileText,
  Sparkles,
} from 'lucide-react';
import type { DashboardData, FileItem, NavSection } from '../types/vault.ts';
import {
  CATEGORY_COLORS,
  formatBytes,
  formatRelativeTime,
  formatShortDate,
} from '../lib/format.ts';

interface OverviewViewProps {
  data: DashboardData | null;
  loading: boolean;
  userName: string;
  onOpenUpload: () => void;
  onNavigate: (section: NavSection) => void;
  onSelectFile: (fileId: number) => void;
}

export function OverviewView({
  data,
  loading,
  userName,
  onOpenUpload,
  onNavigate,
  onSelectFile,
}: OverviewViewProps) {
  const [heroFailed, setHeroFailed] = useState(false);

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-44 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937]" />
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937]" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937]" />
      </div>
    );
  }

  const storage = data?.storage ?? { usedBytes: 0, quotaBytes: 524288000, freeBytes: 524288000, percentUsed: 0 };
  const counts = data?.counts ?? {
    totalFiles: 0,
    totalFolders: 0,
    starredFiles: 0,
    trashedFiles: 0,
    sharedByMe: 0,
    sharedWithMe: 0,
    aiIndexedFiles: 0,
    encryptedFiles: 0,
  };
  const categories = data?.categories ?? [];
  const recentFiles: FileItem[] = data?.recentFiles ?? [];
  const recentActivity = data?.recentActivity ?? [];

  return (
    <div className="space-y-6">
      {/* Clean Architectural Welcome Banner */}
      <section className="relative overflow-hidden rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-4">
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl sm:text-[26px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9] [text-wrap:balance]">
              Welcome back, {userName}
            </h1>
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8] max-w-xl leading-relaxed">
              {counts.totalFiles === 0
                ? 'Your vault is ready. Upload documents, code, or media to organize folders, index contents for AI search, and generate expiring share links.'
                : `${counts.totalFiles} active file${counts.totalFiles === 1 ? '' : 's'} across ${counts.totalFolders} folder${counts.totalFolders === 1 ? '' : 's'} · ${counts.aiIndexedFiles} AI-indexed · ${counts.sharedByMe} active share${counts.sharedByMe === 1 ? '' : 's'}.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-sm font-medium transition-colors whitespace-nowrap"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>Upload files</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ai-search')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4 text-[#2B50EC] dark:text-[#5B7CFA]" aria-hidden="true" />
              <span>Search with AI</span>
            </button>
          </div>
        </div>
        <div className="hidden lg:block lg:col-span-5 relative min-h-[180px] overflow-hidden bg-[#EEF1F5] dark:bg-[#0D131F]">
          {!heroFailed ? (
            <img
              src="/src/assets/images/vault_hero_banner_1797776579063.jpg"
              alt="Layered frosted archival plates"
              referrerPolicy="no-referrer"
              onError={() => setHeroFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#E2E8F0] to-[#CBD5E1] dark:from-[#1E293B] dark:to-[#0F172A]" />
          )}
        </div>
      </section>

      {/* 4-column primary storage & file metrics */}
      <section className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4" aria-label="Storage summary">
        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-2">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Total capacity</p>
          <p className="font-display text-2xl font-semibold font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {formatBytes(storage.quotaBytes)}
          </p>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
            {storage.percentUsed.toFixed(1)}% utilized
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-2">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Used storage</p>
          <p className="font-display text-2xl font-semibold font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {formatBytes(storage.usedBytes)}
          </p>
          <div className="h-1.5 w-full rounded-full bg-[#EEF1F5] dark:bg-[#1F2937] overflow-hidden">
            <div
              className="h-full bg-[#2B50EC] dark:bg-[#5B7CFA]"
              style={{ width: `${Math.max(storage.usedBytes > 0 ? 2 : 0, storage.percentUsed)}%` }}
            />
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-2">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Available storage</p>
          <p className="font-display text-2xl font-semibold font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {formatBytes(storage.freeBytes)}
          </p>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Max 10 MB per upload
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-2">
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">Total files</p>
          <p className="font-display text-2xl font-semibold font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">
            {counts.totalFiles}
          </p>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
            {counts.totalFolders} folders · {counts.starredFiles} starred
          </p>
        </div>
      </section>

      {/* Main content row: Storage by category + Recent Activity */}
      <section className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold">Storage by category</h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Live breakdown from your PostgreSQL vault records
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2B50EC] dark:text-[#5B7CFA] hover:underline whitespace-nowrap"
            >
              <span>Full analytics</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {categories.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] dark:border-[#334155] text-center px-4">
              <FolderOpen className="w-6 h-6 text-[#94A3B8] mb-2" aria-hidden="true" />
              <p className="text-sm font-medium">No files stored yet</p>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                Category storage usage will appear here after your first upload.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categories.map((c) => ({ ...c, mb: Number((c.bytes / (1024 * 1024)).toFixed(3)) }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="category" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} unit=" MB" width={54} />
                    <Tooltip
                      formatter={(val: unknown) => [`${Number(val).toFixed(2)} MB`, 'Used']}
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#F1F5F9',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="mb" fill="#2B50EC" radius={[4, 4, 0, 0]} maxBarSize={42} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="grid sm:grid-cols-2 gap-x-8 gap-y-2 pt-3 border-t border-[#E5E8EE] dark:border-[#1F2937]">
                {categories.map((cat) => (
                  <div key={cat.category} className="flex items-center justify-between text-xs py-1">
                    <span className="flex items-center gap-2 text-[#334155] dark:text-[#CBD5E1]">
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: CATEGORY_COLORS[cat.category] || '#2B50EC' }}
                        aria-hidden="true"
                      />
                      <span>{cat.category}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
                      {cat.count} · {formatBytes(cat.bytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">Recent activity</h2>
            <span className="text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
              {recentActivity.length} events
            </span>
          </div>

          {recentActivity.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
              Uploads, shares, AI summaries, and folder changes will be logged here.
            </div>
          ) : (
            <div className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937] max-h-[300px] overflow-y-auto">
              {recentActivity.slice(0, 8).map((act) => (
                <div key={act.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                      {act.action}
                    </p>
                    <p className="text-[#64748B] dark:text-[#94A3B8] truncate">
                      {act.targetName}
                      {act.details ? ` · ${act.details}` : ''}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-[#64748B] dark:text-[#94A3B8] shrink-0">
                    {formatRelativeTime(act.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Recent Files Table */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5E8EE] dark:border-[#1F2937] flex items-center justify-between gap-4">
          <h2 className="font-display text-base font-semibold">Recent files</h2>
          <button
            type="button"
            onClick={() => onNavigate('files')}
            className="text-xs font-medium text-[#2B50EC] dark:text-[#5B7CFA] hover:underline whitespace-nowrap"
          >
            View all files
          </button>
        </div>

        {recentFiles.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-3">
            <FileText className="w-7 h-7 text-[#94A3B8] mx-auto" aria-hidden="true" />
            <p className="text-sm font-medium">No files in your vault yet</p>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
              Upload your first PDF, document, spreadsheet, or project image to get started.
            </p>
            <button
              type="button"
              onClick={onOpenUpload}
              className="px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium"
            >
              Upload first file
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E8EE] dark:border-[#1F2937] text-left text-xs text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 px-6 font-medium">Name</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium">Folder</th>
                  <th className="py-3 px-4 font-medium text-right">Size</th>
                  <th className="py-3 px-6 font-medium text-right">Uploaded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937]">
                {recentFiles.map((file) => (
                  <tr
                    key={file.id}
                    onClick={() => onSelectFile(file.id)}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#161F30] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-6">
                      <div className="flex items-center gap-2.5 min-w-0 max-w-md">
                        <FileText className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                        <span className="font-medium truncate text-[#0F172A] dark:text-[#F1F5F9]">
                          {file.originalName}
                        </span>
                        {file.encryptionMode === 'client-aes-256-gcm' && (
                          <Lock className="w-3.5 h-3.5 text-[#2B50EC] dark:text-[#5B7CFA] shrink-0" aria-label="Encrypted" />
                        )}
                        {file.isStarred && (
                          <Star className="w-3.5 h-3.5 text-[#D97706] fill-[#D97706] shrink-0" aria-label="Starred" />
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                      {file.aiCategory || file.category}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                      {file.folderName || 'Root'}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-right text-[#475569] dark:text-[#CBD5E1] whitespace-nowrap">
                      {formatBytes(file.sizeBytes)}
                    </td>
                    <td className="py-3 px-6 text-xs font-mono tabular-nums text-right text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                      {formatShortDate(file.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
