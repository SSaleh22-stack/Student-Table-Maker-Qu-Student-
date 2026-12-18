import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { HIDDEN_UNIVERSITIES, PICKER_UNIVERSITIES, UNIVERSITIES } from '../../src/lib/portal/universities.ts';
import { pickerOrder, searchUniversities } from '../../src/lib/portal/universitySearch.ts';

const ids = (q: string) => searchUniversities(UNIVERSITIES, q).map((h) => h.university.id);
const aliasOf = (q: string) => searchUniversities(UNIVERSITIES, q).find((h) => h.university.id === 'rcjy')?.alias;

describe('the import’s university search', () => {
  test('an empty search shows every university, none by another name', () => {
    const all = searchUniversities(UNIVERSITIES, '  ');
    assert.equal(all.length, UNIVERSITIES.length);
    assert.ok(all.every((h) => !h.alias));
  });

  test('by its Arabic or English name, any hamza or case', () => {
    assert.deepEqual(ids('جامعة الملك'), ['kku', 'ksu']);
    assert.deepEqual(ids('KING SAUD'), ['ksu']);
    assert.deepEqual(ids('الاسلامية'), ['iu']);
  });

  test('Jubail and Yanbu Industrial College find the Royal Commission colleges, saying which', () => {
    assert.deepEqual(ids('الجبيل الصناعية'), ['rcjy']);
    assert.deepEqual(aliasOf('الجبيل الصناعيه'), { name: 'كلية الجبيل الصناعية', nameEn: 'Jubail Industrial College' });
    assert.deepEqual(aliasOf('ينبع الصناعية'), { name: 'كلية ينبع الصناعية', nameEn: 'Yanbu Industrial College' });
    assert.deepEqual(aliasOf('yanbu industrial'), { name: 'كلية ينبع الصناعية', nameEn: 'Yanbu Industrial College' });
    assert.deepEqual(aliasOf('معهد الجبيل'), { name: 'معهد الجبيل التقني', nameEn: 'Jubail Technical Institute' });
  });

  test('its own name wins: no other name is shown then', () => {
    assert.deepEqual(ids('الجبيل'), ['rcjy']);
    assert.equal(aliasOf('الجبيل'), undefined);
  });
});

describe('the picker’s order', () => {
  const order = (last: string | null) => pickerOrder(UNIVERSITIES, last).map((u) => u.id);

  test('QU first, then the list as it is, with nothing picked before', () => {
    assert.deepEqual(order(null), UNIVERSITIES.map((u) => u.id));
    assert.equal(order(null)[0], 'qu');
  });

  test('QU stays first; the university picked last time comes right after it', () => {
    const o = order('ksu');
    assert.deepEqual(o.slice(0, 2), ['qu', 'ksu']);
    assert.equal(o.length, UNIVERSITIES.length);
    assert.equal(new Set(o).size, o.length);
  });

  test('QU picked last time: the usual order; an unknown id changes nothing', () => {
    assert.deepEqual(order('qu'), UNIVERSITIES.map((u) => u.id));
    assert.deepEqual(order('gone'), UNIVERSITIES.map((u) => u.id));
  });
});

describe('the universities the picker offers', () => {
  test('only those publishing sections, QU first', () => {
    assert.deepEqual(PICKER_UNIVERSITIES.map((u) => u.id), ['qu', 'iu', 'psau', 'psu', 'bu', 'ksu', 'fayha']);
  });

  test('sign-in only: Prince Sattam (its guest page lists no sections) and Al Baha (its timetable); the others offer every way', () => {
    assert.deepEqual(PICKER_UNIVERSITIES.filter((u) => u.signInOnly).map((u) => u.id), ['psau', 'bu']);
  });

  test('every hidden id is a real university, and QU is never hidden', () => {
    for (const id of HIDDEN_UNIVERSITIES) assert.ok(UNIVERSITIES.some((u) => u.id === id), id);
    assert.ok(!HIDDEN_UNIVERSITIES.has('qu'));
  });

  test('a hidden university picked last time adds nothing to the order', () => {
    assert.deepEqual(pickerOrder(PICKER_UNIVERSITIES, 'rcjy').map((u) => u.id), PICKER_UNIVERSITIES.map((u) => u.id));
  });
});
