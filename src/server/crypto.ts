import crypto from 'node:crypto';

const MASTER_KEY_ENV = process.env['VAULT_MASTER_KEY']?.trim() || '';

function deriveMasterKey(): Buffer | null {
  if (!MASTER_KEY_ENV) return null;
  // Accept either a 64-char hex key or derive a 32-byte key from a passphrase using SHA-256
  if (/^[0-9a-fA-F]{64}$/.test(MASTER_KEY_ENV)) {
    return Buffer.from(MASTER_KEY_ENV, 'hex');
  }
  return crypto.createHash('sha256').update(MASTER_KEY_ENV, 'utf8').digest();
}

export function isServerEncryptionConfigured(): boolean {
  return deriveMasterKey() !== null;
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function generateStorageKey(): string {
  return `vault_${Date.now()}_${crypto.randomBytes(16).toString('hex')}`;
}

export interface EncryptedBlobResult {
  buffer: Buffer;
  encryptionMode: 'server-aes-256-gcm' | 'none';
  encryptionIv: string | null;
  encryptionAuthTag: string | null;
  encryptionKeyWrap: string | null;
}

/**
 * Envelope encrypts a plaintext buffer using a unique per-file AES-256-GCM DEK
 * wrapped by VAULT_MASTER_KEY when configured in server environment secrets.
 */
export function maybeEncryptBufferServerSide(plain: Buffer): EncryptedBlobResult {
  const masterKey = deriveMasterKey();
  if (!masterKey) {
    return {
      buffer: plain,
      encryptionMode: 'none',
      encryptionIv: null,
      encryptionAuthTag: null,
      encryptionKeyWrap: null,
    };
  }

  const dek = crypto.randomBytes(32);
  const dataIv = crypto.randomBytes(12);
  const dataCipher = crypto.createCipheriv('aes-256-gcm', dek, dataIv);
  const ciphertext = Buffer.concat([dataCipher.update(plain), dataCipher.final()]);
  const dataTag = dataCipher.getAuthTag();

  // Wrap per-file DEK with master key using its own unique nonce
  const wrapIv = crypto.randomBytes(12);
  const wrapCipher = crypto.createCipheriv('aes-256-gcm', masterKey, wrapIv);
  const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
  const wrapTag = wrapCipher.getAuthTag();

  const keyWrapEnvelope = [
    wrapIv.toString('base64'),
    wrapTag.toString('base64'),
    wrappedDek.toString('base64'),
  ].join('.');

  return {
    buffer: ciphertext,
    encryptionMode: 'server-aes-256-gcm',
    encryptionIv: dataIv.toString('base64'),
    encryptionAuthTag: dataTag.toString('base64'),
    encryptionKeyWrap: keyWrapEnvelope,
  };
}

export function maybeDecryptBufferServerSide(params: {
  stored: Buffer;
  encryptionMode: string;
  encryptionIv: string | null;
  encryptionAuthTag: string | null;
  encryptionKeyWrap: string | null;
}): Buffer {
  if (params.encryptionMode !== 'server-aes-256-gcm') {
    return params.stored;
  }

  const masterKey = deriveMasterKey();
  if (!masterKey) {
    throw new Error('Server encryption master key is not configured for this encrypted file.');
  }
  if (!params.encryptionIv || !params.encryptionAuthTag || !params.encryptionKeyWrap) {
    throw new Error('Encryption metadata is incomplete for this file.');
  }

  const [wrapIvB64, wrapTagB64, wrappedDekB64] = params.encryptionKeyWrap.split('.');
  if (!wrapIvB64 || !wrapTagB64 || !wrappedDekB64) {
    throw new Error('Invalid key envelope format.');
  }

  const wrapDecipher = crypto.createDecipheriv(
    'aes-256-gcm',
    masterKey,
    Buffer.from(wrapIvB64, 'base64'),
  );
  wrapDecipher.setAuthTag(Buffer.from(wrapTagB64, 'base64'));
  const dek = Buffer.concat([
    wrapDecipher.update(Buffer.from(wrappedDekB64, 'base64')),
    wrapDecipher.final(),
  ]);

  const dataDecipher = crypto.createDecipheriv(
    'aes-256-gcm',
    dek,
    Buffer.from(params.encryptionIv, 'base64'),
  );
  dataDecipher.setAuthTag(Buffer.from(params.encryptionAuthTag, 'base64'));
  return Buffer.concat([dataDecipher.update(params.stored), dataDecipher.final()]);
}

export function generateShareToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashShareToken(token);
  return { token, tokenHash };
}

export function hashShareToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}
