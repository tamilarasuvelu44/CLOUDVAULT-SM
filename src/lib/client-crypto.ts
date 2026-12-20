/**
 * Real browser-side AES-256-GCM encryption via Web Crypto API.
 * Passphrases never leave the browser; only ciphertext, salt, and IV reach the server.
 */

const PBKDF2_ITERATIONS = 210000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptFileClientSide(
  file: File,
  passphrase: string,
): Promise<{
  encryptedBlob: Blob;
  ivBase64: string;
  saltBase64: string;
}> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Encryption passphrase must be at least 6 characters long.');
  }
  const saltBuf = new ArrayBuffer(16);
  const salt = new Uint8Array(saltBuf);
  crypto.getRandomValues(salt);

  const ivBuf = new ArrayBuffer(12);
  const iv = new Uint8Array(ivBuf);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt);
  const plainBuf = await file.arrayBuffer();
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBuf,
  );

  return {
    encryptedBlob: new Blob([cipherBuf], { type: 'application/octet-stream' }),
    ivBase64: bytesToBase64(iv),
    saltBase64: bytesToBase64(salt),
  };
}

export async function decryptBytesClientSide(
  cipherBytes: ArrayBuffer,
  passphrase: string,
  ivBase64: string,
  saltBase64: string,
): Promise<ArrayBuffer> {
  const salt = base64ToBytes(saltBase64);
  const iv = base64ToBytes(ivBase64);
  const key = await deriveAesKey(passphrase, salt);
  try {
    return await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      cipherBytes,
    );
  } catch {
    throw new Error('Decryption failed. Please check your passphrase and try again.');
  }
}
