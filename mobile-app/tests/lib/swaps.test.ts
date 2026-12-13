import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cleanCode, cleanNum, cleanPlace, cleanPost, cleanSection, cleanWhatsApp, daysLeft, matchOf, notifies, SWAP_TTL_MS, whatsAppText, type SwapItem } from '../../src/lib/swaps.ts';

const sec = (num: string) => ({ num });
const tt = (ar: string) => ar;

describe('cleaning what the app sends', () => {
  test('course codes in any spelling', () => {
    assert.equal(cleanCode('cs222'), 'CS 222');
    assert.equal(cleanCode(' CS-222 '), 'CS 222');
    assert.equal(cleanCode('math.204'), 'MATH 204');
    assert.equal(cleanCode('CS ٢٢٢'), 'CS 222');
    assert.equal(cleanCode('hello world'), null);
    assert.equal(cleanCode(''), null);
  });

  test('section numbers: digits only, Arabic-Indic too', () => {
    assert.equal(cleanNum('٥٩٨٩'), '5989');
    assert.equal(cleanSection({ num: '5989', activity: 'نظري', slots: [{ days: ['Sun', 'Tue', 'Bad'], startTime: '08:00', endTime: '09:15' }] })?.slots?.[0].days.join(), 'Sun,Tue');
    assert.equal(cleanSection({ num: '59a' }), null);
    assert.equal(cleanSection({ num: '1234567' }), null);
  });

  test('WhatsApp numbers become 9665XXXXXXXX', () => {
    for (const v of ['0551234567', '551234567', '+966 55 123 4567', '00966551234567', '٠٥٥١٢٣٤٥٦٧', '055-123-4567']) assert.equal(cleanWhatsApp(v), '966551234567', v);
    for (const v of ['0161234567', '05512345', '966161234567', 'abc']) assert.equal(cleanWhatsApp(v), null, v);
  });

  test('a place is a known university and a campus value', () => {
    assert.deepEqual(cleanPlace({ university: 'qu', campus: '1', campusLabel: 'مقر الجامعة الرئيس طلاب' }), { university: 'qu', campus: '1', campusLabel: 'مقر الجامعة الرئيس طلاب' });
    assert.equal(cleanPlace({ university: 'ksu', campus: '1' }), null);
    assert.equal(cleanPlace({ university: 'qu', campus: 'x' }), null);
  });

  test('a post needs a course, a wanted section and a number; the offered section is optional', () => {
    assert.deepEqual(cleanPost({ code: 'cs222', want: { num: '5989' }, has: null, whatsapp: '0551234567' }), { code: 'CS 222', want: { num: '5989' }, has: null, whatsapp: '966551234567' });
    assert.equal(cleanPost({ code: 'CS 222', college: ' الحاسب ', want: { num: '5989' }, whatsapp: '0551234567' })?.college, 'الحاسب');
    assert.equal(cleanPost({ code: 'CS 222', want: { num: '5989' }, whatsapp: 'no' }), null);
    assert.equal(cleanPost({ code: 'CS 222', whatsapp: '0551234567' }), null);
    // Wanting the section you already have is no swap.
    assert.equal(cleanPost({ code: 'CS 222', want: { num: '5989' }, has: { num: '5989' }, whatsapp: '0551234567' }), null);
  });
});

describe('matching', () => {
  const mine = { code: 'CS 222', want: sec('5989'), has: sec('5990') };

  test('a direct swap: they offer what I want and want what I offer', () => {
    assert.equal(matchOf(mine, { code: 'cs222', want: sec('5990'), has: sec('5989') }), 'direct');
  });

  test('they offer what I want but want another section', () => {
    assert.equal(matchOf(mine, { code: 'CS 222', want: sec('5991'), has: sec('5989') }), 'has');
  });

  test('another course, or not offering my section: no match', () => {
    assert.equal(matchOf(mine, { code: 'CS 223', want: sec('5990'), has: sec('5989') }), null);
    assert.equal(matchOf(mine, { code: 'CS 222', want: sec('5990'), has: null }), null);
    assert.equal(matchOf(mine, { code: 'CS 222', want: sec('5990'), has: sec('5991') }), null);
  });

  test('notifications: direct swaps, or any offer of the wanted section when I offer nothing', () => {
    assert.equal(notifies(mine, { code: 'CS 222', want: sec('5990'), has: sec('5989') }), true);
    assert.equal(notifies(mine, { code: 'CS 222', want: sec('5991'), has: sec('5989') }), false);
    assert.equal(notifies({ code: 'CS 222', want: sec('5989'), has: null }, { code: 'CS 222', want: sec('5991'), has: sec('5989') }), true);
  });
});

test('days left of the 45', () => {
  assert.equal(daysLeft(0, 0), 45);
  assert.equal(daysLeft(0, SWAP_TTL_MS - 1), 1);
  assert.equal(daysLeft(0, SWAP_TTL_MS + 5), 0);
});

test('the WhatsApp message names both sections', () => {
  const other: SwapItem = { id: 'a', code: 'CS 222', want: sec('5990'), has: sec('5989'), createdAt: 0, status: 'open' };
  assert.match(whatsAppText(other, { has: sec('5990') }, tt), /تعرض 5989 وأنا أعرض 5990/);
  assert.match(whatsAppText(other, null, tt), /تعرض الشعبة 5989 في CS 222/);
});
