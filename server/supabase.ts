import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function getSupabaseBucket(): string {
  return process.env.SUPABASE_STORAGE_BUCKET || 'cloudvault-files';
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      },
    );
  }
  return cachedClient;
}

export function sanitizeStoragePath(rawPath: string): string {
  const cleaned = rawPath
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .map((segment) => segment.replace(/[^a-zA-Z0-9._-]/g, '_'))
    .join('/');
  return cleaned.slice(0, 320);
}

export async function createSupabaseSignedUploadUrl(storagePath: string): Promise<{
  signedUrl: string;
  token: string;
  path: string;
}> {
  const client = getSupabaseAdmin();
  if (!client) {
    throw new Error('Supabase Storage is not configured.');
  }
  const safePath = sanitizeStoragePath(storagePath);
  if (!safePath) throw new Error('Invalid storage path.');
  const { data, error } = await client.storage
    .from(getSupabaseBucket())
    .createSignedUploadUrl(safePath);
  if (error || !data) {
    throw new Error(error?.message || 'Failed to create signed upload URL.');
  }
  return {
    signedUrl: data.signedUrl,
    token: data.token,
    path: safePath,
  };
}

export async function createSupabaseSignedDownloadUrl(
  storagePath: string,
  expiresInSeconds = 300,
): Promise<{ signedUrl: string; expiresInSeconds: number }> {
  const client = getSupabaseAdmin();
  if (!client) {
    throw new Error('Supabase Storage is not configured.');
  }
  const safePath = sanitizeStoragePath(storagePath);
  if (!safePath) throw new Error('Invalid storage path.');
  const ttl = Math.max(60, Math.min(expiresInSeconds, 86_400));
  const { data, error } = await client.storage
    .from(getSupabaseBucket())
    .createSignedUrl(safePath, ttl);
  if (error || !data) {
    throw new Error(error?.message || 'Failed to create signed download URL.');
  }
  return {
    signedUrl: data.signedUrl,
    expiresInSeconds: ttl,
  };
}
