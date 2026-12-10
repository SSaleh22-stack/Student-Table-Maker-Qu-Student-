/**
 * Reading the student's "المقررات المطروحة وفق الخطة" page with their portal session.
 *
 * The session is the cookies the app's portal web view holds for stu-gate (no password). Every
 * request sends them and takes back any the portal sets, so a renewed session is kept. Redirects
 * are followed by hand: one to MyQU's sign-in, Nafath or a login page means the session has ended.
 *
 * The page is read with the same extractor as the extension and the app (src/content/
 * extractCourses.ts), on a DOM from linkedom (Workers have no browser DOM).
 */
import { parseHTML } from 'linkedom';

import { extractCoursesFromDom } from '../../src/content/extractCourses.ts';

export const PORTAL_HOST = 'stu-gate.qu.edu.sa';
export const OFFERED_COURSES_URL =
  'https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces';

/** A phone's browser, so the portal serves the page it gives the app's web view. */
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

const MAX_REDIRECTS = 6;
const TIMEOUT_MS = 25_000;
const MAX_COOKIE_CHARS = 8_000;

/* ── Cookies ── */

/** "a=1; b=2" → Map { a → 1, b → 2 } (names and values as given). */
export function parseCookieHeader(header) {
  const jar = new Map();
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (name) jar.set(name, value);
  }
  return jar;
}

export const cookieHeader = (jar) => [...jar].map(([k, v]) => `${k}=${v}`).join('; ').slice(0, MAX_COOKIE_CHARS);

/** Whether a Set-Cookie for `domain` (or none) reaches stu-gate. */
const reachesPortal = (domain) => {
  if (!domain) return true;
  const d = domain.replace(/^\./, '').toLowerCase();
  return PORTAL_HOST === d || PORTAL_HOST.endsWith(`.${d}`);
};

/**
 * Applies a response's Set-Cookie headers to the jar, for a response from `host`. A cookie for
 * another host is left out; one expired by Max-Age or Expires is removed.
 */
export function applySetCookies(jar, setCookies, host, now = Date.now()) {
  for (const line of setCookies ?? []) {
    const [pair, ...attrs] = String(line).split(';');
    const i = pair.indexOf('=');
    if (i <= 0) continue;
    const name = pair.slice(0, i).trim();
    const value = pair.slice(i + 1).trim();
    let domain = null;
    let expired = false;
    for (const a of attrs) {
      const [k, ...rest] = a.split('=');
      const key = k.trim().toLowerCase();
      const v = rest.join('=').trim();
      if (key === 'domain') domain = v;
      else if (key === 'max-age' && Number(v) <= 0) expired = true;
      else if (key === 'expires') {
        const t = Date.parse(v);
        if (Number.isFinite(t) && t <= now) expired = true;
      }
    }
    // A host-only cookie from another QU site (MyQU) never goes to stu-gate.
    if (domain ? !reachesPortal(domain) : host !== PORTAL_HOST) continue;
    if (expired) jar.delete(name);
    else jar.set(name, value);
  }
  return jar;
}

/* ── The page ── */

const isUnder = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** A page that asks the student to sign in (MyQU, Nafath, a login path). */
export function isSignInUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  if (isUnder(host, 'iam.gov.sa') || host === 'myqu.qu.edu.sa') return true;
  return /login|logon|signin|sso|cas\//i.test(u.pathname);
}

const LOGOUT = /خروج|log ?out|sign ?out/i;

/**
 * What a page says: the sections on it, a sign-in page, or a page without sections (signed in, but
 * not the courses page).
 * @returns {{ kind: 'ok', courses: object[] } | { kind: 'signedOut' } | { kind: 'empty' }}
 */
export function readOffered(html, url) {
  if (isSignInUrl(url)) return { kind: 'signedOut' };
  const { document } = parseHTML(String(html));
  if (document.querySelector('input[type="password"]')) return { kind: 'signedOut' };

  // The extractor logs as it goes (in a browser console); keep course data out of the Worker's logs,
  // and give it the `window.location` it reads.
  const g = globalThis;
  const hadWindow = 'window' in g;
  const savedWindow = g.window;
  const log = console.log;
  const warn = console.warn;
  let courses = [];
  try {
    if (!hadWindow) g.window = { location: { href: url } };
    console.log = () => {};
    console.warn = () => {};
    courses = extractCoursesFromDom(document);
  } finally {
    console.log = log;
    console.warn = warn;
    if (!hadWindow) delete g.window;
    else g.window = savedWindow;
  }
  if (courses.length > 0) return { kind: 'ok', courses };

  const links = document.querySelectorAll('a, button, [onclick]');
  for (const el of links) {
    if (LOGOUT.test(el.textContent || '') || LOGOUT.test(el.getAttribute('href') || '') || LOGOUT.test(el.getAttribute('onclick') || '')) {
      return { kind: 'empty' };
    }
  }
  return { kind: 'signedOut' };
}

/**
 * Loads the offered courses page with the session.
 * @param {string} cookies  "name=value; …" for stu-gate
 * @returns {Promise<{ kind: 'ok', courses: object[], cookies: string } | { kind: 'signedOut' }
 *   | { kind: 'empty', cookies: string } | { kind: 'failed', reason: string }>}
 */
export async function fetchOffered(cookies, fetchImpl = fetch) {
  const jar = parseCookieHeader(cookies);
  let url = OFFERED_COURSES_URL;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const host = new URL(url).hostname.toLowerCase();
    if (isSignInUrl(url)) return { kind: 'signedOut' };
    // Only the university's own pages are ever requested, and only over https.
    if (!isUnder(host, 'qu.edu.sa') || new URL(url).protocol !== 'https:') return { kind: 'signedOut' };
    let res;
    try {
      res = await fetchImpl(url, {
        redirect: 'manual',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'ar,en;q=0.8',
          ...(host === PORTAL_HOST && jar.size ? { Cookie: cookieHeader(jar) } : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      return { kind: 'failed', reason: e?.name === 'TimeoutError' ? 'timeout' : 'network' };
    }
    const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    applySetCookies(jar, setCookies, host);

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return { kind: 'failed', reason: `redirect-${res.status}` };
      const next = new URL(location, url);
      // The portal sends some hops over plain http; the session only ever travels over https.
      if (next.protocol === 'http:' && isUnder(next.hostname.toLowerCase(), 'qu.edu.sa')) next.protocol = 'https:';
      url = next.toString();
      continue;
    }
    if (res.status === 401 || res.status === 403) return { kind: 'signedOut' };
    if (!res.ok) return { kind: 'failed', reason: `http-${res.status}` };

    const page = readOffered(await res.text(), url);
    if (page.kind === 'ok') return { kind: 'ok', courses: page.courses, cookies: cookieHeader(jar) };
    if (page.kind === 'empty') return { kind: 'empty', cookies: cookieHeader(jar) };
    return { kind: 'signedOut' };
  }
  return { kind: 'failed', reason: 'too-many-redirects' };
}
