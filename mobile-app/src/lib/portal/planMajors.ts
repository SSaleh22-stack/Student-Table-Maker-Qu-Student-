/**
 * Every major a university teaches in a degree, at any campus, for the «الخطة الدراسية» page.
 *
 * The portals list majors by campus, but a major's plan is the same at all of its campuses (compared
 * live in December 2026: Qassim, Prince Sultan and Al Fayha), so the page doesn't ask for the campus.
 * The lists are joined instead of reading only the main campus's: some majors are taught only at
 * another one (early childhood, fashion design, most of the diplomas). A major listed at several
 * campuses is shown once and keeps the first of them, which is where its plan is read.
 */
import type { BackupDirectory } from './backup.ts';
import type { GuestCollege, GuestMajor, GuestOption } from './guest.ts';
import { normalizeName } from './plans.ts';

export interface CampusMajors {
  campus: string;
  colleges: GuestCollege[];
  majors: GuestMajor[];
}

/** A major of the joined list; `collegeId` is the college's id in that list. */
export interface PlanMajor extends GuestMajor {
  /** The campus its plan is read from */
  campus: string;
  /** Its college's id in the portal's list for that campus */
  portalCollegeId: string;
}

export interface PlanMajors {
  colleges: GuestCollege[];
  majors: PlanMajor[];
}

/** Campuses read at the same time, so the portal isn't asked for all of them at once. */
const AT_ONCE = 4;

/** Joins the campuses' lists, in their order. The portals number the colleges again for each campus, so they are matched by name. */
export function joinCampuses(lists: CampusMajors[]): PlanMajors {
  const colleges = new Map<string, GuestCollege>();
  const majors = new Map<string, PlanMajor>();
  for (const { campus, ...list } of lists) {
    const names = new Map(list.colleges.map((c) => [c.id, c.name]));
    for (const m of list.majors) {
      const name = names.get(m.collegeId) ?? '';
      const collegeId = normalizeName(name);
      const key = `${collegeId}|${normalizeName(m.name)}`;
      if (majors.has(key)) continue;
      if (!colleges.has(collegeId)) colleges.set(collegeId, { id: collegeId, name });
      majors.set(key, { ...m, index: `${campus}-${m.index}`, collegeId, campus, portalCollegeId: m.collegeId });
    }
  }
  return { colleges: [...colleges.values()], majors: [...majors.values()] };
}

/** The degree's majors at every campus, from the QU Student server's copy; null when it has none. */
export function copyMajors(copy: Pick<BackupDirectory, 'campuses' | 'majors'>, degree: string): PlanMajors | null {
  const joined = joinCampuses(copy.campuses.flatMap((c) => (copy.majors[`${c.value}|${degree}`] ? [{ campus: c.value, ...copy.majors[`${c.value}|${degree}`] }] : [])));
  return joined.majors.length ? joined : null;
}

/** The degrees with a major at some campus: QU lists some that have none anywhere. */
export function taughtDegrees(copy: Pick<BackupDirectory, 'campuses' | 'degrees' | 'majors'>): GuestOption[] {
  const taught = copy.degrees.filter((d) => copyMajors(copy, d.value));
  return taught.length ? taught : copy.degrees;
}

/**
 * Reads the campuses' lists and joins them. When one can't be read the whole read fails: a list with
 * majors missing would look like the university doesn't have them.
 */
export async function readCampuses(campuses: string[], read: (campus: string) => Promise<Omit<CampusMajors, 'campus'>>): Promise<PlanMajors> {
  const lists: CampusMajors[] = [];
  let next = 0;
  const worker = async () => {
    while (next < campuses.length) {
      const i = next++;
      const { colleges, majors } = await read(campuses[i]);
      lists[i] = { campus: campuses[i], colleges, majors };
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, campuses.length) }, worker));
  return joinCampuses(lists);
}
