import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { afterSend, applyRead, applyReceipts, dueTickets, readPage, RECEIPT_AFTER_MS, samePage, slim, toSend } from '../src/check.js';
import { changeKey, findChanges, toldSince } from '../../mobile-app/src/lib/sectionWatch.ts';
import { changeMessages, getReceipts, isPushToken, sendPush } from '../src/push.js';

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

describe('a change told once, by the phone or the server', () => {
  const watched = [{ code: 'IT362', section: 'IT 362|13098|نظري', events: ['changed'] }];
  const it = (instructor, status = 'open') => sec('IT362', '13098', status, { instructor });

  test("a watched section's new instructor is pushed, with its change key", () => {
    const w = record(watched);
    applyRead(w, { ...ok('482', [it('لم يحدد من الكلية')]), at: 1000 }, 1000);
    const [m] = applyRead(w, { ...ok('482', [it('صالح العضاض')]), at: 2000 }, 2000);
    assert.equal(m.title, 'تغيّرت شعبة في IT 362');
    assert.match(m.body, /تغيّر المدرّس\nصالح العضاض/);
    const [c] = findChanges([it('لم يحدد من الكلية')], [it('صالح العضاض')], watched);
    assert.deepEqual(m.keys, [changeKey(c)]);
    assert.equal(w.readAt, 2000);
  });

  test('what the app told since the last read is not pushed; what it told before is', () => {
    const [c] = findChanges([it('أ')], [it('ب')], watched);
    const w = record(watched);
    applyRead(w, { ...ok('482', [it('أ')]), at: 1000 }, 1500);
    // The app read the page at 1200, saw the change and told the student.
    w.told = [{ key: changeKey(c), at: 1200 }];
    assert.deepEqual(applyRead(w, { ...ok('482', [it('ب')]), at: 2000 }, 2000), []);
    // Back to أ, then ب again: the app's word from 1200 was about the earlier time.
    applyRead(w, { ...ok('482', [it('أ')]), at: 3000 }, 3000);
    assert.equal(applyRead(w, { ...ok('482', [it('ب')]), at: 4000 }, 4000).length, 1);
  });

  test('a shared read older than the check: the app told it after that read, so not again', () => {
    const [c] = findChanges([it('أ')], [it('ب')], watched);
    const w = record(watched);
    // Checked at 1500 with the page as read at 1000 (shared by another phone's check).
    applyRead(w, { ...ok('482', [it('أ')]), at: 1000 }, 1500);
    w.told = [{ key: changeKey(c), at: 1200 }];
    assert.deepEqual(applyRead(w, { ...ok('482', [it('ب')]), at: 2000 }, 2000), []);
  });

  test("a send Expo didn't take is sent again with the next one; one it took goes to `sent`", () => {
    const w = record(watched);
    const m1 = { title: 'a', body: '', data: {}, keys: ['k1'] };
    assert.deepEqual(toSend(w, [m1], 1000).map((m) => m.keys[0]), ['k1']);
    afterSend(w, [w.outbox[0]], { result: 'failed', tickets: [] }, 1000);
    assert.equal(w.outbox.length, 1);
    const m2 = { title: 'b', body: '', data: {}, keys: ['k2'] };
    const both = toSend(w, [m2], 2000);
    assert.deepEqual(both.map((m) => m.keys[0]), ['k1', 'k2']);
    afterSend(w, both, { result: 'sent', tickets: [{ id: 't1' }, { id: 't2' }] }, 2000);
    assert.equal(w.outbox, undefined);
    assert.deepEqual(w.sent.map((s) => s.key), ['k1', 'k2']);
    assert.deepEqual(w.tickets.map((t) => t.id), ['t1', 't2']);
    // Nothing waits any more.
    assert.deepEqual(toSend(w, [], 3000), []);
  });

  test('a waiting message the app has told since, or a day old, is dropped', () => {
    const w = record(watched);
    w.outbox = [{ title: 'a', body: '', data: {}, keys: ['k1'], at: 1000 }, { title: 'b', body: '', data: {}, keys: ['k2'], at: 1000 }];
    w.told = [{ key: 'k1', at: 1500 }];
    assert.deepEqual(toSend(w, [], 2000).map((m) => m.keys[0]), ['k2']);
    assert.deepEqual(toSend(w, [], 1000 + 24 * 3600_000), []);
  });

  test("a receipt Firebase refused takes the change out of `sent` (the app tells it); the app's removal wipes", () => {
    const w = record(watched);
    w.sent = [{ key: 'k1', at: 1000 }, { key: 'k2', at: 1000 }];
    w.tickets = [{ id: 't1', keys: ['k1'], at: 1000 }, { id: 't2', keys: ['k2'], at: 1000 }, { id: 't3', keys: ['k3'], at: 5000 }];
    assert.deepEqual(dueTickets(w, 1000 + RECEIPT_AFTER_MS).map((t) => t.id), ['t1', 't2']);
    const r = applyReceipts(w, { t1: 'ok', t2: 'MessageRateExceeded' }, 1000 + RECEIPT_AFTER_MS);
    assert.deepEqual(r, { errors: ['MessageRateExceeded'], gone: false });
    assert.deepEqual(w.sent.map((s) => s.key), ['k1']);
    assert.deepEqual(w.tickets.map((t) => t.id), ['t3']);
    assert.equal(applyReceipts(w, { t3: 'DeviceNotRegistered' }, 6000).gone, true);
  });

  test('toldSince: only what was told at or after the read compared with', () => {
    const told = [{ key: 'k', at: 1000 }];
    assert.equal(toldSince(told, 'k', 900), true);
    assert.equal(toldSince(told, 'k', 1000), true);
    assert.equal(toldSince(told, 'k', 1001), false);
    assert.equal(toldSince(told, 'x', 0), false);
  });
});

describe('talking to Expo', () => {
  const msgs = [
    { title: 'a', body: 'b', data: { kind: 'section-watch' }, keys: ['k1'] },
    { title: 'c', body: 'd', data: { kind: 'section-watch' }, keys: ['k2'] },
  ];
  const answer = (body, status = 200) => async (url, init) => {
    answer.last = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify(body), { status });
  };

  test("a ticket per message; the keys stay on the server", async () => {
    const r = await sendPush('ExponentPushToken[abcDEF123_-xyz]', msgs, undefined, answer({ data: [{ status: 'ok', id: 'a1' }, { status: 'error', message: 'x', details: { error: 'MessageRateExceeded' } }] }));
    assert.deepEqual(r, { result: 'failed', tickets: [{ id: 'a1' }, { error: 'MessageRateExceeded' }] });
    assert.equal('keys' in answer.last.body[0], false);
    assert.equal(answer.last.body[0].channelId, 'sections');
  });

  test('every message taken: sent; the app removed: gone; Expo down: failed, nothing taken', async () => {
    assert.equal((await sendPush('t', msgs, undefined, answer({ data: [{ status: 'ok', id: 'a' }, { status: 'ok', id: 'b' }] }))).result, 'sent');
    assert.equal((await sendPush('t', msgs, undefined, answer({ data: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }] }))).result, 'gone');
    assert.deepEqual(await sendPush('t', msgs, undefined, answer({}, 502)), { result: 'failed', tickets: [], error: 'http-502' });
  });

  test('receipts: ok or the error, by ticket; unknown ids are not decided yet', async () => {
    const r = await getReceipts(['a', 'b', 'c'], undefined, answer({ data: { a: { status: 'ok' }, b: { status: 'error', details: { error: 'InvalidCredentials' } } } }));
    assert.deepEqual(r, { a: 'ok', b: 'InvalidCredentials' });
    assert.deepEqual(answer.last.body, { ids: ['a', 'b', 'c'] });
    assert.equal(await getReceipts(['a'], undefined, answer({}, 500)), null);
  });
});

describe('the phone and the server name a change alike', () => {
  test("the app's sections (every field) and the server's slim ones give the same change key", () => {
    const full = (instructor) => ({
      id: 'IT362-13098-7', code: 'IT362', name: 'أمن', section: '13098', activity: 'نظري', classType: 'theoretical', status: 'open',
      campus: 'الرئيس', hours: '3', location: 'B1-F171', order: 7, days: ['Tue'], startTime: '09:45', endTime: '11:25', instructor,
    });
    const watches = [{ code: 'IT362', section: 'IT 362|13098|نظري', events: ['changed'] }];
    const [onPhone] = findChanges([full('لم يحدد من الكلية')], [full('صالح العضاض')], watches);
    const [onServer] = findChanges(slim([full('لم يحدد من الكلية')]), slim([full('صالح العضاض')]), watches);
    assert.equal(changeKey(onPhone), changeKey(onServer));
  });
});
