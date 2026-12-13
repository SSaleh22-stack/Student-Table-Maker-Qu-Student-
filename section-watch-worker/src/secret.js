/**
 * Phones are known only by a hash of the random id the app makes (never the id itself).
 */
const enc = new TextEncoder();

export async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
