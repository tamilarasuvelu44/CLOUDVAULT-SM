import crypto from 'node:crypto';

export function isCloudflareR2Configured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID &&
      process.env.CLOUDFLARE_R2_ACCESS_KEY_ID &&
      process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY &&
      process.env.CLOUDFLARE_R2_BUCKET,
  );
}

export function isTurnstileConfigured(): boolean {
  return Boolean(process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY);
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function sanitizeObjectKey(rawKey: string): string {
  return rawKey
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .map((segment) => segment.replace(/[^a-zA-Z0-9._-]/g, '_'))
    .join('/')
    .slice(0, 320);
}

/**
 * Generates an S3-compatible AWS SigV4 presigned URL for Cloudflare R2 (PUT or GET).
 * Zero external AWS SDK dependencies required.
 */
export function createR2PresignedUrl(params: {
  objectKey: string;
  method: 'GET' | 'PUT';
  expiresInSeconds?: number;
}): { url: string; objectKey: string; method: 'GET' | 'PUT'; expiresInSeconds: number } {
  if (!isCloudflareR2Configured()) {
    throw new Error('Cloudflare R2 storage is not configured.');
  }

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID!.trim();
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID!.trim();
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY!.trim();
  const bucket = process.env.CLOUDFLARE_R2_BUCKET!.trim();

  const safeKey = sanitizeObjectKey(params.objectKey);
  if (!safeKey) {
    throw new Error('Invalid R2 object key.');
  }

  const expires = Math.max(60, Math.min(params.expiresInSeconds ?? 300, 3600));
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const host = `${accountId}.r2.cloudflarestorage.com`;
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalUri = `/${encodeRfc3986(bucket)}/${safeKey.split('/').map(encodeRfc3986).join('/')}`;

  const queryParams: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  };

  const canonicalQuery = Object.keys(queryParams)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(queryParams[k])}`)
    .join('&');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return {
    url: `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    objectKey: safeKey,
    method: params.method,
    expiresInSeconds: expires,
  };
}

/**
 * Verifies a Cloudflare Turnstile bot-protection token server-side.
 */
export async function verifyTurnstileToken(
  token: string,
  remoteIp?: string,
): Promise<{ success: boolean; errorCodes?: string[] }> {
  if (!isTurnstileConfigured()) {
    throw new Error('Cloudflare Turnstile is not configured.');
  }
  const body = new URLSearchParams({
    secret: process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY!,
    response: token,
  });
  if (remoteIp) body.set('remoteip', remoteIp);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(8000),
  });
  const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
  return {
    success: Boolean(data.success),
    errorCodes: data['error-codes'],
  };
}
