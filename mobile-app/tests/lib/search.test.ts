import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { searchKey, searchMatcher } from '../../src/lib/search.ts';

describe('course search', () => {
  test('codes match whatever spaces and dots the portal or the student used', () => {
    assert.ok(searchMatcher('math204')('MATH.204'));
    assert.ok(searchMatcher('MATH 204')('MATH.204'));
    assert.ok(searchMatcher('cs214')('CS 214'));
    assert.ok(searchMatcher('cs-214')('CS 214'));
    assert.ok(searchMatcher('math 218')('MATH218'));
    assert.ok(!searchMatcher('math205')('MATH.204'));
  });

  test('Arabic letters match without hamza, taa marbuta or alef maqsura variants', () => {
    assert.ok(searchMatcher('الاقتصادي')('النظام الاقتصادي في الإسلام'));
    assert.ok(searchMatcher('الاسلام')('النظام الاقتصادي في الإسلام'));
    assert.ok(searchMatcher('المعادلات التفاضليه')('المعادلات التفاضلية'));
    assert.ok(searchMatcher('مصطفي')('مصطفى'));
    assert.ok(searchMatcher('محمد')('مُحَمَّد'));
  });

  test('Arabic digits match Latin ones', () => {
    assert.ok(searchMatcher('cs٢١٤')('CS 214'));
    assert.equal(searchKey('٠١'), '01');
  });

  test('any of the given texts can match; missing ones are skipped', () => {
    const m = searchMatcher('العنقري');
    assert.ok(m('IC 103', 'النظام الاقتصادي', undefined, 'يعقوب يوسف حمد العنقري'));
    assert.ok(!m('IC 103', null, 'النظام الاقتصادي'));
  });

  test('an empty search matches everything', () => {
    assert.ok(searchMatcher('')('CS 214'));
    assert.ok(searchMatcher('   ')('CS 214'));
    assert.ok(searchMatcher(' . ')());
  });
});
