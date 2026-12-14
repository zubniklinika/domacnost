/**
 * Šifrování synchronizace – stejné jako v aplikaci RODINA (rodina2026/src/sync/crypto.ts),
 * aby stejný kód rodiny dal stejný účet i stejný klíč.
 *
 * Z kódu rodiny (nebo e-mailu a hesla) se v zařízení odvodí (PBKDF2 → HKDF) dva nezávislé klíče:
 *  - přihlašovací tajemství, které se posílá serveru místo hesla,
 *  - šifrovací klíč AES-GCM, který zařízení nikdy neopustí.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();
export const KDF_ITERATIONS = 310_000;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

export async function deriveSyncKeys(email: string, password: string, iterations = KDF_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('rodina-sync-v1:' + normalizeEmail(email)), iterations }, base, 256,
  );
  const hk = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const hkdf = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(info) });
  const authSecret = hex(await crypto.subtle.deriveBits(hkdf('rodina-auth'), hk, 256));
  const key = await crypto.subtle.deriveKey(hkdf('rodina-data'), hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { authSecret, key };
}

function b64(u: Uint8Array) {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Zašifruje bajty: výstup = IV (12 B) + šifrový text. */
export async function encryptBytes(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data as BufferSource));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}

export async function decryptBytes(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) as BufferSource }, key, data.subarray(12) as BufferSource);
  return new Uint8Array(plain);
}

export async function encryptJson(key: CryptoKey, value: unknown): Promise<string> {
  return 'v1.' + b64(await encryptBytes(key, enc.encode(JSON.stringify(value))));
}

export async function decryptJson<T = unknown>(key: CryptoKey, payload: string): Promise<T> {
  if (!payload.startsWith('v1.')) throw new Error('Neznámý formát šifrovaných dat');
  return JSON.parse(dec.decode(await decryptBytes(key, unb64(payload.slice(3)))));
}

// ---------- Kód rodiny (stejný jako v RODINĚ) ----------
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Normalizovaný kód (bez mezer a pomlček, velká písmena) nebo null, pokud nemá správný tvar. */
export function normalizeFamilyCode(input: string): string | null {
  const c = input.toUpperCase().replace(/^RODINA/, '').replace(/[^0-9A-Z]/g, '');
  if (c.length !== 20 || [...c].some((ch) => !CODE_ALPHABET.includes(ch))) return null;
  return c;
}

/** Přihlašovací údaje odvozené z kódu (e-mail je jen identifikátor). */
export async function familyCodeCredentials(code: string) {
  const h = hex(await crypto.subtle.digest('SHA-256', enc.encode('rodina-kod:' + code)));
  return { email: `rodina-${h.slice(0, 16)}@rodina.invalid`, password: code };
}
