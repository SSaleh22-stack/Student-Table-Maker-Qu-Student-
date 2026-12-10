import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  carryChoices,
  courseFromDraft,
  draftFromCourse,
  emptyDraft,
  emptySlot,
  hasErrors,
  isManualCourse,
  mergeImport,
  newManualId,
  NO_SECTION,
  validateDraft,
  type ManualDraft,
} from '../../src/lib/manualCourses.ts';
import type { Course } from '../../src/lib/types.ts';

const draft = (patch: Partial<ManualDraft>): ManualDraft => ({ ...emptyDraft(), ...patch });

const imported = (id: string, code: string): Course => ({
  id,
  code,
  name: code,
  section: '01',
  days: ['Sun'],
  startTime: '08:00',
  endTime: '09:00',
});

describe('validateDraft', () => {
  test('only the code and the name are required', () => {
    const e = validateDraft(emptyDraft());
    assert.equal(e.code, 'missing');
    assert.equal(e.name, 'missing');
    assert.deepEqual(e.slots, [null]);
    assert.equal(hasErrors(validateDraft(draft({ code: 'CS101', name: 'Intro' }))), false);
  });

  test('spaces alone do not count', () => {
    const e = validateDraft(draft({ code: '  ', name: '\t' }));
    assert.equal(e.code, 'missing');
    assert.equal(e.name, 'missing');
  });

  test('a half-filled time slot says what is missing', () => {
    const base = { code: 'CS101', name: 'Intro' };
    const slot = (s: Partial<ReturnType<typeof emptySlot>>) => validateDraft(draft({ ...base, slots: [{ ...emptySlot(), ...s }] })).slots[0];
    assert.equal(slot({ startTime: '08:00', endTime: '09:00' }), 'noDays');
    assert.equal(slot({ location: 'Room 5' }), 'noDays');
    assert.equal(slot({ days: ['Sun'] }), 'noStart');
    assert.equal(slot({ days: ['Sun'], startTime: '08:00' }), 'noEnd');
    assert.equal(slot({ days: ['Sun'], startTime: '09:00', endTime: '09:00' }), 'endBeforeStart');
    assert.equal(slot({ days: ['Sun'], startTime: '13:00', endTime: '11:30' }), 'endBeforeStart');
    assert.equal(slot({ days: ['Sun'], startTime: '08:00', endTime: '09:40' }), null);
  });

  test('credit hours and exam period must be small numbers when given', () => {
    const base = { code: 'CS101', name: 'Intro' };
    assert.equal(validateDraft(draft({ ...base, hours: 'three' })).hours, 'invalid');
    assert.equal(validateDraft(draft({ ...base, hours: '13' })).hours, 'invalid');
    assert.equal(validateDraft(draft({ ...base, hours: '0' })).hours, undefined);
    assert.equal(validateDraft(draft({ ...base, examPeriod: 'x' })).exam, 'invalid');
    assert.equal(validateDraft(draft({ ...base, examPeriod: '3' })).exam, undefined);
  });
});

describe('courseFromDraft', () => {
  test('a course with no time is saved without one, and an empty section reads as not set', () => {
    const c = courseFromDraft(draft({ code: ' cs 101 ', name: '  Intro   to CS ' }), 'manual-a');
    assert.equal(c.id, 'manual-a');
    assert.equal(c.code, 'CS 101');
    assert.equal(c.name, 'Intro to CS');
    assert.equal(c.section, NO_SECTION);
    assert.deepEqual(c.days, []);
    assert.equal(c.startTime, '');
    assert.equal(c.endTime, '');
    assert.equal(c.timeSlots, undefined);
    assert.equal(c.finalExam, undefined);
    assert.equal(c.hours, undefined);
  });

  test('one slot is stored on the section itself, days in week order', () => {
    const c = courseFromDraft(
      draft({
        code: 'CS101',
        name: 'Intro',
        section: '02',
        hours: '03',
        activity: 'عملي',
        instructor: ' Dr. Ali ',
        examPeriod: '2',
        slots: [{ days: ['Tue', 'Sun'], startTime: '08:00', endTime: '09:30', location: ' B5 · 201 ' }],
      }),
      'manual-b',
    );
    assert.deepEqual(c.days, ['Sun', 'Tue']);
    assert.equal(c.startTime, '08:00');
    assert.equal(c.endTime, '09:30');
    assert.equal(c.location, 'B5 · 201');
    assert.equal(c.timeSlots, undefined);
    assert.equal(c.section, '02');
    assert.equal(c.hours, '3');
    assert.equal(c.activity, 'عملي');
    assert.equal(c.classType, 'practical');
    assert.equal(c.instructor, 'Dr. Ali');
    assert.deepEqual(c.finalExam, { day: '', startTime: '', endTime: '', date: '2' });
  });

  test('several slots are kept like the portal import keeps them; blank slots are dropped', () => {
    const c = courseFromDraft(
      draft({
        code: 'MATH201',
        name: 'Calculus',
        slots: [
          { days: ['Sun', 'Tue'], startTime: '10:00', endTime: '11:30', location: 'A1' },
          emptySlot(),
          { days: ['Wed'], startTime: '13:00', endTime: '14:40', location: '' },
        ],
      }),
      'manual-c',
    );
    assert.deepEqual(c.days, ['Sun', 'Tue', 'Wed']);
    assert.equal(c.startTime, '10:00');
    assert.equal(c.endTime, '11:30');
    assert.equal(c.location, 'A1');
    assert.deepEqual(c.timeSlots, [
      { days: ['Sun', 'Tue'], startTime: '10:00', endTime: '11:30', location: 'A1' },
      { days: ['Wed'], startTime: '13:00', endTime: '14:40' },
    ]);
  });
});

describe('draftFromCourse', () => {
  test('editing a saved course gives back what was typed', () => {
    const typed = draft({
      code: 'MATH201',
      name: 'Calculus',
      section: '',
      hours: '4',
      activity: 'نظري',
      instructor: 'Dr. Sara',
      examPeriod: '5',
      slots: [
        { days: ['Sun', 'Tue'], startTime: '10:00', endTime: '11:30', location: 'A1' },
        { days: ['Wed'], startTime: '13:00', endTime: '14:40', location: '' },
      ],
    });
    assert.deepEqual(draftFromCourse(courseFromDraft(typed, 'manual-d')), typed);
  });

  test('a course with no time opens with one empty slot', () => {
    const d = draftFromCourse(courseFromDraft(draft({ code: 'GS101', name: 'Project' }), 'manual-e'));
    assert.deepEqual(d.slots, [emptySlot()]);
    assert.equal(d.section, '');
  });
});

describe('ids and imports', () => {
  test('hand-added ids are recognised', () => {
    const id = newManualId(1_700_000_000_000, () => 0.123456);
    assert.ok(id.startsWith('manual-'));
    assert.equal(isManualCourse({ id }), true);
    assert.equal(isManualCourse({ id: 'CS101-01-3' }), false);
  });

  test('an import replaces the portal courses and keeps the hand-added ones', () => {
    const mine = courseFromDraft(draft({ code: 'CS101', name: 'Mine' }), 'manual-x');
    const before = [imported('CS101-01-0', 'CS101'), imported('OLD-01-1', 'OLD'), mine];
    const after = mergeImport(before, [imported('CS101-01-0', 'CS101'), imported('NEW-01-2', 'NEW')]);
    assert.deepEqual(
      after.map((c) => c.id),
      ['CS101-01-0', 'NEW-01-2', 'manual-x'],
    );
  });
});

describe('carryChoices', () => {
  const sec = (id: string, code: string, section: string, activity?: string): Course => ({ ...imported(id, code), section, activity });

  test('keeps a choice whose id is still offered', () => {
    const before = [sec('CS101-01-0', 'CS101', '01')];
    assert.deepEqual(carryChoices(before, ['CS101-01-0'], before), { ids: ['CS101-01-0'], lost: [] });
  });

  test('finds a section again when the portal numbers its rows differently', () => {
    const before = [sec('MATH.204-1642-40', 'MATH.204', '1642', 'نظري'), sec('MATH.204-1643-41', 'MATH.204', '1643', 'تدريب')];
    const after = [sec('MATH 204-1643-7', 'MATH 204', '1643', 'تدريب'), sec('MATH 204-1642-6', 'MATH 204', '1642', 'نظري')];
    const r = carryChoices(before, ['MATH.204-1642-40', 'MATH.204-1643-41'], after);
    assert.deepEqual(r.ids, ['MATH 204-1642-6', 'MATH 204-1643-7']);
    assert.deepEqual(r.lost, []);
  });

  test('prefers the same activity when a section number repeats', () => {
    const before = [sec('PHYS-10-1', 'PHYS422', '10', 'عملي')];
    const after = [sec('PHYS-10-5', 'PHYS 422', '10', 'نظري'), sec('PHYS-10-6', 'PHYS 422', '10', 'عملي')];
    assert.deepEqual(carryChoices(before, ['PHYS-10-1'], after).ids, ['PHYS-10-6']);
  });

  test('reports sections the new import no longer offers', () => {
    const gone = sec('IC103-2269-3', 'IC 103', '2269');
    const r = carryChoices([gone], ['IC103-2269-3'], [sec('IC103-2270-3', 'IC 103', '2270')]);
    assert.deepEqual(r, { ids: [], lost: [gone] });
  });

  test('drops ids it never knew and repeats', () => {
    const before = [sec('A-01-0', 'A100', '01')];
    assert.deepEqual(carryChoices(before, ['A-01-0', 'A-01-0', 'ghost'], before), { ids: ['A-01-0'], lost: [] });
  });
});
