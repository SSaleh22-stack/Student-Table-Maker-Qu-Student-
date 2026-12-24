/**
 * A major's study plan for the «الخطة الدراسية» page (app/study-plan.tsx), with all that the
 * university says about each course.
 *
 * QU has two sources (./plans.ts), and they can hold different versions of the same plan:
 * - the college website: one version per track, with theory and lab hours and the prerequisites;
 * - stu-gate: the version of each college the major is listed under, with its first term and total
 *   hours, but no prerequisites.
 * A version found in both is shown once, with the website's courses and stu-gate's first term.
 * Two versions of a major are often the same courses over 8 levels or over 12. The page shows one
 * plan and no version number (the user's choice, December 2026): see `plansToShow`.
 *
 * stu-gate doesn't say which courses are electives: it lists them all in one of the levels (27
 * courses in History's first). The website does say, so its electives are taken out of stu-gate's
 * levels; for a major without a page there, the version is marked `mixedElectives`.
 * The other universities (./edugate.ts) have one source, without prerequisites.
 *
 * Only public pages are read; no sign-in.
 */
import { loadClassicEditions } from './edugate.ts';
import { GuestError, type Fetch } from './guest.ts';
import { twice } from './offered.ts';
import { ELECTIVES, namedTrack, normalizeName, programPage, readWebsiteTracks, stuGateEditions, unique, type Plan, type PlanDetail, type StuGateEdition, type WebsiteTrack } from './plans.ts';
import type { University } from './universities.ts';

export interface PlanVersion {
  /** Tells a major's versions apart, also after they are read again */
  id: string;
  /** QU's «رقم الإصدار»: "371" */
  number?: string;
  /** The track, when the major has several and its name doesn't say which */
  track?: string;
  /** The college the portal lists this version under */
  college?: string;
  /** The first term of the students on it, as the portal writes it */
  from?: string;
  source: Plan['source'];
  total?: number;
  required?: number;
  elective?: number;
  /** Whether the source gives prerequisites: without them nothing is said about a course's */
  prerequisites: boolean;
  /** The electives are among the levels' courses and can't be told apart */
  mixedElectives?: boolean;
  /** Each course once, in the plan's order */
  courses: PlanDetail[];
}

export interface PlanRead {
  /** The major's plan, or one per track for the student to choose from; empty when none is published */
  versions: PlanVersion[];
  /** False when a source couldn't be read, so the plan may be another version's */
  complete: boolean;
}

export interface PlanPick {
  campus: string;
  degree: string;
  collegeId: string;
  major: string;
}

/** «هندسة كهربائية – مسار هندسة القوى الكهربائية» → «مسار هندسة القوى الكهربائية» */
export const trackLabel = (name: string): string => name.split(/\s+[–—-]\s+/).pop()!.trim();

const versionId = (v: Pick<PlanVersion, 'source' | 'number' | 'track' | 'college' | 'from'>): string =>
  v.source === 'portal' ? `portal:${v.from ?? ''}` : [v.source, v.number ?? '', v.track ?? '', v.source === 'stu-gate' ? (v.college ?? '') : ''].join(':');

const version = (v: Omit<PlanVersion, 'id'>): PlanVersion => ({ id: versionId(v), ...v });

/** A stu-gate version, with what the website says about the same courses. */
function portalVersion(e: StuGateEdition, tracks: WebsiteTrack[]): PlanVersion {
  const onWebsite = tracks.flatMap((t) => t.courses);
  const required = new Set(onWebsite.filter((c) => c.level !== ELECTIVES).map((c) => c.code));
  const electives = new Set(onWebsite.filter((c) => c.level === ELECTIVES && !required.has(c.code)).map((c) => c.code));
  // The same courses in other levels: their prerequisites and theory and lab hours hold here too.
  const known = new Map(onWebsite.map((c) => [c.code, c]));
  const same = e.courses.every((c) => known.has(c.code));
  const courses = e.courses.map((c): PlanDetail => {
    const w = same ? known.get(c.code) : undefined;
    return { ...c, level: electives.has(c.code) ? ELECTIVES : c.level, ...(w && { theory: w.theory, lab: w.lab, requires: w.requires }) };
  });
  const inLevels = courses.filter((c) => c.level !== ELECTIVES).reduce((n, c) => n + (Number(c.hours) || 0), 0);
  const mixed = !!e.hours && inLevels > e.hours;
  const split = !mixed && !!e.hours && courses.some((c) => c.level === ELECTIVES);
  return version({
    number: e.edition ? String(e.edition) : undefined,
    college: e.college || undefined,
    from: e.from,
    source: 'stu-gate',
    total: e.hours,
    required: split ? inLevels : undefined,
    elective: split ? e.hours! - inLevels : undefined,
    prerequisites: same,
    mixedElectives: mixed || undefined,
    courses,
  });
}

/**
 * QU's two sources in one list: the version of the college the student picked first, then the
 * website's, then those of the other colleges the major is listed under.
 */
export function mergeQuVersions(tracks: WebsiteTrack[], editions: StuGateEdition[], pick: Pick<PlanPick, 'major' | 'collegeId'>): PlanVersion[] {
  const withPlan = tracks.filter((t) => t.courses.length > 0);
  const named = withPlan.length > 1 ? namedTrack(withPlan, pick.major) : undefined;
  const shown = named ? [named] : withPlan;
  const firstTerm = (number: string | undefined) => editions.find((e) => String(e.edition) === number)?.from;

  const website = shown.map((t) =>
    version({
      number: t.version,
      track: shown.length > 1 && normalizeName(t.name) !== normalizeName(pick.major) ? trackLabel(t.name) : undefined,
      from: firstTerm(t.version),
      source: 'website',
      total: t.total,
      required: t.required,
      elective: t.elective,
      prerequisites: true,
      courses: unique(t.courses),
    }),
  );
  const onWebsite = new Set(website.map((v) => v.number));
  const seen = new Set<string>();
  const portal: { own: boolean; v: PlanVersion }[] = [];
  for (const e of editions) {
    const number = e.edition ? String(e.edition) : undefined;
    // The same version under a second college is the same plan.
    if ((number && onWebsite.has(number)) || seen.has(number ?? '')) continue;
    seen.add(number ?? '');
    portal.push({
      own: e.collegeId === pick.collegeId,
      v: portalVersion(e, withPlan),
    });
  }
  return [...portal.filter((p) => p.own), ...website.map((v) => ({ v })), ...portal.filter((p) => !p.own)].map((p) => p.v);
}

/**
 * What the page keeps of a major's versions: the first, or one per track when the major has several.
 * stu-gate's version of a major with tracks is often only the part before them (104 of Electrical
 * Engineering's 160 hours): then the tracks are the plans.
 */
export function plansToShow(versions: PlanVersion[]): PlanVersion[] {
  const tracks = versions.filter((v) => v.track);
  if (tracks.length < 2) return versions.slice(0, 1);
  const whole = !versions[0].track && (versions[0].total ?? 0) >= Math.min(...tracks.map((v) => v.total ?? 0));
  return whole ? versions.slice(0, 1) : tracks;
}

/** What a failed read means to the student: no answer, or an answer we can't read. */
const failureOf = (e: unknown): GuestError => (e instanceof GuestError ? e : new GuestError(e instanceof Error && /^http-/.test(e.message) ? 'portal' : 'network'));

/**
 * A major's plan (one per track); an empty list when the university publishes none. Throws a
 * GuestError when nothing was found and a source couldn't be read.
 */
export async function loadPlanVersions(
  uni: University,
  pick: PlanPick,
  { degreeLabel, collegeName }: { degreeLabel: string; collegeName: string },
  fetchImpl: Fetch = fetch,
): Promise<PlanRead> {
  if (uni.layout !== 'qu') {
    const editions = await twice(() => loadClassicEditions(uni.base, { campus: pick.campus, degree: pick.degree, major: pick.major, collegeName }, fetchImpl));
    const versions = editions.map((e) =>
      version({
        from: e.from || undefined,
        source: 'portal',
        total: e.required + e.elective || undefined,
        required: e.required || undefined,
        elective: e.elective || undefined,
        prerequisites: false,
        courses: e.courses,
      }),
    );
    return { versions: plansToShow(versions), complete: true };
  }
  const [website, portal] = await Promise.allSettled([
    programPage(pick.major, degreeLabel, fetchImpl).then((html) => (html === null ? [] : readWebsiteTracks(html))),
    stuGateEditions(pick, fetchImpl),
  ]);
  const versions = mergeQuVersions(website.status === 'fulfilled' ? website.value : [], portal.status === 'fulfilled' ? portal.value : [], pick);
  const failed = website.status === 'rejected' ? website : portal.status === 'rejected' ? portal : null;
  if (failed && !versions.length) throw failureOf(failed.reason);
  return { versions: plansToShow(versions), complete: !failed };
}
