/**
 * Reading a watched page (./pages.js) and what one read does to a phone's record (index.js Watcher),
 * kept apart from the Durable Objects so the tests can run them.
 */
import { displayCode } from '../../mobile-app/src/lib/courseCode.ts';
import { loadGuestCourses } from '../../mobile-app/src/lib/portal/guest.ts';
import { findChanges, sourceKey, watchedCodes } from '../../mobile-app/src/lib/sectionWatch.ts';
import { changeMessages } from './push.js';

/** After this many failed reads in a row (QU down), read less often. */
export const SLOW_AFTER = 6;

/** Only what is needed to notice a change and name the section (for the watched courses, when given). */
export const slim = (courses, codes) => {
  const watched = codes ? new Set(codes.map(displayCode)) : null;
  return courses
    .filter((c) => !watched || watched.has(displayCode(c.code)))
    .map((c) => ({
      code: c.code,
      name: c.name,
      section: c.section,
      activity: c.activity,
      classType: c.classType,
      status: c.status,
      days: c.days,
      startTime: c.startTime,
      endTime: c.endTime,
      timeSlots: c.timeSlots,
      instructor: c.instructor,
    }));
};

/** Whether two sources name the same page and term. */
export const samePage = (a, b) => !!a && !!b && sourceKey(a) === sourceKey(b);

/**
 * Acts on one read of the record's page (`w` is changed in place) and returns the push messages.
 * Only a read of the same page and term as the last one is compared with it: section numbers repeat
 * from one term to the next with another open / closed state, so a new term (the latest moved on,
 * or the student picked another) only starts the comparison.
 * @param {{ ok: true, term: string, courses: object[] } | { ok: false, reason: string }} read
 */
export function applyRead(w, read, now) {
  if (!read.ok) {
    w.state = 'failed';
    w.failures = (w.failures ?? 0) + 1;
    w.reason = read.reason;
    return [];
  }
  const watches = w.watches ?? [];
  const key = sourceKey({ ...w.source, term: read.term });
  const fresh = slim(read.courses, watchedCodes(watches));
  const messages = w.sections && w.readKey === key ? changeMessages(findChanges(w.sections, fresh, watches), w.lang) : [];
  w.sections = fresh;
  w.readKey = key;
  w.state = 'ok';
  w.lastRead = now;
  w.failures = 0;
  delete w.reason;
  return messages;
}

/**
 * Reads the page once: its term and sections (only what a watch compares and a push names), or why
 * not. A page without sections (QU's answer cut short) counts as a failed read.
 * @returns {Promise<{ ok: true, term: string, courses: object[] } | { ok: false, reason: string }>}
 */
export async function readPage(source, fetchImpl) {
  try {
    const r = await loadGuestCourses(
      { campus: source.campus, degree: source.degree, collegeId: source.collegeId, major: source.major, term: source.term },
      { campusLabel: source.campusLabel, fetchImpl },
    );
    return r.courses.length ? { ok: true, term: r.term, courses: slim(r.courses) } : { ok: false, reason: 'empty' };
  } catch (e) {
    return { ok: false, reason: typeof e?.kind === 'string' ? e.kind : 'network' };
  }
}
