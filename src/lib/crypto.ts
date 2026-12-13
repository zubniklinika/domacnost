// Volitelné šifrování záloh heslem (Web Crypto API: PBKDF2-SHA256 + AES-GCM 256).

export const KDF_ITERATIONS = 310_000;

export function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export interface EncryptionParams {
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
}

export async function encryptBytes(data: ArrayBuffer, password: string): Promise<{ payload: ArrayBuffer; params: EncryptionParams }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, KDF_ITERATIONS);
  const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  return {
    payload,
    params: {
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS, salt: toB64(salt) },
      cipher: { name: 'AES-GCM', iv: toB64(iv) },
    },
  };
}

export class WrongPasswordError extends Error {
  constructor() { super('Nesprávné heslo nebo poškozená záloha.'); }
}

export async function decryptBytes(payload: ArrayBuffer, password: string, params: EncryptionParams): Promise<ArrayBuffer> {
  const key = await deriveKey(password, fromB64(params.kdf.salt), params.kdf.iterations);
  try {
    return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(params.cipher.iv) as BufferSource }, key, payload);
  } catch {
    throw new WrongPasswordError();
  }
}
