/**
 * The no-sign-in import's reads for any university in ./universities.ts: QU's portal through
 * ./guest.ts and ./plans.ts, the others through ./edugate.ts. Same answers either way.
 *
 * The other universities' portals sit behind load balancers that now and then answer a fresh visit
 * with an error page (KSU: 404 or 500 on one request in a few, fine again at once), so a read
 * that fails that way runs once more before the error reaches the student.
 */
import { loadClassicCourses, loadClassicLists, loadClassicMajors, loadClassicPlan, type ClassicCourses } from './edugate.ts';
import { GuestError, loadGuestCourses, loadGuestLists, loadGuestMajors, type Fetch, type GuestLists, type GuestPick, type GuestStep } from './guest.ts';
import { loadPlan, type Plan } from './plans.ts';
import type { University } from './universities.ts';

const RETRY_AFTER_MS = 700;

/** Runs a read again once when the portal answered with something unreadable. */
export async function twice<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (!(e instanceof GuestError) || e.kind !== 'portal') throw e;
    await new Promise((r) => setTimeout(r, RETRY_AFTER_MS));
    return read();
  }
}

/** The campuses and degrees. */
export const loadLists = (uni: University, fetchImpl?: Fetch): Promise<GuestLists> =>
  uni.layout === 'qu' ? loadGuestLists(fetchImpl) : twice(() => loadClassicLists(uni.base, fetchImpl));

/** The colleges and majors of a campus and degree. */
export const loadMajors = (uni: University, campus: string, degree: string, fetchImpl?: Fetch) =>
  uni.layout === 'qu' ? loadGuestMajors(campus, degree, fetchImpl) : twice(() => loadClassicMajors(uni.base, campus, degree, fetchImpl));

/** A major's sections for a term, and the terms to choose from. */
export const loadCourses = (
  uni: University,
  pick: GuestPick,
  opts: { campusLabel?: string; onStep?: (step: GuestStep) => void; fetchImpl?: Fetch } = {},
): Promise<ClassicCourses> => (uni.layout === 'qu' ? loadGuestCourses(pick, opts) : twice(() => loadClassicCourses(uni.base, pick, opts)));

/**
 * A major's study plan (null: none published). `degreeLabel` and `collegeName` are the picked
 * degree's and college's names. Never throws.
 */
export const loadMajorPlan = (
  uni: University,
  pick: { campus: string; degree: string; collegeId: string; major: string },
  { degreeLabel, collegeName }: { degreeLabel: string; collegeName: string },
  fetchImpl?: Fetch,
): Promise<Plan | null> =>
  uni.layout === 'qu'
    ? loadPlan(pick, degreeLabel, fetchImpl)
    : loadClassicPlan(uni.base, { campus: pick.campus, degree: pick.degree, major: pick.major, collegeName }, fetchImpl);
