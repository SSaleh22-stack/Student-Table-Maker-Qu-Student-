import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  buildTimetables,
  instructorsOf,
  pickedHours,
  sortSuggestions,
  type BuilderInput,
  type BuilderPrefs,
  type InstructorChoice,
} from '../../src/lib/builder/build.ts';
import { courseOptions } from '../../src/lib/builder/linked.ts';
import type { Course } from '../../src/lib/types.ts';

const LECTURE = 'نظري';
const LAB = 'عملي';
const TUTORIAL = 'تدريب';

/** One section; lectures carry 3 credit hours, labs and tutorials 0 (as on the portal). */
const sec = (
  code: string,
  section: string,
  activity: string,
  days: string[],
  start: string,
  end: string,
  extra: Partial<Course> = {},
): Course => ({
  id: `${code}-${section}`,
  code,
  name: `Course ${code}`,
  section,
  hours: activity === LECTURE ? '3' : '0',
  days,
  startTime: start,
  endTime: end,
  status: 'open',
  activity,
  ...extra,
});

const noPrefs: BuilderPrefs = {
  startAfter: null,
  endBefore: null,
  fewerDays: false,
  shortGaps: false,
  noonBreak: false,
  maxDailyHours: null,
  instructors: [],
};

const input = (sections: Course[], codes: string[], patch: Partial<BuilderInput> = {}): BuilderInput => ({
  sections,
  codes,
  must: [],
  locked: [],
  maxHours: null,
  allowClosed: false,
  busy: [],
  prefs: noPrefs,
  ...patch,
});

const ids = (sections: Course[]) => sections.map((s) => s.section).join('+');

describe('courseOptions', () => {
  test('each lab goes with the lecture listed above it', () => {
    const list = [
      sec('CS101', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('CS101', '51', LAB, ['Mon'], '08:00', '09:40'),
      sec('CS101', '52', LAB, ['Tue'], '08:00', '09:40'),
      sec('CS101', '02', LECTURE, ['Sun'], '10:00', '11:30'),
      sec('CS101', '53', LAB, ['Wed'], '08:00', '09:40'),
    ];
    assert.deepEqual(courseOptions(list).map(ids), ['01+51', '01+52', '02+53']);
  });

  test('tutorials follow the lecture above them too, one of each activity', () => {
    const list = [
      sec('PHYS101', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('PHYS101', '51', LAB, ['Mon'], '08:00', '09:40'),
      sec('PHYS101', '71', TUTORIAL, ['Tue'], '08:00', '09:00'),
      sec('PHYS101', '72', TUTORIAL, ['Wed'], '08:00', '09:00'),
    ];
    assert.deepEqual(courseOptions(list).map(ids), ['01+51+71', '01+51+72']);
  });

  test('a lecture with nothing under it is taken alone', () => {
    const list = [
      sec('MATH201', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('MATH201', '02', LECTURE, ['Mon'], '08:00', '09:30'),
    ];
    assert.deepEqual(courseOptions(list).map(ids), ['01', '02']);
  });

  test('a course without lectures: one section of each activity', () => {
    const list = [
      sec('LAB100', '51', LAB, ['Sun'], '08:00', '09:40'),
      sec('LAB100', '52', LAB, ['Mon'], '08:00', '09:40'),
    ];
    assert.deepEqual(courseOptions(list).map(ids), ['51', '52']);
  });

  test('sections listed before the first lecture go with any lecture', () => {
    const list = [
      sec('X1', '51', LAB, ['Sun'], '08:00', '09:40'),
      sec('X1', '01', LECTURE, ['Mon'], '08:00', '09:30'),
      sec('X1', '02', LECTURE, ['Tue'], '08:00', '09:30'),
    ];
    assert.deepEqual(courseOptions(list).map(ids), ['01+51', '02+51']);
  });
});

describe('buildTimetables: hard rules', () => {
  test('never offers two classes at the same time', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('A', '02', LECTURE, ['Mon'], '08:00', '09:30'),
      sec('B', '01', LECTURE, ['Sun'], '08:00', '09:30'),
    ];
    const result = buildTimetables(input(sections, ['A', 'B']));
    assert.equal(result.relaxed, false);
    assert.deepEqual(
      result.suggestions.map((s) => s.sections.map((c) => c.id)),
      [['A-02', 'B-01']],
    );
  });

  test('a lab must not clash either, and is taken with its own lecture', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('A', '51', LAB, ['Mon'], '10:00', '11:40'),
      sec('A', '02', LECTURE, ['Tue'], '08:00', '09:30'),
      sec('A', '52', LAB, ['Wed'], '10:00', '11:40'),
      sec('B', '01', LECTURE, ['Mon'], '10:00', '11:30'),
    ];
    const result = buildTimetables(input(sections, ['A', 'B']));
    assert.deepEqual(
      result.suggestions.map((s) => s.sections.map((c) => c.id)),
      [['A-02', 'A-52', 'B-01']],
    );
  });

  test('two finals in the same exam period are blocked', () => {
    const exam = (date: string) => ({ finalExam: { day: '', startTime: '', endTime: '', date } });
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', exam('2')),
      sec('A', '02', LECTURE, ['Mon'], '08:00', '09:30', exam('3')),
      sec('B', '01', LECTURE, ['Tue'], '08:00', '09:30', exam('2')),
    ];
    const result = buildTimetables(input(sections, ['A', 'B']));
    assert.deepEqual(
      result.suggestions.map((s) => s.sections.map((c) => c.id)),
      [['A-02', 'B-01']],
    );
  });

  test('closed sections only when allowed; a locked closed section is always allowed', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', { status: 'closed' }),
      sec('A', '02', LECTURE, ['Mon'], '08:00', '09:30'),
    ];
    const open = buildTimetables(input(sections, ['A']));
    assert.deepEqual(open.suggestions.map((s) => ids(s.sections)), ['02']);

    const allowed = buildTimetables(input(sections, ['A'], { allowClosed: true }));
    assert.equal(allowed.suggestions.length, 2);
    assert.equal(ids(allowed.suggestions[0].sections), '02', 'open sections come first');

    const locked = buildTimetables(input(sections, ['A'], { locked: ['A-01'] }));
    assert.deepEqual(locked.suggestions.map((s) => ids(s.sections)), ['01']);
  });

  test('busy times stay free', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('A', '02', LECTURE, ['Thu'], '08:00', '09:30'),
    ];
    const result = buildTimetables(input(sections, ['A'], { busy: [{ day: 'Thu', start: 0, end: 1440 }] }));
    assert.deepEqual(result.suggestions.map((s) => ids(s.sections)), ['01']);
  });

  test('a lab locked with the wrong lecture: explains instead of guessing', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('A', '51', LAB, ['Mon'], '08:00', '09:40'),
      sec('A', '02', LECTURE, ['Tue'], '08:00', '09:30'),
    ];
    const result = buildTimetables(input(sections, ['A'], { locked: ['A-02', 'A-51'] }));
    assert.equal(result.relaxed, true);
    assert.deepEqual(result.problems, [{ kind: 'noOption', code: 'A', reason: 'locked' }]);
    assert.equal(result.suggestions.length, 0);
  });
});

describe('buildTimetables: same times', () => {
  test('sections at the same times are one timetable, the preferred instructor first', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', { instructor: 'د. سالم' }),
      sec('A', '02', LECTURE, ['Sun'], '08:00', '09:30', { instructor: 'د.  نورة ' }),
    ];
    const result = buildTimetables(input(sections, ['A'], { prefs: { ...noPrefs, instructors: [{ code: 'A', name: 'د. نورة', pick: 'prefer' }] } }));
    assert.equal(result.suggestions.length, 1);
    const [s] = result.suggestions;
    assert.equal(ids(s.sections), '02');
    assert.deepEqual(s.alternatives.map((a) => [a.code, a.options.map(ids)]), [['A', ['01']]]);
    assert.equal(s.stats.liked, 1);
  });
});

describe('buildTimetables: max hours', () => {
  const sections = [
    sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30'),
    sec('B', '01', LECTURE, ['Mon'], '08:00', '09:30'),
    sec('C', '01', LECTURE, ['Tue'], '08:00', '09:30'),
  ];

  test('picked hours', () => {
    assert.equal(pickedHours(sections, ['A', 'B', 'C', 'C']), 9);
  });

  test('over the max: timetables up to the max, the fullest first', () => {
    const result = buildTimetables(input(sections, ['A', 'B', 'C'], { maxHours: 6 }));
    assert.equal(result.poolMode, true);
    assert.ok(result.suggestions.every((s) => s.stats.hours <= 6));
    assert.equal(result.suggestions[0].stats.hours, 6);
    assert.equal(result.suggestions[0].left.length, 1);
  });

  test('must-have courses are always in', () => {
    const result = buildTimetables(input(sections, ['A', 'B', 'C'], { maxHours: 6, must: ['C'] }));
    assert.ok(result.suggestions.length > 0);
    assert.ok(result.suggestions.every((s) => s.included.includes('C')));
  });

  test('within the max, every picked course goes in', () => {
    const result = buildTimetables(input(sections, ['A', 'B', 'C'], { maxHours: 9 }));
    assert.equal(result.poolMode, false);
    assert.ok(result.suggestions.every((s) => s.included.length === 3));
  });

  test('must-have courses over the max are explained', () => {
    const result = buildTimetables(input(sections, ['A', 'B', 'C'], { maxHours: 3, must: ['A', 'B'] }));
    assert.equal(result.relaxed, true);
    assert.deepEqual(result.problems[0], { kind: 'mustHours', hours: 6, max: 3 });
  });
});

describe('buildTimetables: when nothing fits', () => {
  test('two courses that always clash: says which, and offers each without the other', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('B', '01', LECTURE, ['Sun'], '09:00', '10:30'),
      sec('C', '01', LECTURE, ['Mon'], '08:00', '09:30'),
    ];
    const result = buildTimetables(input(sections, ['A', 'B', 'C']));
    assert.equal(result.relaxed, true);
    assert.deepEqual(result.problems, [{ kind: 'pair', a: 'A', b: 'B', reason: 'time', unless: [], all: false }]);
    assert.deepEqual(result.suggestions.map((s) => s.left).sort(), [['A'], ['B']]);
    assert.ok(result.suggestions.every((s) => s.included.includes('C')));
  });

  test('two courses kept apart by the student’s own choices: says which', () => {
    const sections = (extra: Partial<Course> = {}) => [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30'),
      sec('A', '02', LECTURE, ['Mon'], '08:00', '09:30', extra),
      sec('B', '01', LECTURE, ['Sun'], '08:00', '09:30'),
    ];
    const pair = (patch: Partial<BuilderInput>, extra?: Partial<Course>) =>
      buildTimetables(input(sections(extra), ['A', 'B'], patch)).problems;
    const monday = [{ day: 'Mon', start: 0, end: 1440 }];

    assert.deepEqual(pair({ busy: monday }), [{ kind: 'pair', a: 'A', b: 'B', reason: 'time', unless: ['busy'], all: false }]);
    assert.deepEqual(pair({ locked: ['A-01'] }), [
      { kind: 'pair', a: 'A', b: 'B', reason: 'time', unless: ['locked'], all: false },
    ]);
    assert.deepEqual(pair({}, { status: 'closed' }), [
      { kind: 'pair', a: 'A', b: 'B', reason: 'time', unless: ['closed'], all: false },
    ]);
    // Closed and at a busy time: only changing both lets them fit.
    assert.deepEqual(pair({ busy: monday }, { status: 'closed' }), [
      { kind: 'pair', a: 'A', b: 'B', reason: 'time', unless: ['busy', 'closed'], all: true },
    ]);
  });

  test('every section closed', () => {
    const sections = [sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', { status: 'closed' })];
    const result = buildTimetables(input(sections, ['A']));
    assert.deepEqual(result.problems, [{ kind: 'noOption', code: 'A', reason: 'closed' }]);
  });

  test('finals always in the same period', () => {
    const exam = { finalExam: { day: '', startTime: '', endTime: '', date: '4' } };
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', exam),
      sec('B', '01', LECTURE, ['Mon'], '08:00', '09:30', exam),
    ];
    const result = buildTimetables(input(sections, ['A', 'B']));
    assert.deepEqual(result.problems, [{ kind: 'pair', a: 'A', b: 'B', reason: 'exam', unless: [], all: false }]);
  });
});

describe('buildTimetables: preferences', () => {
  // A on Sun or Mon; B on Sun (after A's Sunday class) or Tue.
  const sections = [
    sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30'),
    sec('A', '02', LECTURE, ['Mon'], '11:00', '12:30'),
    sec('B', '01', LECTURE, ['Sun'], '10:00', '11:30'),
    sec('B', '02', LECTURE, ['Tue'], '11:00', '12:30'),
  ];

  test('fewer days first', () => {
    const result = buildTimetables(input(sections, ['A', 'B'], { prefs: { ...noPrefs, fewerDays: true } }));
    const best = result.suggestions[0];
    assert.equal(ids(best.sections), '01+01');
    assert.equal(best.stats.days, 1);
    assert.deepEqual(best.stats.freeDays, ['Mon', 'Tue', 'Wed', 'Thu']);
    assert.equal(best.stats.gapMinutes, 30);
  });

  test('a later start first when asked for', () => {
    const result = buildTimetables(input(sections, ['A', 'B'], { prefs: { ...noPrefs, startAfter: 10 * 60 } }));
    const best = result.suggestions[0];
    assert.ok((best.stats.firstStart ?? 0) >= 10 * 60);
    assert.equal(best.stats.earlyDays, 0);
    assert.equal(result.suggestions.at(-1)?.stats.earlyDays, 1);
  });

  test('avoided instructors last', () => {
    const withNames = sections.map((s) => (s.id === 'A-01' ? { ...s, instructor: 'د. خالد' } : s));
    const result = buildTimetables(
      input(withNames, ['A', 'B'], { prefs: { ...noPrefs, fewerDays: true, instructors: [{ code: 'A', name: 'د. خالد', pick: 'avoid' }] } }),
    );
    assert.ok(!result.suggestions[0].sections.some((s) => s.id === 'A-01'));
    assert.equal(result.suggestions.at(-1)?.stats.avoided, 1);
  });

  test('sorting by days and by gaps', () => {
    const result = buildTimetables(input(sections, ['A', 'B']));
    assert.equal(sortSuggestions(result.suggestions, 'days')[0].stats.days, 1);
    assert.equal(sortSuggestions(result.suggestions, 'gaps')[0].stats.gapMinutes, 0);
  });
});

describe('buildTimetables: limits', () => {
  test('stops early on a huge search and says so', () => {
    const sections: Course[] = [];
    for (const code of ['A', 'B', 'C', 'D', 'E']) {
      for (let i = 0; i < 6; i++) {
        const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'][i % 5];
        const hour = 8 + i;
        sections.push(
          sec(code, `0${i}`, LECTURE, [day], `${String(hour).padStart(2, '0')}:00`, `${String(hour).padStart(2, '0')}:50`),
        );
      }
    }
    const result = buildTimetables(input(sections, ['A', 'B', 'C', 'D', 'E']), { maxNodes: 50 });
    assert.equal(result.partial, true);
  });
});

describe('buildTimetables: instructors for certain courses', () => {
  const salem = { instructor: 'د. سالم' };
  const noura = { instructor: 'د. نورة' };
  const withChoices = (instructors: InstructorChoice[]): BuilderPrefs => ({ ...noPrefs, instructors });

  test('instructorsOf: each name once, spaces tidied, with the sections they teach', () => {
    const people = instructorsOf([
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', salem),
      sec('A', '51', LAB, ['Mon'], '08:00', '09:40'),
      sec('A', '02', LECTURE, ['Tue'], '08:00', '09:30', { instructor: ' د.  سالم ' }),
      sec('A', '03', LECTURE, ['Wed'], '08:00', '09:30', noura),
    ]);
    assert.deepEqual(
      people.map((p) => [p.name, p.sections.map((s) => s.section)]),
      [
        ['د. سالم', ['01', '02']],
        ['د. نورة', ['03']],
      ],
    );
  });

  test('a preference counts only in its own course', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', noura),
      sec('B', '01', LECTURE, ['Mon'], '08:00', '09:30', noura),
    ];
    const result = buildTimetables(input(sections, ['A', 'B'], { prefs: withChoices([{ code: 'B', name: 'د. نورة', pick: 'prefer' }]) }));
    assert.equal(result.suggestions[0].stats.liked, 1);
  });

  test('"only" uses just that instructor’s sections for the course', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', salem),
      sec('A', '02', LECTURE, ['Mon'], '08:00', '09:30', noura),
      sec('B', '01', LECTURE, ['Tue'], '08:00', '09:30', salem),
    ];
    const result = buildTimetables(input(sections, ['A', 'B'], { prefs: withChoices([{ code: 'A', name: 'د. نورة', pick: 'only' }]) }));
    assert.deepEqual(result.suggestions.map((s) => s.sections.map((x) => x.id).join('+')), ['A-02+B-01']);
    assert.equal(result.relaxed, false);
  });

  test('"only" keeps the lab under that instructor’s lecture, whoever teaches it', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', salem),
      sec('A', '51', LAB, ['Mon'], '08:00', '09:40', { instructor: 'أ. فهد' }),
      sec('A', '02', LECTURE, ['Tue'], '08:00', '09:30', noura),
      sec('A', '52', LAB, ['Wed'], '08:00', '09:40', { instructor: 'أ. فهد' }),
    ];
    const result = buildTimetables(input(sections, ['A'], { prefs: withChoices([{ code: 'A', name: 'د. نورة', pick: 'only' }]) }));
    assert.deepEqual(result.suggestions.map((s) => ids(s.sections)), ['02+52']);
  });

  test('an "only" instructor who no longer teaches the course is ignored', () => {
    const sections = [sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', salem)];
    const result = buildTimetables(input(sections, ['A'], { prefs: withChoices([{ code: 'A', name: 'د. نورة', pick: 'only' }]) }));
    assert.deepEqual(result.suggestions.map((s) => ids(s.sections)), ['01']);
  });

  test('"only" with nothing that fits says so', () => {
    const closed = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', salem),
      sec('A', '02', LECTURE, ['Mon'], '08:00', '09:30', { ...noura, status: 'closed' }),
    ];
    const only = withChoices([{ code: 'A', name: 'د. نورة', pick: 'only' }]);
    assert.deepEqual(buildTimetables(input(closed, ['A'], { prefs: only })).problems, [
      { kind: 'noOption', code: 'A', reason: 'lecturer' },
    ]);
    // Locked to another instructor's section.
    const open = closed.map((s): Course => ({ ...s, status: 'open' }));
    assert.deepEqual(buildTimetables(input(open, ['A'], { prefs: only, locked: ['A-01'] })).problems, [
      { kind: 'noOption', code: 'A', reason: 'lecturer' },
    ]);
    // Every section closed: closed is the reason, not the instructor.
    const allClosed = closed.map((s): Course => ({ ...s, status: 'closed' }));
    assert.deepEqual(buildTimetables(input(allClosed, ['A'], { prefs: only })).problems, [
      { kind: 'noOption', code: 'A', reason: 'closed' },
    ]);
  });

  test('two courses kept apart by an "only" instructor: says so', () => {
    const sections = [
      sec('A', '01', LECTURE, ['Sun'], '08:00', '09:30', salem),
      sec('A', '02', LECTURE, ['Mon'], '08:00', '09:30', noura),
      sec('B', '01', LECTURE, ['Mon'], '08:00', '09:30'),
    ];
    const result = buildTimetables(input(sections, ['A', 'B'], { prefs: withChoices([{ code: 'A', name: 'د. نورة', pick: 'only' }]) }));
    assert.deepEqual(result.problems, [{ kind: 'pair', a: 'A', b: 'B', reason: 'time', unless: ['lecturer'], all: false }]);
  });
});
