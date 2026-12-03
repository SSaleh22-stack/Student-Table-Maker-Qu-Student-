/**
 * QU's lecture-and-lab rule in the manual section picker: every lab or tutorial goes with the lecture
 * (نظري) listed above it on the portal (see builder/linked.ts). The picker still lets a student add
 * any section; a lab next to another lecture of its course is a wrong pair, marked like a clash.
 *
 * Plain functions with no app imports, so the Node tests can run them.
 */
import { isLecture, lectureOf } from './builder/linked.ts';
import type { Course } from './types.ts';

/**
 * - none: no lecture of the course is in the timetable
 * - match: the section's own lecture is in the timetable
 * - wrong: another lecture of the course is in the timetable, and its own is not
 */
export type LinkState = 'none' | 'match' | 'wrong';

/** A lab or tutorial listed under a lecture, and how it stands with the timetable. */
export interface SectionLink {
  section: Course;
  /** The lecture it is listed under */
  lecture: Course;
  state: LinkState;
  /** The course's lectures in the timetable */
  chosenLectures: Course[];
}

/**
 * Every lab or tutorial of one course that is listed under a lecture, by section id. Lectures, and
 * sections that go with any lecture, have no entry. `sections` are the whole course in the portal's
 * order (not a filtered list, which would move a lab under the wrong lecture).
 */
export function sectionLinks(sections: Course[], chosenIds: ReadonlySet<string>): Map<string, SectionLink> {
  const under = lectureOf(sections);
  const chosenLectures = sections.filter((s) => isLecture(s) && chosenIds.has(s.id));
  const links = new Map<string, SectionLink>();
  for (const section of sections) {
    const lecture = under.get(section.id);
    if (!lecture || isLecture(section)) continue;
    const state: LinkState =
      chosenLectures.length === 0 ? 'none' : chosenLectures.includes(lecture) ? 'match' : 'wrong';
    links.set(section.id, { section, lecture, state, chosenLectures });
  }
  return links;
}

/** The course's labs and tutorials in the timetable whose own lecture isn't, while another lecture is. */
export const wrongPairs = (sections: Course[], chosenIds: ReadonlySet<string>): SectionLink[] =>
  [...sectionLinks(sections, chosenIds).values()].filter((l) => l.state === 'wrong' && chosenIds.has(l.section.id));

/** Wrong pairs that a change of the timetable (chosen ids before → after) makes, for its message. */
export function newWrongPairs(
  sections: Course[],
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
): SectionLink[] {
  const was = new Set(wrongPairs(sections, before).map((l) => l.section.id));
  return wrongPairs(sections, after).filter((l) => !was.has(l.section.id));
}

/** Codes of the courses whose sections in the timetable include a wrong pair. */
export const wrongPairCodes = (
  groups: { code: string; sections: Course[] }[],
  chosenIds: ReadonlySet<string>,
): Set<string> => new Set(groups.filter((g) => wrongPairs(g.sections, chosenIds).length > 0).map((g) => g.code));
