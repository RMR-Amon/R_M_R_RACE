/**
 * Protected local storage.
 *
 * Nothing is written to localStorage in plain text: every value is obfuscated (XOR stream keyed by a
 * secret + base64) and sealed with a SHA-256 signature, and the storage key itself is a hash. A value
 * whose signature does not match (edited by hand in DevTools) is rejected and treated as missing.
 *
 * Note: this runs in the browser, so it stops casual tampering — it is not cryptographic secrecy.
 */

import { sha256 } from './sha256';

const SECRET = 'R_M_R_RACE::7f3c1e9a-save-seal::2026';
const VERSION = 'v2';

const utf8 = (s: string) => new TextEncoder().encode(s);

// ---------------------------------------------------------------- obfuscation

/** keystream derived from the secret by chained SHA-256 blocks */
function keystream(len: number, salt: string) {
  const out = new Uint8Array(len);
  let block = sha256(SECRET + salt);
  let pos = 0;
  while (pos < len) {
    for (let i = 0; i < 64 && pos < len; i += 2) out[pos++] = parseInt(block.slice(i, i + 2), 16);
    block = sha256(block + SECRET);
  }
  return out;
}

function toB64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** opaque storage key for a logical name */
export const storageKey = (name: string) => 'rmr_' + sha256(SECRET + '::key::' + name).slice(0, 24);

function seal(name: string, json: string) {
  const plain = utf8(json);
  const ks = keystream(plain.length, name);
  for (let i = 0; i < plain.length; i++) plain[i] ^= ks[i];
  const body = toB64(plain);
  const sig = sha256(SECRET + '|' + name + '|' + VERSION + '|' + body);
  return `${VERSION}.${body}.${sig}`;
}

function unseal(name: string, raw: string): string | null {
  const [ver, body, sig] = raw.split('.');
  if (ver !== VERSION || !body || !sig) return null;
  if (sha256(SECRET + '|' + name + '|' + VERSION + '|' + body) !== sig) return null;
  const bytes = fromB64(body);
  const ks = keystream(bytes.length, name);
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= ks[i];
  return new TextDecoder().decode(bytes);
}

// ---------------------------------------------------------------- public API

/**
 * A sealed string for carrying data from one page of the game to another (for example the
 * website → the LAN host's page, which has its own storage). Same protection as stored values:
 * a hand-made or edited string fails the signature check.
 */
export function sealTransfer(name: string, value: unknown): string {
  return seal('transfer:' + name, JSON.stringify(value));
}

export function unsealTransfer<T>(name: string, raw: string): T | null {
  try {
    const json = unseal('transfer:' + name, raw);
    return json ? (JSON.parse(json) as T) : null;
  } catch {
    return null;
  }
}

/** Reads a protected value; returns null if missing, unreadable or tampered with */
export function secureGet<T>(name: string): T | null {
  try {
    const raw = localStorage.getItem(storageKey(name));
    if (!raw) return null;
    const json = unseal(name, raw);
    return json ? (JSON.parse(json) as T) : null;
  } catch {
    return null;
  }
}

export function secureSet(name: string, value: unknown) {
  try {
    localStorage.setItem(storageKey(name), seal(name, JSON.stringify(value)));
  } catch {
    /* storage unavailable (private mode / quota) — keep the data in memory only */
  }
}

/** true when a value exists under the name but failed its signature check */
export function secureTampered(name: string): boolean {
  try {
    const raw = localStorage.getItem(storageKey(name));
    return !!raw && unseal(name, raw) === null;
  } catch {
    return false;
  }
}

/** One-time migration of an old plain-text entry into protected storage */
export function migratePlain<T>(legacyKey: string, name: string): T | null {
  try {
    const raw = localStorage.getItem(legacyKey);
    if (!raw) return null;
    localStorage.removeItem(legacyKey);
    const value = JSON.parse(raw) as T;
    secureSet(name, value);
    return value;
  } catch {
    return null;
  }
}
