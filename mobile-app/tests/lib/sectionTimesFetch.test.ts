import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { dayOf, fillSectionTimes, readDetailsAnswer } from '../../../src/content/extractCourses.ts';

/**
 * The sign-in reader's time fetch (King Saud's portal leaves the times out of its rows). It runs
 * inside the portal page; here the page's address, its HTML parser and fetch are stand-ins.
 */

const ANSWER = 'x#__#محمد ناصر الشهري#__#3#__#10:30 ص - 12:30 م#__#1449-01-11#__# 1 3 5 @t 08:00 ص - 08:50 ص @r 0110 16 1 B 004';

const realFetch = globalThis.fetch;
const g = globalThis as unknown as { location?: URL; DOMParser?: unknown };

beforeEach(() => {
  g.location = new URL('https://edugate.ksu.edu.sa/ksu/ui/student/offeredCourses/index/offeredCoursesIndex.faces');
  g.DOMParser = class {
    parseFromString(html: string) {
      return { body: { textContent: html.replace(/<[^>]*>/g, ' ') } };
    }
  };
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete g.location;
  delete g.DOMParser;
});

const section = (code: string, row?: number) => ({
  id: `${code}-1-${row ?? 0}`,
  code,
  name: 'مقرر',
  section: '1',
  days: [],
  startTime: '',
  endTime: '',
  ...(row === undefined ? {} : { __details: { row, campus: '1' } }),
});

describe('readDetailsAnswer: one section from the portal’s answer', () => {
  test('instructor, class times and the exam', () => {
    assert.deepEqual(readDetailsAnswer(ANSWER), {
      instructor: 'محمد ناصر الشهري',
      slots: [{ days: ['Sun', 'Tue', 'Thu'], startTime: '08:00', endTime: '08:50', location: '0110 16 1 B 004' }],
      exam: { day: 'Tue', date: '1449-01-11', startTime: '10:30', endTime: '12:30' },
    });
  });

  test('“لم يحدد من الكلية” is no instructor, and a short answer is none', () => {
    assert.equal(readDetailsAnswer(ANSWER.replace('محمد ناصر الشهري', 'لم يحدد من الكلية'))?.instructor, '');
    assert.equal(readDetailsAnswer('session ended'), null);
  });
});

describe('fillSectionTimes', () => {
  test('asks the portal for the marked sections only, and leaves no mark behind', async () => {
    const asked: { url: string; method?: string }[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      asked.push({ url: String(url), method: init?.method });
      return new Response(ANSWER, { headers: { 'content-type': 'text/plain; charset=UTF-8' } });
    }) as typeof fetch;
    const progress: string[] = [];
    const r = await fillSectionTimes([section('ARAB 101'), section('CHN 101', 4)], (done, total) => progress.push(`${done}/${total}`));
    assert.deepEqual(asked, [
      { url: 'https://edugate.ksu.edu.sa/ksu/ajaxGetSectionAllocationsServlet?courseIndex=4&campusCode=1', method: 'POST' },
    ]);
    assert.deepEqual(progress, ['1/1']);
    assert.equal(r.missing, 0);
    assert.deepEqual(r.courses[0], section('ARAB 101'));
    const filled = r.courses[1] as unknown as Record<string, unknown>;
    assert.equal('__details' in filled, false);
    assert.deepEqual(filled.days, ['Sun', 'Tue', 'Thu']);
    assert.equal(filled.startTime, '08:00');
    assert.equal(filled.location, '0110 16 1 B 004');
    assert.equal(filled.instructor, 'محمد ناصر الشهري');
    assert.deepEqual(filled.finalExam, { day: 'Tue', date: '1449-01-11', startTime: '10:30', endTime: '12:30' });
  });

  test('asks once more for a section whose answer didn’t come, then leaves it without times', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response('error', { status: 500 });
    }) as typeof fetch;
    const r = await fillSectionTimes([section('CHN 101', 4)]);
    assert.equal(calls, 2);
    assert.equal(r.missing, 1);
    assert.equal(r.courses[0].startTime, '');
    assert.equal('__details' in r.courses[0], false);
  });

  test('nothing marked: no request at all', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response('');
    }) as typeof fetch;
    const r = await fillSectionTimes([section('ARAB 101')]);
    assert.equal(calls, 0);
    assert.equal(r.missing, 0);
  });
});

describe('the sign-in reader’s days', () => {
  test('numbers, letters or names, in Arabic or English', () => {
    for (const d of ['3', '٣', 'ث', 'الثلاثاء', 'Tue', 'Tuesday']) assert.equal(dayOf(d), 'Tue', d);
    for (const d of ['1', 'ح', 'الأحد', 'Sunday']) assert.equal(dayOf(d), 'Sun', d);
    for (const d of ['0', '8', '35', 'ب', '']) assert.equal(dayOf(d), undefined, d);
  });

  test('a details answer with day names (and its exam day as a name)', () => {
    const r = readDetailsAnswer('x#__#د. سارة#__#الثلاثاء#__#10:30 ص - 12:30 م#__#1449-01-11#__# الأحد الثلاثاء @t 08:00 ص - 08:50 ص @r A1 @n Wed @t 01:00 PM - 02:15 PM @r B2');
    assert.ok(r);
    assert.deepEqual(r.slots.map((s) => s.days), [['Sun', 'Tue'], ['Wed']]);
    assert.equal(r.slots[1].startTime, '13:00');
    assert.equal(r.exam?.day, 'Tue');
  });
});
