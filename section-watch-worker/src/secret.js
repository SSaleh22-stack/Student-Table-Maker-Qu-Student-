/**
 * The stored portal session is encrypted (AES-GCM) with SESSION_KEY, a Worker secret, so a copy of
 * the Durable Object's storage alone never holds a usable session. Device ids are kept only as a hash.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

let cached = null;
async function keyFrom(secret) {
  if (cached?.secret === secret) return cached.key;
  const raw = unb64(String(secret ?? '').trim());
  if (raw.length !== 32) throw new Error('SESSION_KEY must be 32 random bytes, base64');
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  cached = { secret, key };
  return key;
}

/** "iv.ciphertext", both base64. */
export async function seal(text, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(secret), enc.encode(text));
  return `${b64(iv)}.${b64(ct)}`;
}

/** The text, or null when it can't be opened (another key, damaged). */
export async function open(sealed, secret) {
  try {
    const [iv, ct] = String(sealed).split('.');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await keyFrom(secret), unb64(ct));
    return dec.decode(pt);
  } catch {
    return null;
  }
}

export async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
