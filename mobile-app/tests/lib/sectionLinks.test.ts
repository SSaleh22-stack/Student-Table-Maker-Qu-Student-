import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { courseOptions, isLecture, lectureOf } from '../../src/lib/builder/linked.ts';
import { SAMPLE_COURSES } from '../../src/lib/sampleCourses.ts';
import { newWrongPairs, sectionLinks, wrongPairCodes, wrongPairs } from '../../src/lib/sectionLinks.ts';
import { slotsOf, toMinutes } from '../../src/lib/sectionTimes.ts';
import type { Course } from '../../src/lib/types.ts';

const LECTURE = 'نظري';
const LAB = 'عملي';
const TUTORIAL = 'تدريب';

const sec = (code: string, section: string, activity: string, extra: Partial<Course> = {}): Course => ({
  id: `${code}-${section}`,
  code,
  name: `Course ${code}`,
  section,
  days: ['Sun'],
  startTime: '08:00',
  endTime: '09:00',
  status: 'open',
  activity,
  ...extra,
});

/** CS101 in the portal's order: lecture 01 with labs 51 and 52, then lecture 02 with lab 53. */
const CS = [
  sec('CS101', '01', LECTURE),
  sec('CS101', '51', LAB),
  sec('CS101', '52', LAB),
  sec('CS101', '02', LECTURE),
  sec('CS101', '53', LAB),
];
const chosen = (...sections: string[]) => new Set(sections.map((s) => `CS101-${s}`));
const numbers = (list: { section: Course }[]) => list.map((l) => l.section.section);
const lectureNumbers = (map: Map<string, Course | null>) =>
  Object.fromEntries([...map].map(([id, lecture]) => [id.split('-')[1], lecture?.section ?? null]));

describe('lectureOf', () => {
  test('a lab is under the lecture listed above it, a lecture under itself', () => {
    assert.deepEqual(lectureNumbers(lectureOf(CS)), { '01': '01', '51': '01', '52': '01', '02': '02', '53': '02' });
  });

  test('sections before the first lecture, and courses without lectures, go with any lecture', () => {
    const early = [sec('X1', '51', LAB), sec('X1', '01', LECTURE), sec('X1', '52', LAB)];
    assert.deepEqual(lectureNumbers(lectureOf(early)), { '51': null, '01': '01', '52': '01' });
    const labsOnly = [sec('LAB100', '51', LAB), sec('LAB100', '71', TUTORIAL)];
    assert.deepEqual(lectureNumbers(lectureOf(labsOnly)), { '51': null, '71': null });
  });

  test('agrees with courseOptions: every option keeps its labs under its own lecture', () => {
    const list = [sec('X1', '51', LAB), ...CS.map((s) => ({ ...s, code: 'X1', id: `X1-${s.section}` }))];
    const under = lectureOf(list);
    for (const [lecture, ...rest] of courseOptions(list)) {
      for (const s of rest) assert.ok([lecture, null].includes(under.get(s.id) ?? null), `${s.section} with ${lecture.section}`);
    }
  });
});

describe('sectionLinks', () => {
  test('with no lecture in the timetable, each lab names its lecture and nothing is wrong', () => {
    const links = sectionLinks(CS, chosen());
    assert.deepEqual([...links.keys()], ['CS101-51', 'CS101-52', 'CS101-53']);
    assert.deepEqual(
      [...links.values()].map((l) => [l.section.section, l.lecture.section, l.state]),
      [
        ['51', '01', 'none'],
        ['52', '01', 'none'],
        ['53', '02', 'none'],
      ],
    );
  });

  test("with lecture 01 added, its labs match and lecture 02's lab is wrong", () => {
    const links = sectionLinks(CS, chosen('01'));
    assert.equal(links.get('CS101-51')?.state, 'match');
    assert.equal(links.get('CS101-52')?.state, 'match');
    assert.equal(links.get('CS101-53')?.state, 'wrong');
    assert.deepEqual(
      links.get('CS101-53')?.chosenLectures.map((l) => l.section),
      ['01'],
    );
  });

  test('with two lectures added (allowed), the labs of both match', () => {
    const states = [...sectionLinks(CS, chosen('01', '02')).values()].map((l) => l.state);
    assert.deepEqual(states, ['match', 'match', 'match']);
  });

  test('tutorials follow the lecture above them like labs', () => {
    const list = [sec('PHYS101', '07', LECTURE), sec('PHYS101', '71', TUTORIAL), sec('PHYS101', '08', LECTURE)];
    const link = sectionLinks(list, new Set(['PHYS101-08'])).get('PHYS101-71');
    assert.equal(link?.lecture.section, '07');
    assert.equal(link?.state, 'wrong');
  });

  test('a lab that goes with any lecture, and a course without lectures, have no links', () => {
    const early = [sec('X1', '51', LAB), sec('X1', '01', LECTURE), sec('X1', '02', LECTURE)];
    assert.equal(sectionLinks(early, new Set(['X1-01', 'X1-51'])).size, 0);
    assert.equal(sectionLinks([sec('LAB100', '51', LAB), sec('LAB100', '52', LAB)], new Set(['LAB100-51'])).size, 0);
  });

  test('a section with no activity counts as a lecture', () => {
    const list = [sec('M1', '01', ''), sec('M1', '51', LAB), sec('M1', '02', '')];
    const link = sectionLinks(list, new Set(['M1-02'])).get('M1-51');
    assert.equal(link?.lecture.section, '01');
    assert.equal(link?.state, 'wrong');
  });
});

describe('wrongPairs', () => {
  test('lecture 01 with lab 53 (listed under lecture 02) is a wrong pair', () => {
    const [pair, ...more] = wrongPairs(CS, chosen('01', '53'));
    assert.equal(more.length, 0);
    assert.equal(pair.section.section, '53');
    assert.equal(pair.lecture.section, '02');
    assert.deepEqual(
      pair.chosenLectures.map((l) => l.section),
      ['01'],
    );
  });

  test('a lab with its own lecture is fine, even next to another lecture', () => {
    assert.deepEqual(numbers(wrongPairs(CS, chosen('01', '51'))), []);
    assert.deepEqual(numbers(wrongPairs(CS, chosen('01', '02', '53'))), []);
  });

  test('a lab with no lecture in the timetable is not a pair', () => {
    assert.deepEqual(numbers(wrongPairs(CS, chosen('53'))), []);
  });

  test("another lecture's lab that is not added is not a wrong pair yet", () => {
    assert.deepEqual(numbers(wrongPairs(CS, chosen('01'))), []);
  });
});

describe('newWrongPairs', () => {
  test('adding a lab next to another lecture', () => {
    assert.deepEqual(numbers(newWrongPairs(CS, chosen('01'), chosen('01', '53'))), ['53']);
  });

  test('adding a lecture next to a lab of another lecture', () => {
    assert.deepEqual(numbers(newWrongPairs(CS, chosen('53'), chosen('53', '01'))), ['53']);
  });

  test("adding the lab's own lecture makes the pair right: nothing to warn about", () => {
    assert.deepEqual(numbers(newWrongPairs(CS, chosen('01', '53'), chosen('01', '53', '02'))), []);
  });

  test("removing a lab's lecture while another lecture stays", () => {
    assert.deepEqual(numbers(newWrongPairs(CS, chosen('01', '02', '53'), chosen('01', '53'))), ['53']);
  });

  test('a pair that was already wrong is not reported again', () => {
    assert.deepEqual(numbers(newWrongPairs(CS, chosen('01', '53'), chosen('01', '53', '51'))), []);
  });

  test('removing the only lecture leaves a lab alone, not a wrong pair', () => {
    assert.deepEqual(numbers(newWrongPairs(CS, chosen('01', '53'), chosen('53'))), []);
  });
});

describe('wrongPairCodes', () => {
  test('names the courses with a wrong pair', () => {
    const math = [sec('MATH201', '01', LECTURE), sec('MATH201', '51', LAB)];
    const groups = [
      { code: 'CS101', sections: CS },
      { code: 'MATH201', sections: math },
    ];
    const ids = new Set([...chosen('01', '53'), 'MATH201-01', 'MATH201-51']);
    assert.deepEqual([...wrongPairCodes(groups, ids)], ['CS101']);
    assert.deepEqual([...wrongPairCodes(groups, chosen('01', '51'))], []);
  });
});

describe('sample courses', () => {
  const byCode = new Map<string, Course[]>();
  for (const s of SAMPLE_COURSES) byCode.set(s.code, [...(byCode.get(s.code) ?? []), s]);
  const withLectures = [...byCode.values()].filter((list) => list.some(isLecture));

  const meet = (a: Course, b: Course) =>
    slotsOf(a).some((x) =>
      slotsOf(b).some(
        (y) =>
          x.days.some((d) => y.days.includes(d)) &&
          toMinutes(x.startTime) < toMinutes(y.endTime) &&
          toMinutes(y.startTime) < toMinutes(x.endTime),
      ),
    );

  test('every lab and tutorial is listed under a lecture of its course', () => {
    for (const list of withLectures) {
      const under = lectureOf(list);
      for (const s of list.filter((x) => !isLecture(x))) assert.ok(under.get(s.id), `${s.code} ${s.section}`);
    }
  });

  test('every lecture of a course with labs has its own lab', () => {
    for (const list of withLectures.filter((l) => l.some((s) => !isLecture(s)))) {
      for (const option of courseOptions(list)) {
        assert.ok(option.length > 1, `${option[0].code} ${option[0].section} has no lab`);
      }
    }
  });

  test('no lecture meets at the same time as its own lab', () => {
    for (const list of withLectures) {
      for (const [lecture, ...rest] of courseOptions(list)) {
        for (const s of rest) assert.ok(!meet(lecture, s), `${lecture.code} ${lecture.section} with ${s.section}`);
      }
    }
  });
});
