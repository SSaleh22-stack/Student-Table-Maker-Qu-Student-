import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { remainingUntil } from '../../src/lib/taskRemaining.ts';

const HOUR = 60;
const DAY = 24 * HOUR;
/** Monday 21 December 2026, 10:00 */
const now = new Date(2026, 11, 21, 10, 0);
const on = (day: number, h = 23, m = 59, s = 0) => new Date(2026, 11, day, h, m, s);

describe('a task with a time', () => {
  test('24 hours or more: days by date, not by full 24 hours', () => {
    assert.deepEqual(remainingUntil(on(23, 9, 0), true, now), { kind: 'left', minutes: 2 * DAY }); // 47 h
    assert.deepEqual(remainingUntil(on(23, 22, 0), true, now), { kind: 'left', minutes: 2 * DAY }); // 60 h
    assert.deepEqual(remainingUntil(on(22, 10, 0), true, now), { kind: 'left', minutes: DAY }); // exactly 24 h
  });

  test('under 24 hours: hours, also when it is tomorrow', () => {
    assert.deepEqual(remainingUntil(on(22, 9, 59), true, now), { kind: 'left', minutes: 23 * HOUR });
    assert.deepEqual(remainingUntil(on(21, 12, 59), true, now), { kind: 'left', minutes: 2 * HOUR });
    assert.deepEqual(remainingUntil(on(21, 11, 0), true, now), { kind: 'left', minutes: HOUR });
  });

  test('under an hour: minutes, down to 0 at the due time', () => {
    assert.deepEqual(remainingUntil(on(21, 10, 59), true, now), { kind: 'left', minutes: 59 });
    assert.deepEqual(remainingUntil(on(21, 10, 0, 20), true, now), { kind: 'left', minutes: 1 });
    assert.deepEqual(remainingUntil(now, true, now), { kind: 'left', minutes: 0 });
  });

  test('late: minutes, hours, then days by date', () => {
    assert.deepEqual(remainingUntil(on(21, 9, 59, 30), true, now), { kind: 'late', minutes: 0 });
    assert.deepEqual(remainingUntil(on(21, 9, 30), true, now), { kind: 'late', minutes: 30 });
    assert.deepEqual(remainingUntil(on(20, 23, 0), true, now), { kind: 'late', minutes: 11 * HOUR });
    assert.deepEqual(remainingUntil(on(19, 23, 0), true, now), { kind: 'late', minutes: 2 * DAY });
  });
});

describe('a task without a time', () => {
  test('its own day is just "today"', () => {
    assert.deepEqual(remainingUntil(on(21), false, now), { kind: 'today' });
  });

  test('other days count by date, never in hours', () => {
    assert.deepEqual(remainingUntil(on(22), false, on(21, 23, 50)), { kind: 'left', minutes: DAY });
    assert.deepEqual(remainingUntil(on(20), false, on(21, 0, 5)), { kind: 'late', minutes: DAY });
    assert.deepEqual(remainingUntil(on(31), false, now), { kind: 'left', minutes: 10 * DAY });
  });

  test('counts across the end of the year', () => {
    assert.deepEqual(remainingUntil(new Date(2027, 0, 2), false, on(31, 12, 0)), { kind: 'left', minutes: 2 * DAY });
  });
});
