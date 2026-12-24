import type {
  ActivityRecord,
  FileCategory,
  UserProfile,
  VaultFileRecord,
} from '../lib/types';
import { formatBytes, formatRelativeDate } from '../lib/validation';
import { FileTypeIcon } from './FileTypeIcon';

interface AnalyticsViewProps {
  profile: UserProfile;
  files: VaultFileRecord[];
  activities: ActivityRecord[];
  onSelectFile: (file: VaultFileRecord) => void;
}

const CAT_COLORS: Record<FileCategory, string> = {
  document: '#2563EB',
  image: '#10B981',
  spreadsheet: '#14B8A6',
  presentation: '#F59E0B',
  audio: '#6366F1',
  video: '#F43F5E',
  archive: '#EA580C',
  code: '#0284C7',
  other: '#64748B',
};

export function AnalyticsView({
  profile,
  files,
  activities,
  onSelectFile,
}: AnalyticsViewProps) {
  const activeFiles = files.filter((f) => !f.isTrashed);
  const trashedBytes = files
    .filter((f) => f.isTrashed)
    .reduce((sum, f) => sum + (f.sizeBytes || 0), 0);
  const usedBytes = files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0);
  const quotaBytes = profile.storageQuotaBytes || 5 * 1024 * 1024 * 1024;
  const freeBytes = Math.max(0, quotaBytes - usedBytes);
  const encryptedBytes = activeFiles
    .filter((f) => f.isEncrypted)
    .reduce((sum, f) => sum + (f.sizeBytes || 0), 0);

  const byCategory = activeFiles.reduce<Record<FileCategory, { count: number; bytes: number }>>(
    (acc, f) => {
      const c = f.category || 'other';
      acc[c] = { count: (acc[c]?.count || 0) + 1, bytes: (acc[c]?.bytes || 0) + (f.sizeBytes || 0) };
      return acc;
    },
    {} as Record<FileCategory, { count: number; bytes: number }>,
  );

  const catList = (Object.entries(byCategory) as [FileCategory, { count: number; bytes: number }][]).sort(
    (a, b) => b[1].bytes - a[1].bytes,
  );

  const largestFiles = [...activeFiles]
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, 6);

  // Activity by action type
  const actionCounts = activities.reduce<Record<string, number>>((acc, a) => {
    acc[a.action] = (acc[a.action] || 0) + 1;
    return acc;
  }, {});
  const maxAction = Math.max(1, ...Object.values(actionCounts));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Storage Analytics
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Real-time metrics computed directly from your Firestore vault records.
        </p>
      </div>

      {/* Top Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Capacity</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums">{formatBytes(quotaBytes)}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Used Space</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-blue-600 dark:text-sky-400">
            {formatBytes(usedBytes)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {formatBytes(trashedBytes)} in Trash
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Free Space</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatBytes(freeBytes)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Encrypted Volume</p>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums">
            {formatBytes(encryptedBytes)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {activeFiles.filter((f) => f.isEncrypted).length} encrypted files
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Category Distribution */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Storage by File Type
          </h2>
          {catList.length === 0 ? (
            <p className="text-xs text-slate-500">Upload files to see live storage distribution.</p>
          ) : (
            <div className="space-y-3.5">
              {catList.map(([cat, stat]) => {
                const pct = usedBytes > 0 ? Math.max(3, Math.round((stat.bytes / usedBytes) * 100)) : 0;
                return (
                  <div key={cat} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="capitalize font-medium text-slate-700 dark:text-slate-200">
                        {cat} ({stat.count})
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatBytes(stat.bytes)} · {pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct}%`, backgroundColor: CAT_COLORS[cat] }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Vault Activity Distribution */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6 space-y-4">
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Activity Breakdown
          </h2>
          {Object.keys(actionCounts).length === 0 ? (
            <p className="text-xs text-slate-500">No vault activity recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {Object.entries(actionCounts)
                .sort((a, b) => b[1] - a[1])
                .map(([action, count]) => (
                  <div key={action} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="capitalize font-medium text-slate-700 dark:text-slate-200">
                        {action.replace('_', ' ')}
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">{count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-600 dark:bg-sky-400"
                        style={{ width: `${Math.max(5, Math.round((count / maxAction) * 100))}%` }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Largest Files Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Largest Files
          </h2>
        </div>
        {largestFiles.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No files stored yet.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {largestFiles.map((file) => (
              <button
                key={file.id}
                type="button"
                onClick={() => onSelectFile(file)}
                className="w-full px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileTypeIcon category={file.category} className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {file.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {file.aiCategory || file.category} · {formatRelativeDate(file.updatedAt || file.createdAt)}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                  {formatBytes(file.sizeBytes)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
