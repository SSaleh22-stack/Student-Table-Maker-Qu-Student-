/**
 * From QU's Blackboard calendar feed to FoundItems the merge understands, and the course
 * matching shared with the email reader (mailItems.ts).
 *
 * QU's feed (…/webapps/calendar/calendarFeed/<token>/learn.ics) lists the student's graded items
 * for about a year back and ahead: SUMMARY is the item's name, DTSTART its due time (TZID
 * Asia/Riyadh), UID '_blackboard.platform.gradebook2.GradableItem-_<id>_1'. It names no course.
 * Grade-only columns ("Internal Mark", "Subtotal out of 60", "الاختبار الفصلي من 30") are in it
 * too, dated when the instructor made them; they are not tasks and are left out.
 *
 * No app imports (types only), so the tests can run it in Node.
 */
import type { IcsEvent } from './ics.ts';
import { kindOf, normalizeTitle, type FoundItem } from './merge.ts';

export { kindOf };

/** A course of the student's, to recognise in Blackboard's text. */
export interface CourseRef {
  code: string;
  name: string;
}

/** Spaces and dashes dropped ('CS 211' = 'CS-211' = 'CS211'); other marks ('_', '/') stay as breaks. */
const compact = (s: string) => s.toUpperCase().replace(/[\s\-]+/g, '');

/**
 * The student's course this text is about: its code ('CS211', also written 'CS 211', 'cs-211' or
 * inside Blackboard's '1_1_481_CS211_5960') or, failing that, its full name. Longer codes and names
 * win, and a code glued to more digits is another course ('CS2111' is not 'CS211').
 */
export const matchCourse = (text: string, courses: readonly CourseRef[]): CourseRef | undefined => {
  if (!text) return undefined;
  const packed = compact(text);
  const byCode = [...courses]
    .filter((c) => compact(c.code).length >= 3)
    .sort((a, b) => compact(b.code).length - compact(a.code).length)
    .find((c) => {
      const code = compact(c.code);
      let from = 0;
      for (;;) {
        const i = packed.indexOf(code, from);
        if (i < 0) return false;
        const before = packed[i - 1];
        const next = packed[i + code.length];
        const gluedBefore = !!before && /[A-Z]/.test(before) && /^[A-Z]/.test(code);
        const gluedAfter = !!next && /\d/.test(next) && /\d$/.test(code);
        if (!gluedBefore && !gluedAfter) return true;
        from = i + 1;
      }
    });
  if (byCode) return byCode;
  const words = ` ${normalizeTitle(text)} `;
  return [...courses]
    .filter((c) => normalizeTitle(c.name).length >= 4)
    .sort((a, b) => b.name.length - a.name.length)
    .find((c) => words.includes(` ${normalizeTitle(c.name)} `));
};

/** A grade column, not something to hand in or sit. */
export const isGradeOnly = (title: string): boolean =>
  /(?:^|[^a-z])(marks?|grades?|subtotal|total|internal)(?![a-z])|(?:^|[^a-z])out of \d+|درجه|درجات|مجموع|(?:^| )من \d+$/.test(normalizeTitle(title));

/** Every dated calendar entry that is something to do. */
export const itemsFromIcs = (events: readonly IcsEvent[], courses: readonly CourseRef[]): FoundItem[] =>
  events.flatMap((e) => {
    const start = e.start ?? e.end;
    if (!e.uid || !e.summary || !start || isGradeOnly(e.summary)) return [];
    // QU's entries carry no course, but a title like 'IT131-Project' still names one.
    const course = matchCourse([e.summary, e.categories.join(' '), e.location ?? '', e.description ?? ''].join('\n'), courses);
    return [
      {
        key: `ics:${e.uid}`,
        title: e.summary,
        courseCode: course?.code,
        due: start.at.getTime(),
        allDay: start.allDay,
        kind: kindOf(e.summary),
      },
    ];
  });
