import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  arabicCountForm,
  CLASHES,
  COURSES,
  CREDIT_HOURS,
  moreClashesArabic,
  SECTIONS,
  WEEKLY_HOURS,
} from '../../src/lib/export/counts.ts';
import { meetingRooms, sharedRoom } from '../../src/lib/export/rooms.ts';
import type { Course } from '../../src/lib/types.ts';

const section = (over: Partial<Course>): Course => ({
  id: 'MATH204-1643',
  code: 'MATH.204',
  name: 'Calculus',
  section: '1643',
  days: [],
  startTime: '',
  endTime: '',
  ...over,
});

describe('rooms of a section', () => {
  test('a section that meets in two rooms keeps each room with its own time', () => {
    // MATH 204 · 1643 from the QA report: Tuesday in 201 ب, Sunday in 204 أ.
    const s = section({
      location: '201 ب (B)',
      timeSlots: [
        { days: ['Tue'], startTime: '15:00', endTime: '16:00', location: '201 ب (B)' },
        { days: ['Sun'], startTime: '07:00', endTime: '07:50', location: '204 أ (A)' },
      ],
    });
    assert.deepEqual(meetingRooms(s), ['201 ب (B)', '204 أ (A)']);
    assert.equal(sharedRoom(s), undefined);
  });

  test('one room for every meeting is said once', () => {
    const s = section({
      location: '101',
      timeSlots: [
        { days: ['Sun', 'Tue'], startTime: '08:00', endTime: '08:50', location: '101' },
        { days: ['Thu'], startTime: '10:00', endTime: '11:40' },
      ],
    });
    assert.deepEqual(meetingRooms(s), ['101', '101']);
    assert.equal(sharedRoom(s), '101');
  });

  test('a meeting without a room of its own is in the section room, or in none', () => {
    const plain = section({ days: ['Mon'], startTime: '09:00', endTime: '09:50', location: ' 12 ' });
    assert.equal(sharedRoom(plain), '12');

    const halfKnown = section({
      timeSlots: [
        { days: ['Mon'], startTime: '09:00', endTime: '09:50', location: '12' },
        { days: ['Wed'], startTime: '09:00', endTime: '09:50' },
      ],
    });
    assert.deepEqual(meetingRooms(halfKnown), ['12', null]);
    assert.equal(sharedRoom(halfKnown), undefined);
  });

  test('a section with no time still has its room', () => {
    assert.equal(sharedRoom(section({ location: 'Lab 3' })), 'Lab 3');
    assert.equal(sharedRoom(section({})), null);
  });
});

describe('Arabic count agreement', () => {
  test('1 and 2 have their own forms, 3–10 the plural, 11 and more the singular', () => {
    assert.equal(arabicCountForm(1, WEEKLY_HOURS), 'ساعة أسبوعياً');
    assert.equal(arabicCountForm(2, WEEKLY_HOURS), 'ساعتان أسبوعياً');
    assert.equal(arabicCountForm(5, WEEKLY_HOURS), 'ساعات أسبوعياً');
    assert.equal(arabicCountForm(10, WEEKLY_HOURS), 'ساعات أسبوعياً');
    assert.equal(arabicCountForm(17, WEEKLY_HOURS), 'ساعة أسبوعياً');

    assert.equal(arabicCountForm(1, COURSES), 'مقرر');
    assert.equal(arabicCountForm(2, COURSES), 'مقرران');
    assert.equal(arabicCountForm(6, COURSES), 'مقررات');
    assert.equal(arabicCountForm(11, COURSES), 'مقرراً');

    assert.equal(arabicCountForm(3, SECTIONS), 'شعب');
    assert.equal(arabicCountForm(12, SECTIONS), 'شعبة');
    assert.equal(arabicCountForm(2, CREDIT_HOURS), 'ساعتان معتمدتان');
    assert.equal(arabicCountForm(9, CREDIT_HOURS), 'ساعات معتمدة');
    assert.equal(arabicCountForm(0, CLASHES), 'تعارض');
    assert.equal(arabicCountForm(4, CLASHES), 'تعارضات');
  });

  test('hundreds and fractions follow the same rules', () => {
    assert.equal(arabicCountForm(100, COURSES), 'مقرر');
    assert.equal(arabicCountForm(103, COURSES), 'مقررات');
    assert.equal(arabicCountForm(111, COURSES), 'مقرراً');
    assert.equal(arabicCountForm(7.5, WEEKLY_HOURS), 'ساعة أسبوعياً');
  });

  test('clashes left out of the note', () => {
    assert.equal(moreClashesArabic(1), 'وتعارض آخر');
    assert.equal(moreClashesArabic(2), 'وتعارضان آخران');
    assert.equal(moreClashesArabic(4), 'و 4 تعارضات أخرى');
    assert.equal(moreClashesArabic(12), 'و 12 تعارضاً آخر');
  });
});
