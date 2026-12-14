/**
 * What the website (qustudent.net, web-app/) needs from this Worker's public GET routes: a browser
 * there may read them (CORS), and the questions it sends are checked here. No imports from the
 * Workers runtime, so the tests can run it in Node.
 */
import { universityById } from '../../mobile-app/src/lib/portal/universities.ts';

/** The website's addresses (and a local dev server), whose pages may read the public routes. */
const ORIGINS = new Set(['https://qustudent.net', 'https://www.qustudent.net', 'https://ssaleh22-stack.github.io']);
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/** The Origin to allow, or null when the page asking isn't the website's. */
export const allowedOrigin = (origin) => (origin && (ORIGINS.has(origin) || LOCAL.test(origin)) ? origin : null);

/** CORS headers for a public route's answer to `origin`. */
export function corsHeaders(origin) {
  const allowed = allowedOrigin(origin);
  return allowed ? { 'Access-Control-Allow-Origin': allowed, Vary: 'Origin' } : { Vary: 'Origin' };
}

/** A response with CORS headers added for `origin`. */
export function withCors(response, origin) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders(origin))) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** The answer to a CORS preflight (the website sends plain GETs, so browsers rarely ask). */
export const preflight = (origin) =>
  new Response(null, {
    status: 204,
    headers: { ...corsHeaders(origin), 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'Accept', 'Access-Control-Max-Age': '86400' },
  });

/** A university the website's import may read: one on the system's list with a public page (not Prince Sattam's). */
export function webUniversity(id) {
  const uni = universityById(id ?? '');
  return uni && !uni.signInOnly ? uni : null;
}

/** At most this many sections' times per request (KSU: one request to the university each). */
export const MAX_TIMES = 30;

/** A section as the times route names it: code, section and activity (a row's place can move). */
export const sectionKey = (c) => `${c.code}|${c.section}|${c.activity ?? ''}`;

/**
 * The question in a /v1/offered/… URL: the university, and the fields the route needs. null when
 * something needed is missing.
 *   lists    u
 *   majors   u campus degree
 *   courses  u campus degree college major [term campusLabel]
 *   plan     u campus degree college major degreeLabel [collegeName]
 *   times    u campus degree college major term [campusLabel] s=CODE|SECTION|ACTIVITY (1 to MAX_TIMES)
 */
export function readQuery(route, url) {
  const q = (name, max = 120) => (url.searchParams.get(name) ?? '').slice(0, max).trim();
  const uni = webUniversity(q('u', 20));
  if (!uni) return null;
  if (route === 'lists') return { uni };
  const campus = q('campus', 20);
  const degree = q('degree', 20);
  if (!campus || !degree) return null;
  if (route === 'majors') return { uni, campus, degree };
  const pick = { campus, degree, collegeId: q('college', 20), major: q('major'), term: q('term', 20) };
  if (!pick.collegeId || !pick.major) return null;
  const campusLabel = q('campusLabel');
  if (route === 'courses') return { uni, pick, campusLabel };
  if (route === 'plan') {
    const degreeLabel = q('degreeLabel');
    return degreeLabel ? { uni, pick, degreeLabel, collegeName: q('collegeName') } : null;
  }
  if (route === 'times') {
    const sections = [...new Set(url.searchParams.getAll('s').map((s) => s.slice(0, 200)))].filter((s) => s.split('|').length === 3);
    if (!pick.term || !sections.length || sections.length > MAX_TIMES) return null;
    return { uni, pick, campusLabel, sections };
  }
  return null;
}
