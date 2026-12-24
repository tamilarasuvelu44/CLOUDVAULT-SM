import type { FileCategory } from './types';

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const MAX_NAME_LEN = 240;
export const MAX_FOLDER_NAME_LEN = 120;
export const MAX_DISPLAY_NAME_LEN = 120;
export const MAX_EMAIL_LEN = 254;
export const MAX_NOTE_LEN = 300;
export const MAX_QUERY_LEN = 300;
export const MAX_SUMMARY_LEN = 4000;
export const MAX_EXTRACTED_TEXT_LEN = 25000;
export const MAX_KEYWORDS = 15;
export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export const SUPPORTED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'txt', 'md', 'xls', 'xlsx', 'ppt', 'pptx',
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'mp3', 'wav', 'mp4',
  'zip', 'csv', 'json', 'py', 'ts', 'tsx', 'js', 'jsx', 'html', 'css', 'sql', 'xml',
]);

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\.\.+/g, '.')
    .trim();
  if (!cleaned) return 'untitled_file';
  return cleaned.slice(0, MAX_NAME_LEN);
}

export function sanitizeFolderName(name: string): string {
  return name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, MAX_FOLDER_NAME_LEN);
}

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function detectCategory(filename: string, mimeType: string): FileCategory {
  const ext = getExtension(filename);
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav'].includes(ext)) {
    return 'audio';
  }
  if (mime.startsWith('video/') || ['mp4'].includes(ext)) {
    return 'video';
  }
  if (['xls', 'xlsx', 'csv'].includes(ext) || mime.includes('spreadsheet') || mime === 'text/csv') {
    return 'spreadsheet';
  }
  if (['ppt', 'pptx'].includes(ext) || mime.includes('presentation')) {
    return 'presentation';
  }
  if (['zip', 'tar', 'gz', 'rar', '7z'].includes(ext) || mime.includes('zip')) {
    return 'archive';
  }
  if (['py', 'js', 'ts', 'tsx', 'jsx', 'json', 'html', 'css', 'sql', 'xml'].includes(ext) || mime.includes('json')) {
    return 'code';
  }
  if (['pdf', 'doc', 'docx', 'txt', 'md'].includes(ext) || mime.startsWith('text/') || mime === 'application/pdf') {
    return 'document';
  }
  return 'other';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** exp).toFixed(exp === 0 ? 0 : 1)} ${units[exp]}`;
}

export function formatRelativeDate(dateValue?: { toDate?: () => Date } | Date | string | null): string {
  if (!dateValue) return 'Just now';
  const date =
    typeof dateValue === 'string'
      ? new Date(dateValue)
      : dateValue instanceof Date
        ? dateValue
        : typeof dateValue.toDate === 'function'
          ? dateValue.toDate()
          : new Date();
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.trim().length <= MAX_EMAIL_LEN;
}

/**
 * Returns true for file types that can carry active scripts if rendered inline
 * in a browser context (SVG, HTML, XHTML, XML).
 */
export function isScriptableFile(filename: string, mimeType: string): boolean {
  const ext = getExtension(filename);
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  return (
    ['svg', 'html', 'htm', 'xhtml', 'xml'].includes(ext) ||
    ['image/svg+xml', 'text/html', 'application/xhtml+xml', 'text/xml', 'application/xml'].includes(mime)
  );
}

export async function extractPlainTextPreview(file: File): Promise<string> {
  const ext = getExtension(file.name);
  const mime = (file.type || '').toLowerCase();
  const textFriendly =
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    ['txt', 'md', 'csv', 'json', 'py', 'js', 'ts', 'tsx', 'jsx', 'html', 'css', 'sql', 'xml'].includes(ext);

  if (!textFriendly) return '';
  try {
    const raw = await file.text();
    return raw.slice(0, MAX_EXTRACTED_TEXT_LEN);
  } catch {
    return '';
  }
}
