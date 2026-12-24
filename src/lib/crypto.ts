import type { EncryptionMeta } from './types';

// Maximum raw file size allowed for persistent chunked cloud storage (8 MB)
export const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024;
// Raw bytes per chunk (~520 KB raw -> ~700 KB base64, safely under Firestore's 1 MB doc cap)
export const CHUNK_RAW_BYTES = 520 * 1024;
// Default per-user cloud vault quota (5 GB)
export const DEFAULT_QUOTA_BYTES = 5 * 1024 * 1024 * 1024;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const input =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  const copy = new Uint8Array(input);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return bytesToHex(new Uint8Array(digest));
}

export function generateShareToken(): string {
  const random = crypto.getRandomValues(new Uint8Array(32));
  return bytesToHex(random);
}

export function generateId(prefix = 'id'): string {
  const random = crypto.getRandomValues(new Uint8Array(10));
  return `${prefix}_${bytesToHex(random)}`;
}

export async function hashPassword(
  password: string,
  saltHex?: string,
): Promise<{ hash: string; salt: string }> {
  const saltBytes = saltHex
    ? new Uint8Array(saltHex.match(/.{1,2}/g)?.map((h) => parseInt(h, 16)) ?? [])
    : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return {
    hash: bytesToHex(new Uint8Array(derivedBits)),
    salt: bytesToHex(saltBytes),
  };
}

/**
 * Compares two strings in constant time to resist timing side-channel leaks
 * when verifying password hashes or security tokens.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export async function encryptBytesAesGcm(
  plainBytes: Uint8Array,
  passphrase: string,
): Promise<{ ciphertext: Uint8Array; meta: EncryptionMeta }> {
  const iterations = 100_000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const plainCopy = new Uint8Array(plainBytes);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plainCopy);
  return {
    ciphertext: new Uint8Array(encrypted),
    meta: {
      algorithm: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256',
      iterations,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
    },
  };
}

export async function decryptBytesAesGcm(
  ciphertext: Uint8Array,
  passphrase: string,
  meta: EncryptionMeta,
): Promise<Uint8Array> {
  const salt = base64ToBytes(meta.salt);
  const iv = base64ToBytes(meta.iv);
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(salt),
      iterations: meta.iterations || 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const cipherCopy = new Uint8Array(ciphertext);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    aesKey,
    cipherCopy,
  );
  return new Uint8Array(decrypted);
}

export function splitIntoBase64Chunks(bytes: Uint8Array): string[] {
  if (bytes.length === 0) return [''];
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += CHUNK_RAW_BYTES) {
    chunks.push(bytesToBase64(bytes.subarray(offset, offset + CHUNK_RAW_BYTES)));
  }
  return chunks;
}

export function reassembleBase64Chunks(chunks: string[]): Uint8Array {
  const decoded = chunks.map((c) => (c ? base64ToBytes(c) : new Uint8Array(0)));
  const total = decoded.reduce((sum, arr) => sum + arr.length, 0);
  const merged = new Uint8Array(total);
  let cursor = 0;
  for (const arr of decoded) {
    merged.set(arr, cursor);
    cursor += arr.length;
  }
  return merged;
}
