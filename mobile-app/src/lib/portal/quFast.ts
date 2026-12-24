/**
 * QU's campuses, degrees, colleges, majors and offered sections for the watch and swap fields,
 * fast (the user, 13 Dec: "it takes too long to load the college, the department").
 *
 * - Campuses, degrees, colleges and majors come from the QU Student server's copy (one small read,
 *   ./backup.ts; refreshed every 48 hours, and these lists hardly ever change). QU's own page is read
 *   only when the copy has nothing for them. Each list is read once per app run.
 * - A major's sections are read from QU itself (open / closed must be current), once: a read for the
 *   latest term ('') also answers a later ask for that same term, and a read in flight is shared.
 *   The server's copy answers when QU can't be reached.
 */
import type { Course } from '../types';
import { loadBackupCourses, loadBackupDirectory, type BackupDirectory } from './backup.ts';
import { loadGuestCourses, type GuestCollege, type GuestLists, type GuestMajor, type GuestOption, type GuestPick } from './guest.ts';
import { loadLists, loadMajors } from './offered.ts';
import { copyMajors, readCampuses, taughtDegrees, type PlanMajors } from './planMajors.ts';
import { QU_ID, universityById } from './universities.ts';

const QU = universityById(QU_ID)!;
/** A course read is reused this long (open / closed changes, so not for long). */
const COURSES_FOR_MS = 3 * 60_000;

export interface QuMajors {
  colleges: GuestCollege[];
  majors: GuestMajor[];
}

export interface QuRead {
  courses: Course[];
  term: string;
  terms: GuestOption[];
}

let directory: Promise<BackupDirectory | null> | null = null;
const loadDirectory = (): Promise<BackupDirectory | null> => {
  directory ??= loadBackupDirectory().then((d) => {
    if (!d) directory = null;
    return d;
  });
  return directory;
};

let lists: Promise<GuestLists> | null = null;
/** The campuses and degrees. */
export function quLists(): Promise<GuestLists> {
  lists ??= loadDirectory()
    .then((d) => (d ? { campuses: d.campuses, degrees: d.degrees } : loadLists(QU)))
    .catch((e) => {
      lists = null;
      throw e;
    });
  return lists;
}

const majorsCache = new Map<string, Promise<QuMajors>>();
/** The colleges and majors of a campus and degree. */
export function quMajors(campus: string, degree: string): Promise<QuMajors> {
  const key = `${campus}|${degree}`;
  let p = majorsCache.get(key);
  if (!p) {
    p = loadDirectory().then(async (d) => {
      const kept = d?.majors[key];
      if (kept?.majors.length) return kept;
      try {
        return await loadMajors(QU, campus, degree);
      } catch (e) {
        if (kept) return kept;
        throw e;
      }
    });
    p.catch(() => majorsCache.delete(key));
    majorsCache.set(key, p);
  }
  return p;
}

/** For the study plan, which doesn't ask for the campus: the degrees that have majors. */
export async function quPlanDegrees(): Promise<GuestOption[]> {
  const copy = await loadDirectory();
  return copy ? taughtDegrees(copy) : (await quLists()).degrees;
}

/** For the study plan: a degree's majors at every campus. */
export async function quPlanMajors(degree: string): Promise<PlanMajors> {
  const copy = await loadDirectory();
  const kept = copy && copyMajors(copy, degree);
  if (kept) return kept;
  const { campuses } = await quLists();
  return readCampuses(campuses.map((c) => c.value), (campus) => quMajors(campus, degree));
}

const pickKey = (p: GuestPick) => `${p.campus}|${p.degree}|${p.collegeId}|${p.major}`;
const coursesCache = new Map<string, { at: number; read: Promise<QuRead> }>();

const readCourses = (pick: GuestPick, campusLabel?: string): Promise<QuRead> =>
  loadGuestCourses(pick, { campusLabel })
    .then((r) => ({ courses: r.courses, term: r.term, terms: r.terms }))
    .catch(async (e) => {
      const backup = await loadBackupCourses(pick);
      if (!backup) throw e;
      return { courses: backup.courses, term: backup.term, terms: backup.terms };
    });

/** A major's sections for a term ('' = the latest), read from QU once and shared. */
export async function quCourses(pick: GuestPick, campusLabel?: string): Promise<QuRead> {
  const base = pickKey(pick);
  const now = Date.now();
  const fresh = (k: string) => {
    const c = coursesCache.get(k);
    return c && now - c.at < COURSES_FOR_MS ? c.read : null;
  };
  const own = fresh(`${base}|${pick.term}`);
  if (own) return own;
  // The latest term's read (done or in flight) answers for that same term.
  if (pick.term) {
    const latest = fresh(`${base}|`);
    if (latest) {
      const r = await latest.catch(() => null);
      if (r && r.term === pick.term) return r;
    }
  }
  const read = readCourses(pick, campusLabel);
  coursesCache.set(`${base}|${pick.term}`, { at: now, read });
  read.then(
    (r) => {
      if (!pick.term && r.term) coursesCache.set(`${base}|${r.term}`, { at: now, read });
    },
    () => coursesCache.delete(`${base}|${pick.term}`),
  );
  return read;
}

/**
 * The terms to choose from, as soon as either the server's copy or QU answers (the copy is usually
 * first). Starts QU's read of the latest term at the same time, so picking it costs nothing more.
 */
export function quTerms(pick: Omit<GuestPick, 'term'>, campusLabel?: string): Promise<GuestOption[]> {
  const live = quCourses({ ...pick, term: '' }, campusLabel).then((r) => r.terms);
  const copy = loadBackupCourses({ ...pick, term: '' }).then((b) => (b?.terms.length ? b.terms : Promise.reject(new Error('no copy'))));
  return firstOf([copy, live]).catch(() => live);
}

/**
 * A major's sections when being a little behind doesn't matter (the swap form lists sections to pick,
 * not their open / closed state): the server's copy or QU, whichever answers first.
 */
export function quCoursesQuick(pick: GuestPick, campusLabel?: string): Promise<QuRead> {
  const live = quCourses(pick, campusLabel);
  const copy = loadBackupCourses(pick).then((b) => (b ? { courses: b.courses, term: b.term, terms: b.terms } : Promise.reject(new Error('no copy'))));
  return firstOf<QuRead>([copy, live]).catch(() => live);
}

/** The first promise to succeed (Promise.any, kept here so it doesn't depend on the engine). */
function firstOf<T>(ps: Promise<T>[]): Promise<T> {
  return new Promise((resolve, reject) => {
    let failed = 0;
    for (const p of ps) p.then(resolve, (e) => (++failed === ps.length ? reject(e) : undefined));
  });
}
