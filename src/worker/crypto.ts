const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function randomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function randomId(): string {
  return crypto.randomUUID();
}

/** Generates a readable random password (16 unambiguous chars, grouped by 4). */
export function randomPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const chars: string[] = [];
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 16; i += 1) {
    // Rejection sampling keeps the distribution uniform.
    let value = bytes[i];
    const limit = Math.floor(256 / alphabet.length) * alphabet.length;
    while (value >= limit) {
      const extra = new Uint8Array(1);
      crypto.getRandomValues(extra);
      value = extra[0];
    }
    chars.push(alphabet[value % alphabet.length]);
  }
  return chars.join('').match(/.{1,4}/g)!.join('-');
}

const PBKDF2_ITERATIONS = 100000;
const PBKDF2_PREFIX = 'pbkdf2_sha256';

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
  return `${PBKDF2_PREFIX}$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PBKDF2_PREFIX) return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 200000) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = base64ToBytes(parts[2]);
    expected = base64ToBytes(parts[3]);
  } catch {
    return false;
  }
  if (expected.length === 0) return false;
  try {
    const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
        key,
        expected.length * 8,
      ),
    );
    if (bits.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < bits.length; i += 1) diff |= bits[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const enc = encoder.encode(a);
  const encB = encoder.encode(b);
  const max = Math.max(enc.length, encB.length);
  let diff = enc.length ^ encB.length;
  for (let i = 0; i < max; i += 1) {
    diff |= (enc[i] ?? 0) ^ (encB[i] ?? 0);
  }
  return diff === 0;
}

async function importEncryptionKey(secret: string): Promise<CryptoKey> {
  let raw: Uint8Array;
  try {
    raw = base64ToBytes(secret.trim());
  } catch {
    throw new Error('SETTINGS_ENCRYPTION_KEY must be base64');
  }
  if (raw.length !== 32) throw new Error('SETTINGS_ENCRYPTION_KEY must decode to 32 bytes');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptSecret(plaintext: string, secret: string): Promise<string> {
  const key = await importEncryptionKey(secret);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(plaintext));
  return `v1.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptSecret(payload: string, secret: string): Promise<string> {
  const [version, ivB64, dataB64] = payload.split('.');
  if (version !== 'v1' || !ivB64 || !dataB64) throw new Error('Invalid encrypted payload');
  const key = await importEncryptionKey(secret);
  const iv = base64ToBytes(ivB64);
  const data = base64ToBytes(dataB64);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  return decoder.decode(plain);
}

export function hasEncryptionKey(envSecret: string | undefined): envSecret is string {
  if (!envSecret) return false;
  try {
    return base64ToBytes(envSecret.trim()).length === 32;
  } catch {
    return false;
  }
}
