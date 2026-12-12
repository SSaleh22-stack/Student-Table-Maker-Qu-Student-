import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { UNIVERSITIES } from '../../src/lib/portal/universities.ts';
import { searchUniversities } from '../../src/lib/portal/universitySearch.ts';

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
