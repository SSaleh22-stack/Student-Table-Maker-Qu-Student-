/**
 * Which sections of a course are taken together.
 *
 * On the portal every section that is not a lecture (عملي, تدريب, …) belongs to the lecture (نظري)
 * listed above it: a student in lecture 01 takes one of the labs listed under 01. So one way to
 * take a course is a lecture plus one section of each other activity listed under it.
 *
 * - A course with no lecture (a lab-only course, a project): one section of each activity.
 * - Sections listed before the first lecture (only possible for courses added by hand) can go with
 *   any lecture of the course.
 * - A section with no activity counts as a lecture.
 *
 * Plain functions with no app imports, so the Node tests can run them.
 */
import { activityKey } from '../sectionTimes.ts';
import type { Course } from '../types.ts';

export const LECTURE = 'نظري';

export const isLecture = (section: Course): boolean => {
  const key = activityKey(section);
  return key === LECTURE || key === '';
};

/** Every pick of one item from each list; one empty pick when there are no lists. */
function product<T>(lists: T[][]): T[][] {
  return lists.reduce<T[][]>((picks, list) => picks.flatMap((pick) => list.map((item) => [...pick, item])), [[]]);
}

/** Sections grouped by activity, in the order the activities first appear. */
const byActivity = (sections: Course[]): Course[][] => {
  const groups = new Map<string, Course[]>();
  for (const s of sections) {
    const key = activityKey(s);
    const group = groups.get(key);
    if (group) group.push(s);
    else groups.set(key, [s]);
  }
  return [...groups.values()];
};

/**
 * The lecture each section is listed under, by section id: a lecture is under itself, and null means
 * the section goes with any lecture (listed before the first lecture, or the course has none).
 * `sections` are one course's sections in the portal's order.
 */
export function lectureOf(sections: Course[]): Map<string, Course | null> {
  const under = new Map<string, Course | null>();
  let lecture: Course | null = null;
  for (const s of sections) {
    if (isLecture(s)) lecture = s;
    under.set(s.id, lecture);
  }
  return under;
}

/**
 * Every way to take one course: the sections that go together, the lecture first.
 * `sections` are one course's sections in the portal's order.
 */
export function courseOptions(sections: Course[]): Course[][] {
  const lectures = sections.filter(isLecture);
  if (lectures.length === 0) return product(byActivity(sections));
  const under = lectureOf(sections);
  const anyLecture = sections.filter((s) => under.get(s.id) === null);
  return lectures.flatMap((lec) => {
    const linked = sections.filter((s) => !isLecture(s) && under.get(s.id) === lec);
    return product(byActivity([...linked, ...anyLecture])).map((rest) => [lec, ...rest]);
  });
}
