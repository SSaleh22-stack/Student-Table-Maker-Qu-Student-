/**
 * A copy of the offered courses page that the student saved in their own browser (Chrome on
 * Android: ⋮ → Download, which writes an .mhtml file), so the app can read the courses without
 * the student signing in inside the app.
 *
 * Pure functions (no React Native), so they run in the Node tests too.
 */

/** File names a saved web page comes with. */
const PAGE_NAME = /\.(mhtml|mht|html|htm)$/i;

/** MIME types a saved web page comes with (Chrome reports .mhtml as multipart/related). */
const PAGE_MIME = /^(multipart\/related|application\/x-mimearchive|text\/html|application\/xhtml\+xml)\b/i;

/** True when the name or MIME type says the file is a saved web page. */
export function isSavedPageFile(name?: string | null, mimeType?: string | null): boolean {
  return (!!name && PAGE_NAME.test(name.trim())) || (!!mimeType && PAGE_MIME.test(mimeType.trim()));
}

/** True when the first bytes of a file (as text) look like a saved web page (MHTML or HTML). */
export function looksLikeSavedPage(head: string): boolean {
  const start = head.replace(/^﻿/, '').trimStart().slice(0, 2048);
  if (/^(<!doctype html|<html[\s>])/i.test(start)) return true;
  // MHTML: mail-style headers ("From: <Saved by Blink>", "MIME-Version: 1.0", …) with a multipart/related body.
  return /^[A-Za-z-]+:/.test(start) && /content-type:\s*multipart\/related/i.test(start);
}

/** Decodes UTF-8 bytes (Hermes may have no TextDecoder). Invalid sequences become U+FFFD. */
export function utf8Decode(bytes: ArrayLike<number>): string {
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8').decode(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
    } catch {
      // Fall through to the manual decoder.
    }
  }
  let out = '';
  const n = bytes.length;
  let i = 0;
  const chunk: number[] = [];
  const flush = () => {
    out += String.fromCodePoint(...chunk);
    chunk.length = 0;
  };
  while (i < n) {
    const b = bytes[i];
    let cp = 0xfffd;
    let len = 1;
    if (b < 0x80) cp = b;
    else if (b >= 0xc2 && b < 0xe0) len = 2;
    else if (b >= 0xe0 && b < 0xf0) len = 3;
    else if (b >= 0xf0 && b < 0xf5) len = 4;
    if (len > 1) {
      if (i + len > n) {
        len = 1;
      } else {
        cp = b & (0xff >> (len + 1));
        for (let k = 1; k < len; k++) {
          const c = bytes[i + k];
          if ((c & 0xc0) !== 0x80) {
            cp = 0xfffd;
            len = k;
            break;
          }
          cp = (cp << 6) | (c & 0x3f);
        }
      }
    }
    chunk.push(cp);
    i += len;
    if (chunk.length >= 4096) flush();
  }
  flush();
  return out;
}

/** Quoted-printable (RFC 2045) to text: "=D8=A7" bytes are read as UTF-8, "=\n" joins lines. */
export function decodeQuotedPrintable(s: string): string {
  const body = s.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body.charCodeAt(i);
    if (ch === 0x3d /* = */ && /^[0-9A-Fa-f]{2}$/.test(body.slice(i + 1, i + 3))) {
      bytes.push(parseInt(body.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (ch < 0x80) {
      bytes.push(ch);
    } else {
      // Not valid in quoted-printable, but keep the character (as UTF-8) rather than lose it.
      const cp = body.codePointAt(i) ?? 0xfffd;
      if (cp > 0xffff) i++;
      for (const hex of encodeURIComponent(String.fromCodePoint(cp)).split('%').slice(1)) bytes.push(parseInt(hex, 16));
    }
  }
  return utf8Decode(bytes);
}

function decodeBase64(s: string): string {
  const bin = atob(s.replace(/[^A-Za-z0-9+/=]/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return utf8Decode(bytes);
}

/** Splits a MIME entity into its header block and body. */
function splitEntity(entity: string): { headers: string; body: string } {
  const m = /\r?\n\r?\n/.exec(entity);
  if (!m) return { headers: entity, body: '' };
  return { headers: entity.slice(0, m.index), body: entity.slice(m.index + m[0].length) };
}

/** A header's value, with folded (continued) lines joined. */
function header(headers: string, name: string): string {
  const unfolded = headers.replace(/\r?\n[ \t]+/g, ' ');
  const m = new RegExp(`^${name}:[ \\t]*(.*)$`, 'im').exec(unfolded);
  return m ? m[1].trim() : '';
}

/**
 * The HTML of a saved page: the text/html part of an MHTML file, or the file itself when it is
 * plain HTML. Returns null when the text is neither.
 */
export function htmlFromSavedPage(text: string): string | null {
  const src = text.replace(/^﻿/, '');
  const start = src.trimStart();
  if (/^(<!doctype html|<html[\s>]|<head[\s>]|<body[\s>])/i.test(start)) return start;

  const { headers, body } = splitEntity(start);
  const type = header(headers, 'Content-Type');
  if (!/^multipart\/related/i.test(type)) return null;
  const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1]?.trim();
  if (!boundary) return null;

  for (const part of body.split(`--${boundary}`)) {
    const p = splitEntity(part.replace(/^\r?\n/, ''));
    if (!/^text\/html\b/i.test(header(p.headers, 'Content-Type'))) continue;
    const encoding = header(p.headers, 'Content-Transfer-Encoding').toLowerCase();
    try {
      if (encoding === 'quoted-printable') return decodeQuotedPrintable(p.body);
      if (encoding === 'base64') return decodeBase64(p.body);
    } catch {
      return null;
    }
    return p.body;
  }
  return null;
}
