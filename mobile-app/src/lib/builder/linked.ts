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
 * Every way to take one course: the sections that go together, the lecture first.
 * `sections` are one course's sections in the portal's order.
 */
export function courseOptions(sections: Course[]): Course[][] {
  if (!sections.some(isLecture)) return product(byActivity(sections));
  const under = new Map<Course, Course[]>();
  const beforeFirst: Course[] = [];
  let lecture: Course | null = null;
  for (const s of sections) {
    if (isLecture(s)) {
      lecture = s;
      under.set(s, []);
    } else if (lecture) {
      under.get(lecture)!.push(s);
    } else {
      beforeFirst.push(s);
    }
  }
  return [...under].flatMap(([lec, linked]) =>
    product(byActivity([...linked, ...beforeFirst])).map((rest) => [lec, ...rest]),
  );
}
