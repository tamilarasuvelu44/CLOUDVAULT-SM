const SECRET_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /sk-[0-9A-Za-z_-]{16,}/g,
  /rk_(?:live|test)_[0-9A-Za-z]{16,}/g,
  /pk_live_[0-9A-Za-z]{16,}/g,
  /gh[pousr]_[0-9A-Za-z]{20,}/g,
  /xox[baprs]-[0-9A-Za-z-]{16,}/g,
  /Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /(api[_-]?key|secret|password|passphrase|access[_-]?token|service[_-]?role[_-]?key)\s*[:=]\s*["']?[^\s"',;}]+/gi,
];

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const ALLOWED_SUMMARIZE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

/**
 * Masks API keys, bearer tokens, JWTs, and credential assignments so secrets
 * can never leak into server or client-error logs.
 */
export function redactSensitiveText(input: string): string {
  let sanitized = String(input || '');
  for (const pattern of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, (match) => {
      const sepIdx = match.search(/[:=]/);
      if (sepIdx !== -1 && /^(api|secret|pass|access|service)/i.test(match)) {
        return `${match.slice(0, sepIdx + 1)}[REDACTED]`;
      }
      if (/^bearer\s+/i.test(match)) {
        return 'Bearer [REDACTED]';
      }
      return '[REDACTED]';
    });
  }
  return sanitized;
}

/**
 * Recursively strips prototype-pollution keys from parsed JSON payloads.
 */
export function stripPrototypeKeys(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripPrototypeKeys(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = stripPrototypeKeys(val, depth + 1);
  }
  return clean;
}

/**
 * Validates that base64 document attachments sent to AI summarize use safe, supported MIME types.
 */
export function isAllowedSummarizeMime(mimeType: string): boolean {
  return ALLOWED_SUMMARIZE_MIMES.has((mimeType || '').toLowerCase().split(';')[0].trim());
}

/**
 * Ensures POST API endpoints receive JSON payloads (mitigates simple HTML form CSRF posts).
 */
export function hasJsonContentType(contentTypeHeader: string | undefined): boolean {
  if (!contentTypeHeader) return false;
  return contentTypeHeader.toLowerCase().includes('application/json');
}
