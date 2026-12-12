import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { allowImportFrame, EXTRACT_SCRIPT, parsePortalMessage, portalSiteOf, SCAN_SCRIPT } from '../../src/lib/portal/portal.ts';
import { universityById } from '../../src/lib/portal/universities.ts';

const ksu = portalSiteOf(universityById('ksu')!);
const qu = portalSiteOf(universityById('qu')!);

const courseWithExam = (date: string) =>
  JSON.stringify({
    type: 'courses',
    courses: [{ id: 'CS 101-1-0', code: 'CS 101', name: 'مقدمة', section: '1', finalExam: { day: '', startTime: '', endTime: '', date } }],
  });

const examOf = (date: string) => {
  const msg = parsePortalMessage(courseWithExam(date));
  assert.equal(msg?.type, 'courses');
  return msg.type === 'courses' ? msg.courses[0].finalExam : undefined;
};

describe('the sign-in import at each university', () => {
  test('QU keeps MyQU, stu-gate and its own scripts', () => {
    assert.equal(qu.isQu, true);
    assert.equal(qu.startUrl, 'https://myqu.qu.edu.sa/login');
    assert.equal(qu.host, 'stu-gate.qu.edu.sa');
    assert.equal(qu.scanScript, SCAN_SCRIPT);
    assert.equal(qu.extractScript, EXTRACT_SCRIPT);
    assert.equal(qu.allowUrl, allowImportFrame);
  });

  test('another university starts on its courses page and reads its own portal only', () => {
    assert.equal(ksu.isQu, false);
    assert.equal(ksu.startUrl, 'https://edugate.ksu.edu.sa/ksu/ui/student/offeredCourses/index/offeredCoursesIndex.faces');
    assert.equal(ksu.offeredUrl, ksu.startUrl);
    assert.ok(ksu.scanScript.includes('location.hostname === "edugate.ksu.edu.sa"'));
    assert.ok(!ksu.scanScript.includes('location.hostname === "stu-gate.qu.edu.sa"'));
    assert.ok(ksu.extractScript.includes('location.hostname === "edugate.ksu.edu.sa"'));
  });

  test('the frame allows the university’s own sites and Nafath, nothing else', () => {
    assert.equal(ksu.allowUrl('https://edugate.ksu.edu.sa/ksu/ui/home.faces'), true);
    assert.equal(ksu.allowUrl('https://sso.ksu.edu.sa/login'), true);
    assert.equal(ksu.allowUrl('https://www.iam.gov.sa/authservice/'), true);
    assert.equal(ksu.allowUrl('about:blank'), true);
    assert.equal(ksu.allowUrl('https://stu-gate.qu.edu.sa/qu/'), false);
    assert.equal(ksu.allowUrl('https://ksu.edu.sa.example.com/'), false);
    assert.equal(ksu.allowUrl('https://evilksu.edu.sa/'), false);
    // Plain http is not allowed as it is (the frame upgrades it to https first).
    assert.equal(ksu.allowUrl('http://edugate.ksu.edu.sa/ksu/ui/home.faces'), false);
    const psau = portalSiteOf(universityById('psau')!);
    assert.equal(psau.allowUrl('https://login.psau.edu.sa/login'), true);
  });
});

describe('exams from the portal page', () => {
  test('QU’s exam period stays as it is', () => {
    assert.deepEqual(examOf('3'), { day: '', date: '3', startTime: '', endTime: '' });
  });

  test('a Gregorian exam date with its time becomes yyyy-mm-dd, its week day and 24-hour time', () => {
    assert.deepEqual(examOf('29-04-2027  02:00 م'), { day: 'Thu', date: '2027-04-29', startTime: '14:00', endTime: '' });
  });

  test('a Hijri exam date has no week day', () => {
    assert.deepEqual(examOf('15/01/1449 08:00 ص'), { day: '', date: '1449-01-15', startTime: '08:00', endTime: '' });
  });
});

describe('messages while King Saud’s times are read', () => {
  test('progress, and the sections left without times', () => {
    assert.deepEqual(parsePortalMessage(JSON.stringify({ type: 'times', done: 3, total: 40 })), { type: 'times', done: 3, total: 40 });
    assert.deepEqual(parsePortalMessage(JSON.stringify({ type: 'times', done: 'x', total: -2 })), { type: 'times', done: 0, total: 0 });
    const msg = parsePortalMessage(
      JSON.stringify({ type: 'courses', courses: [{ id: 'a', code: 'CHN 101', name: 'صيني', section: '1' }], missingTimes: 2 }),
    );
    assert.equal(msg?.type === 'courses' && msg.missingTimes, 2);
    const none = parsePortalMessage(JSON.stringify({ type: 'courses', courses: [] }));
    assert.equal(none?.type === 'courses' && 'missingTimes' in none, false);
  });
});
