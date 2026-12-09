import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { codeAndSection, displayCode, hasSectionNumber } from '../../src/lib/courseCode.ts';

describe('displayCode', () => {
  test('writes every portal form as letters, a space, then the number', () => {
    assert.equal(displayCode('MATH.204'), 'MATH 204');
    assert.equal(displayCode('CHEM101'), 'CHEM 101');
    assert.equal(displayCode('IC 102'), 'IC 102');
    assert.equal(displayCode('  phys  243 '), 'PHYS 243');
    assert.equal(displayCode('CS-213'), 'CS 213');
    assert.equal(displayCode('عرب101'), 'عرب 101');
  });

  test('leaves anything else as it was', () => {
    assert.equal(displayCode('Test course'), 'Test course');
    assert.equal(displayCode('COURSE-12-B'), 'COURSE-12-B');
    assert.equal(displayCode(''), '');
  });
});

describe('codeAndSection', () => {
  test('adds the section when there is one', () => {
    assert.equal(codeAndSection({ code: 'MATH.204', section: '03' }), 'MATH 204 · 03');
    assert.equal(codeAndSection({ code: 'CS101', section: '51' }, 'الشعبة'), 'CS 101 · الشعبة 51');
  });

  test('leaves out the dash of a course added by hand', () => {
    assert.equal(codeAndSection({ code: 'ART101', section: '—' }), 'ART 101');
    assert.equal(codeAndSection({ code: 'ART101', section: '' }, 'section'), 'ART 101');
    assert.equal(hasSectionNumber(' — '), false);
    assert.equal(hasSectionNumber('01'), true);
  });
});
