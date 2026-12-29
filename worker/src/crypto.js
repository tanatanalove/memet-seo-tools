import { PBKDF2_ITERATIONS } from './config.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(input)));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

export function timingSafeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function timingSafeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return timingSafeEqualBytes(encoder.encode(a), encoder.encode(b));
}

export async function hashPassword(password, saltBytes = null, iterations = PBKDF2_ITERATIONS) {
  const salt = saltBytes ?? crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  return {
    algorithm: 'PBKDF2-SHA256',
    iterations,
    salt: toBase64Url(salt),
    hash: toBase64Url(new Uint8Array(derived)),
  };
}

export async function verifyPassword(password, stored) {
  if (!stored || stored.algorithm !== 'PBKDF2-SHA256' || !stored.salt || !stored.hash) return false;
  if (typeof password !== 'string' || password.length === 0) return false;
  const iterations = Number(stored.iterations) || PBKDF2_ITERATIONS;
  if (iterations < 10_000 || iterations > PBKDF2_ITERATIONS) return false;
  const saltBytes = fromBase64Url(stored.salt);
  const expected = fromBase64Url(stored.hash);
  const actualObj = await hashPassword(password, saltBytes, iterations);
  const actual = fromBase64Url(actualObj.hash);
  return timingSafeEqualBytes(actual, expected);
}

// AES-256-GCM encryption for Google OAuth tokens stored in KV
async function importAesKey(base64UrlKey) {
  const raw = fromBase64Url(base64UrlKey);
  if (raw.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (256-bit).');
  }
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptJson(obj, base64UrlKey) {
  const key = await importAesKey(base64UrlKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify(obj));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext));
  return {
    alg: 'AES-256-GCM',
    iv: toBase64Url(iv),
    ct: toBase64Url(ciphertext),
  };
}

export async function decryptJson(payload, base64UrlKey) {
  if (!payload || payload.alg !== 'AES-256-GCM' || !payload.iv || !payload.ct) {
    throw new Error('Invalid encrypted payload format.');
  }
  const key = await importAesKey(base64UrlKey);
  const iv = fromBase64Url(payload.iv);
  const ct = fromBase64Url(payload.ct);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return JSON.parse(decoder.decode(plaintext));
}

export function isValidEncryptionKey(base64UrlKey) {
  if (typeof base64UrlKey !== 'string' || base64UrlKey.trim().length < 40) return false;
  try {
    return fromBase64Url(base64UrlKey.trim()).length === 32;
  } catch {
    return false;
  }
}
