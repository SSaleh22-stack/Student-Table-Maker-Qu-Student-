/**
 * The QU Student server's backup of the offered courses (section-watch-worker/src/backup.js), for
 * the no-sign-in import when the university's own pages can't be reached. The app always reads QU
 * first; only after that fails does it ask here. The server refreshes its copies every 48 hours and
 * never serves one older than 14 days (checked again here).
 *
 * Only public data travels: campus, degree and major in the request; offered sections and the study
 * plan in the answer. No student data, no sign-in.
 */
import type { Course } from '../types';
import type { GuestCollege, GuestLists, GuestMajor, GuestOption, GuestPick } from './guest.ts';
import type { Plan } from './plans.ts';

/** The same Worker as the section watch (lib/serverWatch.ts SECTION_WATCH_URL). */
export const BACKUP_URL = 'https://qu-student-section-watch.qasd-trips.workers.dev';
export const MAX_AGE_MS = 14 * 24 * 3600_000;
const TIMEOUT_MS = 20_000;

type Fetch = typeof fetch;

export interface BackupDirectory extends GuestLists {
  savedAt: number;
  /** By "campus|degree" */
  majors: Record<string, { colleges: GuestCollege[]; majors: GuestMajor[] }>;
}

export interface BackupCourses {
  /** When the server read these from QU (ms) */
  savedAt: number;
  terms: GuestOption[];
  term: string;
  courses: Course[];
  plan: Plan | null;
}

export const isFresh = (savedAt: unknown, now = Date.now()): savedAt is number =>
  typeof savedAt === 'number' && Number.isFinite(savedAt) && now - savedAt <= MAX_AGE_MS && savedAt <= now + 3600_000;

async function getJson(url: string, fetchImpl: Fetch): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const body = (await res.json()) as Record<string, unknown>;
    return body && body.ok === true ? body : null;
  } catch {
    return null;
  }
}

const isOptions = (v: unknown): v is GuestOption[] =>
  Array.isArray(v) && v.every((o) => o && typeof o.value === 'string' && typeof o.label === 'string');

/** The campuses, degrees and majors as the server last read them; null when it has none fresh. */
export async function loadBackupDirectory(fetchImpl: Fetch = fetch): Promise<BackupDirectory | null> {
  const body = await getJson(`${BACKUP_URL}/v1/backup/directory`, fetchImpl);
  if (!body || !isFresh(body.savedAt, Date.now()) || !isOptions(body.campuses) || !isOptions(body.degrees)) return null;
  if (!body.campuses.length || !body.degrees.length) return null;
  const majors = body.majors && typeof body.majors === 'object' ? (body.majors as BackupDirectory['majors']) : {};
  return { savedAt: body.savedAt as number, campuses: body.campuses, degrees: body.degrees, majors };
}

/** The server's last copy of a major's sections for a term (its latest term when that one isn't kept). */
export async function loadBackupCourses(pick: GuestPick, fetchImpl: Fetch = fetch): Promise<BackupCourses | null> {
  const q = new URLSearchParams({ campus: pick.campus, degree: pick.degree, college: pick.collegeId, major: pick.major, term: pick.term });
  const body = await getJson(`${BACKUP_URL}/v1/backup/courses?${q}`, fetchImpl);
  if (!body || !isFresh(body.savedAt, Date.now()) || !isOptions(body.terms) || typeof body.term !== 'string' || !Array.isArray(body.courses)) return null;
  const courses = (body.courses as Course[]).filter((c) => c && typeof c.id === 'string' && typeof c.code === 'string' && Array.isArray(c.days));
  if (!courses.length) return null;
  const plan = body.plan && typeof body.plan === 'object' && Array.isArray((body.plan as Plan).courses) ? (body.plan as Plan) : null;
  return { savedAt: body.savedAt as number, terms: body.terms, term: body.term, courses, plan };
}
