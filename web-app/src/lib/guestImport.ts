/**
 * «استيراد المقررات» without signing in (components/guest/GuestImport.tsx): a university's public
 * «المقررات المطروحة» page, as the app's no-sign-in import reads it.
 *
 * A browser can't read the universities' pages from qustudent.net (they don't allow other sites),
 * so the QU Student server reads them right then with the app's own readers and answers here
 * (section-watch-worker/src/offered.js). For QU, when stu-gate can't be read, the server's backup
 * copy (section-watch-worker/src/backup.js, 14 days at most) is offered instead.
 *
 * The universities, their search and the study plan helpers are the app's own
 * (mobile-app/src/lib/portal), so the website and the app list the same ones.
 */
import type { Course } from '../types';
import type { GuestCollege, GuestFailure, GuestMajor, GuestOption, GuestPick } from '../../../mobile-app/src/lib/portal/guest.ts';
import type { Plan } from '../../../mobile-app/src/lib/portal/plans.ts';
import { QU_ID, UNIVERSITIES, type University } from '../../../mobile-app/src/lib/portal/universities.ts';

export { ELECTIVES, levelOrder, normalizeName, planCode, type Plan, type PlanCourse } from '../../../mobile-app/src/lib/portal/plans.ts';
export { pickerOrder, searchUniversities } from '../../../mobile-app/src/lib/portal/universitySearch.ts';
export type { GuestCollege, GuestMajor, GuestOption, GuestPick, University };
export { QU_ID };

/** The QU Student server (VITE_QU_SERVER_URL in .env.development.local points a dev build at a local one) */
const SERVER_URL: string = (import.meta.env.VITE_QU_SERVER_URL as string | undefined) || 'https://qu-student-section-watch.qasd-trips.workers.dev';
const TIMEOUT_MS = 70_000;
/** A saved copy older than this is never used */
const MAX_AGE_MS = 14 * 24 * 3600_000;

/**
 * Universities the QU Student server can't reach (checked 14 December 2026): their portals refuse
 * connections from Cloudflare's servers, in Europe and the Middle East alike (King Saud, Bisha,
 * Vision, Al-Rayan, the Royal Commission), or show a bot check (Majmaah). The phone app reads them
 * itself from Saudi Arabia. Take an id out to show it again once the server can read it
 * (`/v1/offered/lists?u=ID` answers ok).
 */
export const WEB_HIDDEN = new Set(['ksu', 'ub', 'vision', 'amc', 'rcjy', 'mu']);

/**
 * Of WEB_HIDDEN, the ones the website still lists, sending the student to the app, which reads them
 * from the phone (the user's choice, 14 December 2026: King Saud only; the others the app hides too).
 */
export const APP_ONLY = new Set(['ksu']);

/** Whether the website sends this university's students to the app instead of importing. */
export const viaApp = (u: University): boolean => APP_ONLY.has(u.id);

/**
 * The universities the website's import offers: the app's list but Prince Sattam, whose public page
 * lists no sections (the app imports it by signing in only), and WEB_HIDDEN but APP_ONLY.
 */
export const WEB_UNIVERSITIES: University[] = UNIVERSITIES.filter((u) => !u.signInOnly && (!WEB_HIDDEN.has(u.id) || APP_ONLY.has(u.id)));

/** Each university's logo (the app's own files, mobile-app/assets/universities) */
const LOGO_FILES = import.meta.glob('../../../mobile-app/assets/universities/*.{png,svg,webp,jpg}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;
export const LOGOS: Record<string, string> = Object.fromEntries(
  Object.entries(LOGO_FILES).map(([path, url]) => [path.split('/').pop()!.replace(/\.[a-z]+$/, ''), url]),
);
/** White logos, shown on a dark tile */
export const DARK_LOGOS = new Set(['jic']);

/** network: no answer; portal: an answer that can't be read; noMajor: the major left the list; closed: the page is kept from guests; busy: too many asks */
export type Failure = GuestFailure | 'busy';
const FAILURES: Failure[] = ['network', 'portal', 'noMajor', 'closed', 'busy'];

export class ImportError extends Error {
  readonly kind: Failure;

  constructor(kind: Failure) {
    super(kind);
    this.kind = kind;
  }
}

export const failureOf = (e: unknown): Failure => (e instanceof ImportError ? e.kind : 'portal');

type Query = Record<string, string | string[]>;

function queryString(q: Query): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) for (const one of Array.isArray(v) ? v : [v]) params.append(k, one);
  return params.toString();
}

async function getJson(path: string, q: Query): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`${SERVER_URL}${path}?${queryString(q)}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ImportError('network');
  }
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (body?.ok === true) return body;
  const error = body?.error as Failure | undefined;
  throw new ImportError(error && FAILURES.includes(error) ? error : res.status === 429 ? 'busy' : 'portal');
}

const pickQuery = (uni: University, p: GuestPick) => ({ u: uni.id, campus: p.campus, degree: p.degree, college: p.collegeId, major: p.major, term: p.term });

export interface Lists {
  campuses: GuestOption[];
  degrees: GuestOption[];
}

export interface Majors {
  colleges: GuestCollege[];
  majors: GuestMajor[];
}

export interface OfferedCourses {
  terms: GuestOption[];
  /** The term these sections are for */
  term: string;
  courses: Course[];
  /** KSU: the sections come without times; read them for the chosen courses (loadTimes) */
  needsTimes: boolean;
}

/** The campuses and degrees. */
export async function loadLists(uni: University): Promise<Lists> {
  const b = await getJson('/v1/offered/lists', { u: uni.id });
  return { campuses: b.campuses as GuestOption[], degrees: b.degrees as GuestOption[] };
}

/** The colleges and majors of a campus and degree. */
export async function loadMajors(uni: University, campus: string, degree: string): Promise<Majors> {
  const b = await getJson('/v1/offered/majors', { u: uni.id, campus, degree });
  return { colleges: b.colleges as GuestCollege[], majors: b.majors as GuestMajor[] };
}

/** A major's sections for a term (the latest when `pick.term` is empty), and the terms to choose from. */
export async function loadCourses(uni: University, pick: GuestPick, campusLabel: string): Promise<OfferedCourses> {
  const b = await getJson('/v1/offered/courses', { ...pickQuery(uni, pick), campusLabel });
  return { terms: b.terms as GuestOption[], term: b.term as string, courses: b.courses as Course[], needsTimes: b.needsTimes === true };
}

/** A major's study plan; null when the university publishes none (never throws). */
export async function loadPlan(uni: University, pick: GuestPick, degreeLabel: string, collegeName: string): Promise<Plan | null> {
  try {
    const b = await getJson('/v1/offered/plan', { ...pickQuery(uni, { ...pick, term: '' }), degreeLabel, collegeName });
    const plan = b.plan as Plan | null;
    return plan && Array.isArray(plan.courses) && plan.courses.length ? plan : null;
  } catch {
    return null;
  }
}

/** The server reads at most this many sections' times per ask (KSU: one request each to the university) */
const TIMES_BATCH = 30;

const sectionKey = (c: Course) => `${c.code}|${c.section}|${c.activity ?? ''}`;

/**
 * KSU: the times (and instructor, exam) of these sections, read in batches; `onProgress` after each.
 * Sections whose details couldn't be read come back as they were, counted in `missing`.
 */
export async function loadTimes(
  uni: University,
  pick: GuestPick,
  campusLabel: string,
  sections: Course[],
  onProgress: (done: number, total: number) => void,
): Promise<{ courses: Course[]; missing: number }> {
  const read = new Map<string, Course>();
  let missing = 0;
  onProgress(0, sections.length);
  for (let i = 0; i < sections.length; i += TIMES_BATCH) {
    const batch = sections.slice(i, i + TIMES_BATCH);
    const b = await getJson('/v1/offered/times', { ...pickQuery(uni, pick), campusLabel, s: batch.map(sectionKey) });
    for (const c of b.courses as Course[]) read.set(sectionKey(c), c);
    missing += Number(b.missing) || 0;
    onProgress(Math.min(sections.length, i + batch.length), sections.length);
  }
  return { courses: sections.map((s) => (read.has(sectionKey(s)) ? { ...read.get(sectionKey(s))!, id: s.id } : s)), missing };
}

/* ── QU's backup copy on the server ── */

const isFresh = (savedAt: unknown, now = Date.now()): savedAt is number =>
  typeof savedAt === 'number' && Number.isFinite(savedAt) && now - savedAt <= MAX_AGE_MS && savedAt <= now + 3600_000;

export interface BackupDirectory extends Lists {
  savedAt: number;
  /** "campus|degree" → its colleges and majors */
  majors: Record<string, Majors>;
}

export interface BackupCourses {
  savedAt: number;
  terms: GuestOption[];
  term: string;
  courses: Course[];
  plan: Plan | null;
}

/** QU's campuses, degrees and majors as the server last read them; null when it has none fresh. */
export async function loadBackupDirectory(): Promise<BackupDirectory | null> {
  try {
    const b = await getJson('/v1/backup/directory', {});
    if (!isFresh(b.savedAt) || !Array.isArray(b.campuses) || !Array.isArray(b.degrees) || !b.campuses.length) return null;
    return { savedAt: b.savedAt, campuses: b.campuses, degrees: b.degrees, majors: (b.majors ?? {}) as Record<string, Majors> };
  } catch {
    return null;
  }
}

/** The server's last copy of a QU major's sections for a term (its latest kept term otherwise). */
export async function loadBackupCourses(pick: GuestPick): Promise<BackupCourses | null> {
  try {
    const b = await getJson('/v1/backup/courses', { campus: pick.campus, degree: pick.degree, college: pick.collegeId, major: pick.major, term: pick.term });
    if (!isFresh(b.savedAt) || !Array.isArray(b.terms) || typeof b.term !== 'string' || !Array.isArray(b.courses)) return null;
    const courses = (b.courses as Course[]).filter((c) => c && typeof c.id === 'string' && typeof c.code === 'string' && Array.isArray(c.days));
    if (!courses.length) return null;
    const plan = b.plan && Array.isArray((b.plan as Plan).courses) ? (b.plan as Plan) : null;
    return { savedAt: b.savedAt, terms: b.terms as GuestOption[], term: b.term, courses, plan };
  } catch {
    return null;
  }
}

/* ── Kept in this browser ── */

const LAST_KEY = 'qu-student-import-university';
const PICKED_KEY = 'qu-student-import-courses';

/** The university picked last time (its id), shown second with «آخر استخدام». */
export function lastUniversity(): string | null {
  try {
    const id = localStorage.getItem(LAST_KEY);
    return id && WEB_UNIVERSITIES.some((u) => u.id === id) ? id : null;
  } catch {
    return null;
  }
}

export function rememberUniversity(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    /* private mode: nothing kept */
  }
}

/** The courses ticked last time, by university and major. */
export function pickedBefore(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(PICKED_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

export function rememberPicked(all: Record<string, string[]>): void {
  try {
    localStorage.setItem(PICKED_KEY, JSON.stringify(all));
  } catch {
    /* private mode: nothing kept */
  }
}
