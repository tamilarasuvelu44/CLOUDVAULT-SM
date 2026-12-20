import path from 'node:path';
import mammoth from 'mammoth';

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file

export const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'txt',
  'md',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'mp3',
  'wav',
  'mp4',
  'zip',
  'csv',
  'json',
]);

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'untitled').replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '_');
  const trimmed = base.trim().replace(/^\.+/, '');
  if (!trimmed) return 'file';
  return trimmed.slice(0, 180);
}

export function getExtension(filename: string): string {
  const ext = path.extname(filename).replace('.', '').toLowerCase();
  return ext;
}

export function detectCategory(ext: string, mimeType: string): string {
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext) || mimeType.startsWith('image/')) {
    return 'Image';
  }
  if (['mp4'].includes(ext) || mimeType.startsWith('video/')) {
    return 'Video';
  }
  if (['mp3', 'wav'].includes(ext) || mimeType.startsWith('audio/')) {
    return 'Audio';
  }
  if (['zip'].includes(ext) || mimeType.includes('zip')) {
    return 'Archive';
  }
  if (['xls', 'xlsx', 'csv'].includes(ext) || mimeType.includes('spreadsheet') || mimeType.includes('csv')) {
    return 'Spreadsheet';
  }
  if (['ppt', 'pptx'].includes(ext) || mimeType.includes('presentation')) {
    return 'Presentation';
  }
  if (['json'].includes(ext) || mimeType.includes('json')) {
    return 'Data';
  }
  return 'Document';
}

export function isPreviewableMime(mimeType: string, ext: string): boolean {
  if (mimeType.startsWith('image/') && !mimeType.includes('svg')) return true;
  if (mimeType.startsWith('audio/')) return true;
  if (mimeType.startsWith('video/')) return true;
  if (mimeType === 'application/pdf' || ext === 'pdf') return true;
  if (['txt', 'md', 'csv', 'json'].includes(ext) || mimeType.startsWith('text/')) return true;
  return false;
}

export async function extractTextFromBuffer(
  buffer: Buffer,
  ext: string,
  mimeType: string,
): Promise<string> {
  try {
    if (['txt', 'md', 'csv', 'json'].includes(ext) || mimeType.startsWith('text/') || mimeType === 'application/json') {
      return buffer.toString('utf8').replace(/\u0000/g, '').slice(0, 60000);
    }
    if (ext === 'docx') {
      const result = await mammoth.extractRawText({ buffer });
      return (result.value || '').replace(/\u0000/g, '').slice(0, 60000);
    }
    return '';
  } catch (error) {
    console.error('Text extraction error:', error);
    return '';
  }
}

export function safeContentDisposition(type: 'inline' | 'attachment', filename: string): string {
  const safe = sanitizeFilename(filename).replace(/"/g, '');
  const encoded = encodeURIComponent(safe);
  return `${type}; filename="${safe}"; filename*=UTF-8''${encoded}`;
}
