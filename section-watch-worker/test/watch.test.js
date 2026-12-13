import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { applyRead, readPage, samePage, slim } from '../src/check.js';
import { changeMessages, isPushToken } from '../src/push.js';

const source = { campus: '1', degree: '1', collegeId: '35', major: 'علوم الحاسب', term: '' };
const sec = (code, section, status, extra = {}) => ({ code, name: 'الإحصاء', section, activity: 'نظري', status, days: ['Sun'], startTime: '08:00', endTime: '09:40', ...extra });
const ok = (term, courses) => ({ ok: true, term, courses });
const record = (watches = [{ code: 'STAT201', events: ['opened', 'closed'] }]) => ({ v: 3, state: 'idle', source, watches, lang: 'ar' });

describe('one read of the page', () => {
  test('the first read only starts the comparison; the next one tells what changed', () => {
    const w = record();
    assert.deepEqual(applyRead(w, ok('482', [sec('STAT201', '02', 'closed')]), 1000), []);
    assert.equal(w.state, 'ok');
    assert.equal(w.lastRead, 1000);
    const msgs = applyRead(w, ok('482', [sec('STAT201', '02', 'open')]), 2000);
    assert.deepEqual(msgs.map((m) => m.title), ['فُتحت شعبة في STAT 201']);
  });

  test('another term is never compared with the last one (section numbers repeat with another state)', () => {
    const w = record();
    applyRead(w, ok('481', [sec('STAT201', '02', 'closed')]), 1000);
    // The latest term moved on: 482's section 02 is open, but that is no opening.
    assert.deepEqual(applyRead(w, ok('482', [sec('STAT201', '02', 'open')]), 2000), []);
    assert.equal(w.readKey, '1|1|35|علوم الحاسب|482');
    // From then on, 482 is compared with 482.
    assert.equal(applyRead(w, ok('482', [sec('STAT201', '02', 'closed')]), 3000)[0].title, 'أُغلقت شعبة في STAT 201');
  });

  test('a failed read keeps the last one, counts, and says why', () => {
    const w = record();
    applyRead(w, ok('482', [sec('STAT201', '02', 'closed')]), 1000);
    assert.deepEqual(applyRead(w, { ok: false, reason: 'network' }, 2000), []);
    assert.equal(w.state, 'failed');
    assert.equal(w.failures, 1);
    assert.equal(w.reason, 'network');
    assert.equal(w.lastRead, 1000);
    assert.equal(applyRead(w, ok('482', [sec('STAT201', '02', 'open')]), 3000).length, 1);
    assert.equal(w.failures, 0);
  });

  test('only the watched courses are kept, with what a push names', () => {
    const w = record();
    applyRead(w, ok('482', [sec('STAT201', '02', 'open', { location: 'R1', hours: '3' }), sec('MATH105', '01', 'open')]), 1000);
    assert.deepEqual(w.sections.map((s) => s.code), ['STAT201']);
    assert.equal('location' in w.sections[0], false);
    assert.equal(slim([sec('A1', '1', 'open')]).length, 1);
  });

  test('the same page and term', () => {
    assert.equal(samePage(source, { ...source, majorLabel: 'x' }), true);
    assert.equal(samePage(source, { ...source, term: '481' }), false);
    assert.equal(samePage(null, source), false);
  });
});

describe('reading the page', () => {
  test("QU can't be reached, or the major isn't listed: a failed read", async () => {
    const down = async () => {
      throw new TypeError('Network request failed');
    };
    assert.deepEqual(await readPage(source, down), { ok: false, reason: 'network' });
    const noMajors = async () =>
      new Response(
        '<html><body><form id="main" name="main" method="post" action="/qu/x.faces"><input type="hidden" name="javax.faces.ViewState" value="1:2" /><select id="select2" name="select2"><option value="1">الرئيس</option></select><select id="select1" name="select1"><option value="1">بكالوريوس</option></select></form></body></html>',
        { status: 200 },
      );
    assert.deepEqual(await readPage(source, noMajors), { ok: false, reason: 'noMajor' });
  });
});

describe('push messages', () => {
  const s = (code, section, activity = 'نظري') => ({ code, name: 'الإحصاء', section, activity });
  const opened = (section) => ({ event: 'opened', section });

  test('one message per change, in the language asked', () => {
    const [m] = changeMessages([opened(s('STAT201', '02', 'عملي'))], 'en');
    assert.equal(m.title, 'A section opened in STAT 201');
    assert.equal(m.body, 'Section 02 · Lab · الإحصاء');
    assert.deepEqual(m.data, { kind: 'section-watch' });
    assert.equal(changeMessages([opened(s('STAT201', '02'))], 'ar')[0].title, 'فُتحت شعبة في STAT 201');
    assert.equal(changeMessages([{ event: 'closed', section: s('STAT201', '02') }], 'ar')[0].title, 'أُغلقت شعبة في STAT 201');
  });

  test('a changed section says what changed, and who teaches it now', () => {
    const before = { ...s('STAT201', '02'), days: ['Sun'], startTime: '08:00', endTime: '09:00', instructor: 'أ. سعد' };
    const now = { ...before, instructor: 'د. علي' };
    const [m] = changeMessages([{ event: 'changed', section: now, before }], 'ar');
    assert.equal(m.title, 'تغيّرت شعبة في STAT 201');
    assert.equal(m.body, 'الشعبة 02 · نظري · الإحصاء\nتغيّر المدرّس\nد. علي');
  });

  test('more than three: two, then one that counts the rest', () => {
    const msgs = changeMessages([s('A1', '1'), s('B1', '1'), s('C1', '1'), s('C1', '2')].map(opened), 'ar');
    assert.equal(msgs.length, 3);
    assert.equal(msgs[2].title, '2 تغييرات أخرى في الشعب');
  });

  test('push token shape', () => {
    assert.equal(isPushToken('ExponentPushToken[abcDEF123_-xyz]'), true);
    assert.equal(isPushToken('https://evil'), false);
  });
});
