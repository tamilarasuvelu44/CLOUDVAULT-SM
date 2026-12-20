export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${idx === 0 ? Math.round(val) : val.toFixed(val >= 100 ? 0 : val >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatRelativeTime(iso: string): string {
  const d = new Date(iso);
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatShortDate(iso);
}

export function encryptionLabel(mode: string): string {
  if (mode === 'client-aes-256-gcm') return 'E2E AES-256-GCM';
  if (mode === 'server-aes-256-gcm') return 'AES-256-GCM at rest';
  return 'SHA-256 verified';
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const CATEGORY_OPTIONS = [
  'All',
  'Document',
  'Image',
  'Spreadsheet',
  'Presentation',
  'Data',
  'Video',
  'Audio',
  'Archive',
] as const;

export const CATEGORY_COLORS: Record<string, string> = {
  Document: '#2B50EC',
  Image: '#0EA5E9',
  Spreadsheet: '#16A34A',
  Presentation: '#D97706',
  Data: '#6366F1',
  Video: '#DC2626',
  Audio: '#8B5CF6',
  Archive: '#64748B',
};
