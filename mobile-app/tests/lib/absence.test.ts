import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { calculateAbsence } from '../../src/lib/absence.ts';

const at = (hoursAbsent: number, hoursPerWeek = 4) =>
  calculateAbsence({ studyWeeks: 15, hoursPerWeek, hoursAbsent, maxAbsencePercent: 25 });

describe('calculateAbsence: deprivation starts above the limit', () => {
  test('exactly at the limit is still allowed, with nothing left', () => {
    const r = at(15); // 15 of 60 hours = 25%
    assert.equal(r.canStillAttend, true);
    assert.equal(r.hoursRemaining, 0);
    assert.equal(r.warningLevel, 'danger');
  });

  test('above the limit is exceeded', () => {
    const r = at(16);
    assert.equal(r.canStillAttend, false);
    assert.equal(r.warningLevel, 'exceeded');
  });

  test('a fractional limit (3.75 of 15) is reached, not exceeded', () => {
    assert.equal(at(3.75, 1).canStillAttend, true);
    assert.equal(at(4, 1).canStillAttend, false);
  });
});
