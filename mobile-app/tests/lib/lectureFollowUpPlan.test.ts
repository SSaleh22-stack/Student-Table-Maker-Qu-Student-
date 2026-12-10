import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { followUpTime, isFollowUpId, planFollowUpSync } from '../../src/lib/lectureFollowUpPlan.ts';

const NOW = Date.UTC(2026, 11, 10, 10, 10, 30);
const MIN = 60_000;
const id = (ms: number, code = 'TEST101', lang = 'ar') => `lecture-${ms}-${code}-${lang}`;

describe('planFollowUpSync', () => {
  test('keeps a due notification Android has not shown yet, even if no longer wanted', () => {
    const due = id(NOW - 30_000);
    const { cancel, add } = planFollowUpSync([due], [], NOW);
    assert.deepEqual(cancel, []);
    assert.deepEqual(add, []);
  });

  test('leaves wanted ones alone and adds only the missing ones', () => {
    const a = id(NOW + 10 * MIN);
    const b = id(NOW + 70 * MIN);
    const { cancel, add } = planFollowUpSync([a], [{ id: a }, { id: b }], NOW);
    assert.deepEqual(cancel, []);
    assert.deepEqual(add, [{ id: b }]);
  });

  test('cancels future ones that are no longer wanted (timetable or language changed)', () => {
    const old = id(NOW + 10 * MIN, 'TEST101', 'ar');
    const now = id(NOW + 10 * MIN, 'TEST101', 'en');
    const { cancel, add } = planFollowUpSync([old], [{ id: now }], NOW);
    assert.deepEqual(cancel, [old]);
    assert.deepEqual(add, [{ id: now }]);
  });

  test('never touches the before-lecture alerts or other notifications', () => {
    const alert = `lecture-alert-${NOW + 5 * MIN}-TEST101`;
    const task = 'task-abc';
    const { cancel } = planFollowUpSync([alert, task], [], NOW);
    assert.deepEqual(cancel, []);
    assert.equal(isFollowUpId(alert), false);
    assert.equal(isFollowUpId(task), false);
  });

  test('reads the time from old and new names', () => {
    assert.equal(followUpTime(`lecture-${NOW}-MATH 204`), NOW);
    assert.equal(followUpTime(id(NOW)), NOW);
  });
});
