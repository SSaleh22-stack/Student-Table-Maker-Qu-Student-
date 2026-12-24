/**
 * What the «الخطة الدراسية» page shows, worked out from a saved plan (lib/studyPlanStore.ts): which
 * track, its levels with their hours, the search, and the courses a course opens. No React Native
 * imports, so the tests can run it in Node.
 */
import { plansToShow, type PlanVersion } from './portal/planVersions.ts';
import { ELECTIVES, levelOrder, normalizeName, planCode, type PlanDetail } from './portal/plans.ts';
import { universityById } from './portal/universities.ts';

/** The plan the student picked, kept with its courses so it opens at once and without internet. */
export interface StudyPlan {
  /** University id (lib/portal/universities.ts) */
  uni: string;
  /** Where the portal lists the major; the student isn't asked for it (./portal/planMajors.ts) */
  campus: string;
  degree: string;
  collegeId: string;
  major: string;
  degreeLabel: string;
  collegeName: string;
  majorLabel: string;
  /** The major's plan, or one per track */
  versions: PlanVersion[];
  /** The track the student chose; null until they choose, and for a major without tracks */
  versionId: string | null;
  /** When the plan was read (ms); 0 when a source was missing, so the next visit reads it again */
  savedAt: number;
}

export interface PlanLevel {
  level: string;
  courses: PlanDetail[];
  /** null where the student takes only some of the courses: the electives, or a level they are mixed into */
  hours: number | null;
}

/** A saved plan older than this is read again when the page opens. */
export const REREAD_AFTER_MS = 7 * 24 * 3600_000;

/** The plan on the page: the major's, or the chosen track's; null while the student has to choose one. */
export function shownVersion(plan: Pick<StudyPlan, 'versions' | 'versionId'>): PlanVersion | null {
  if (plan.versions.length === 1) return plan.versions[0];
  return plan.versions.find((v) => v.id === plan.versionId) ?? null;
}

/** The plan's levels in order, the electives last. */
export function planLevels({ courses, mixedElectives }: Pick<PlanVersion, 'courses' | 'mixedElectives'>): PlanLevel[] {
  const levels = new Map<string, PlanDetail[]>();
  for (const c of courses) levels.set(c.level, [...(levels.get(c.level) ?? []), c]);
  return [...levels]
    .sort(([a], [b]) => levelOrder(a) - levelOrder(b))
    .map(([level, list]) => ({
      level,
      courses: list,
      hours: level === ELECTIVES || mixedElectives ? null : list.reduce((n, c) => n + (Number(c.hours) || 0), 0),
    }));
}

/** The levels with only the courses whose code or name has the query; levels without one are left out. */
export function searchLevels(levels: PlanLevel[], text: string): PlanLevel[] {
  const query = normalizeName(text).toUpperCase();
  if (!query) return levels;
  const code = planCode(query);
  return levels
    .map((l) => ({ ...l, courses: l.courses.filter((c) => c.code.includes(code) || normalizeName(c.name).toUpperCase().includes(query)) }))
    .filter((l) => l.courses.length > 0);
}

/** The courses that need this one first. */
export const opensAfter = (courses: PlanDetail[], code: string): PlanDetail[] => courses.filter((c) => c.requires?.includes(code));

const isText = (v: unknown): v is string => typeof v === 'string';

/** A saved plan as read back from the phone; null when it isn't one (or its university is gone). */
export function cleanStudyPlan(raw: unknown): StudyPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<StudyPlan>;
  if (![p.uni, p.campus, p.degree, p.collegeId, p.major].every(isText) || !p.major || !universityById(p.uni!)) return null;
  if (!Array.isArray(p.versions)) return null;
  const readable = p.versions.filter(
    (v) => v && isText(v.id) && Array.isArray(v.courses) && v.courses.length > 0 && v.courses.every((c) => c && isText(c.code) && isText(c.name) && isText(c.level)),
  );
  if (!readable.length) return null;
  const versions = plansToShow(readable);
  return {
    uni: p.uni!,
    campus: p.campus!,
    degree: p.degree!,
    collegeId: p.collegeId!,
    major: p.major,
    degreeLabel: isText(p.degreeLabel) ? p.degreeLabel : '',
    collegeName: isText(p.collegeName) ? p.collegeName : '',
    majorLabel: isText(p.majorLabel) && p.majorLabel ? p.majorLabel : p.major,
    versions,
    versionId: isText(p.versionId) ? p.versionId : null,
    savedAt: typeof p.savedAt === 'number' ? p.savedAt : 0,
  };
}
