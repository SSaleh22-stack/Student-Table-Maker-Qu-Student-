import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  cookiesFrom,
  dayOf,
  decodeHtml,
  GuestError,
  latestTerm,
  loadGuestCourses,
  parseSlots,
  readForm,
  readMajors,
  readSections,
  readSelect,
} from '../../src/lib/portal/guest.ts';

/** The guest page's main form, as stu-gate writes it (trimmed). */
const form = (inner: string, vs = '-1:2') => `<html><body>
<form id="menu-form" name="menu-form" method="post" action="/qu/other.faces"><input type="hidden" name="javax.faces.ViewState" id="j_id_id1:javax.faces.ViewState:1" value="${vs}" /></form>
<form id="main" name="main" method="post" action="/qu/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces;jsessionid=abc!1!2" enctype="application/x-www-form-urlencoded">
<input type="hidden" name="main" value="main" />
${inner}
<input type="hidden" name="javax.faces.ViewState" id="j_id_id1:javax.faces.ViewState:2" value="${vs}" autocomplete="off" />
</form></body></html>`;

const lists = form(`<label>المقر<select id="select2" name="select2" class="dropdown" size="1">	<option value="1" selected="selected">مقر الجامعة الرئيس طلاب</option>
	<option value="2">مقر الجامعة الرئيس طالبات</option>
</select></label>
<label>الدرجة العلمية<select id="select1" name="select1" class="dropdown" size="1">	<option value="5">برنامج الانتقالي- كلية المجتمع</option>
	<option value="1">بكالوريوس</option>
</select></label>`);

const majorsPage = form(`<div id="gmpSrc" style="display:none;">
    <span class="r" data-id="35">الحاسب</span>
    <span class="r" data-id="24">الأعمال والاقتصاد</span>
    <span class="m" data-p="35" data-i="31">علوم الحاسب</span>
    <span class="m" data-p="35" data-i="32">حاسب - غير محدد</span>
    <span class="m" data-p="24" data-i="7">المحاسبة &amp; المالية</span>
</div>`);

const row = (s: { code: string; name: string; sec: string; act: string; st: 'open' | 'closed'; times: string; ins: string; hrs?: string }) => `
<div class="ocSRow">
    <span class="c-type"><span class="tcType"><span class="tcDot"></span><span class="ocAct">${s.act}</span></span></span>
    <span class="c-sec"><span class="tcLbl">الشعبة</span>&nbsp;<span class="ocSec">${s.sec}</span></span>
    <span class="c-st"><span class="ps ${s.st}"><i class="hgi hgi-stroke hgi-square-unlock-02"></i><i class="hgi hgi-stroke hgi-square-lock-02"></i>${s.st === 'open' ? 'مفتوحة' : 'مغلقة'}</span></span>
    <span class="c-times"><input type="hidden" class="ocTimesV" value="${s.times}"/></span>
    <span class="c-ins"><i class="hgi hgi-stroke hgi-teacher"></i><span class="ocIns">${s.ins}</span></span>
    <span class="ocSrc">
        <span class="ocCode">${s.code}</span>
        <span class="ocName">${s.name}</span>
        ${s.hrs ? `<span class="ocHrs">${s.hrs}</span>` : ''}
        <span class="ocGen">ذكر</span>
    </span>
</div>`;

/** A major's page: with no term marked (as it opens) it lists no sections, only the "---" row. */
const termPage = (selected: string) =>
  form(`<select id="semesterSelect" name="semesterSelect" class="dropdown" size="1" onchange="submit();">	<option value="481"${selected === '481' ? ' selected="selected"' : ''}>الفصل الأول 1448</option>
	<option value="482"${selected === '482' ? ' selected="selected"' : ''}>الفصل الثاني  1448</option>
</select>
<div class="ocList" id="ocList" style="display:none;">
${
  selected === '482'
    ? row({ code: 'CHEM101', name: 'كيمياء عامة (1)', sec: '1458', act: 'نظري', st: 'open', times: ' 5 @t 10:00 ص - 11:40 ص @r 208 ج ( C ) @n  3 @t 12:00 م - 12:50 م @r 203 أ(A)', ins: 'أحمد', hrs: '4' }) +
      row({ code: 'CHEM101', name: 'كيمياء عامة (1)', sec: '1472', act: 'عملي', st: 'closed', times: ' 2 @t 08:00 ص - 09:40 ص @r 101 م', ins: 'سعيد' }) +
      row({ code: 'CS492', name: 'مشروع التخرج', sec: '77', act: 'نظري', st: 'open', times: '---', ins: '---', hrs: '3' })
    : selected === '481'
      ? // The same section number as in 482, closed in this term
        row({ code: 'CHEM101', name: 'كيمياء عامة (1)', sec: '1458', act: 'نظري', st: 'closed', times: ' 1 3 @t 08:00 ص - 09:40 ص @r 208 ج ( C )', ins: 'أحمد', hrs: '4' })
      : row({ code: '---', name: '---', sec: '---', act: '---', st: 'open', times: '---', ins: '---' })
}
</div>`);

describe('reading the guest page', () => {
  test('the main form: absolute action and its view state', () => {
    const f = readForm(lists);
    assert.equal(f?.id, 'main');
    assert.equal(f?.action, 'https://stu-gate.qu.edu.sa/qu/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces;jsessionid=abc!1!2');
    assert.equal(f?.viewState, '-1:2');
    assert.match(f?.body ?? '', /<select id="select2"/);
    assert.equal(readForm('<html>no form</html>'), null);
  });

  test('the page’s own form whatever its id (the header and menu forms aside)', () => {
    const html = `<form id="headerForm" action="/x/h.faces"><input type="hidden" name="javax.faces.ViewState" value="1:1" /></form>
<form id="j_id_id68" action="/x/plans.faces;jsessionid=s1"><input type="hidden" name="javax.faces.ViewState" value="7:8" /></form>
<form id="menuForm" action="/x/m.faces"><input type="hidden" name="javax.faces.ViewState" value="2:2" /></form>`;
    const f = readForm(html, { id: null, origin: 'https://edugate.example.edu.sa' });
    assert.equal(f?.id, 'j_id_id68');
    assert.equal(f?.action, 'https://edugate.example.edu.sa/x/plans.faces;jsessionid=s1');
    assert.equal(f?.viewState, '7:8');
  });

  test('select options and the selected one', () => {
    assert.deepEqual(readSelect(lists, 'select2'), {
      options: [
        { value: '1', label: 'مقر الجامعة الرئيس طلاب' },
        { value: '2', label: 'مقر الجامعة الرئيس طالبات' },
      ],
      selected: '1',
      marked: true,
    });
    // None marked: the first (and it says so)
    assert.equal(readSelect(lists, 'select1')?.selected, '5');
    assert.equal(readSelect(lists, 'select1')?.marked, false);
    assert.equal(readSelect(lists, 'missing'), null);
  });

  test('colleges and majors, entities decoded', () => {
    const { colleges, majors } = readMajors(majorsPage);
    assert.deepEqual(colleges, [
      { id: '35', name: 'الحاسب' },
      { id: '24', name: 'الأعمال والاقتصاد' },
    ]);
    assert.deepEqual(majors[0], { index: '31', name: 'علوم الحاسب', collegeId: '35' });
    assert.equal(majors[2].name, 'المحاسبة & المالية');
    assert.deepEqual(readMajors(lists), { colleges: [], majors: [] });
  });

  test('time slots: days, 24-hour times, rooms, several slots', () => {
    assert.deepEqual(parseSlots(' 1 2 3 @t 08:00 ص - 09:40 ص @r B1-F171 @n  3 @t 12:00 م - 12:50 م @r معمل4'), [
      { days: ['Sun', 'Mon', 'Tue'], startTime: '08:00', endTime: '09:40', location: 'B1-F171' },
      { days: ['Tue'], startTime: '12:00', endTime: '12:50', location: 'معمل4' },
    ]);
    assert.deepEqual(parseSlots(' 4 @t 01:15 م - 02:30 م @r COC-307COE'), [
      { days: ['Wed'], startTime: '13:15', endTime: '14:30', location: 'COC-307COE' },
    ]);
    assert.deepEqual(parseSlots('---'), []);
  });

  test('days as numbers, letters or names, in Arabic or English', () => {
    for (const d of ['3', '٣', 'ث', 'ثل', 'الثلاثاء', 'ثلاثاء', 'Tue', 'tues', 'Tuesday', 'TUESDAY']) assert.equal(dayOf(d), 'Tue', d);
    for (const d of ['1', 'ح', 'الأحد', 'الاحد', 'Sunday']) assert.equal(dayOf(d), 'Sun', d);
    for (const d of ['2', 'ن', 'ثن', 'الاثنين', 'الإثنين', 'Mon']) assert.equal(dayOf(d), 'Mon', d);
    for (const d of ['4', 'ر', 'الأربعاء', 'الاربعاء', 'Wed']) assert.equal(dayOf(d), 'Wed', d);
    for (const d of ['5', 'خ', 'الخميس', 'Thurs']) assert.equal(dayOf(d), 'Thu', d);
    for (const d of ['6', 'الجمعة', 'Fri']) assert.equal(dayOf(d), 'Fri', d);
    for (const d of ['7', 'السبت', 'Saturday']) assert.equal(dayOf(d), 'Sat', d);
    for (const d of ['0', '8', '35', 'ب', 'A', '', 'Room']) assert.equal(dayOf(d), undefined, d);
  });

  test('time slots with day names or commas between the days', () => {
    assert.deepEqual(parseSlots('الأحد الثلاثاء @t 10:00 ص - 11:40 ص @r ب (13-1) @n Wed, Thu @t 01:00 PM - 01:50 PM @r A1'), [
      { days: ['Sun', 'Tue'], startTime: '10:00', endTime: '11:40', location: 'ب (13-1)' },
      { days: ['Wed', 'Thu'], startTime: '13:00', endTime: '13:50', location: 'A1' },
    ]);
  });


  test('sections become courses; a lab row takes its course hours', () => {
    const courses = readSections(termPage('482'), 'مقر الجامعة الرئيس طلاب');
    assert.equal(courses.length, 3);
    const [theory, lab, noTime] = courses;
    assert.deepEqual(theory, {
      id: 'CHEM101-1458-0',
      code: 'CHEM101',
      name: 'كيمياء عامة (1)',
      section: '1458',
      campus: 'مقر الجامعة الرئيس طلاب',
      hours: '4',
      days: ['Thu', 'Tue'],
      startTime: '10:00',
      endTime: '11:40',
      location: '208 ج ( C )',
      timeSlots: [
        { days: ['Thu'], startTime: '10:00', endTime: '11:40', location: '208 ج ( C )' },
        { days: ['Tue'], startTime: '12:00', endTime: '12:50', location: '203 أ(A)' },
      ],
      instructor: 'أحمد',
      status: 'open',
      classType: 'theoretical',
      activity: 'نظري',
      order: 0,
    });
    assert.equal(lab.status, 'closed');
    assert.equal(lab.classType, 'practical');
    assert.equal(lab.hours, '4');
    assert.equal(lab.timeSlots, undefined);
    assert.deepEqual(lab.days, ['Mon']);
    // No time: kept (summary only), with no days
    assert.deepEqual(noTime.days, []);
    assert.equal(noTime.instructor, undefined);
    assert.equal(noTime.startTime, '');
    assert.equal(noTime.finalExam, undefined);
    // No term marked (or an empty one): only the "---" template row
    assert.deepEqual(readSections(termPage('')), []);
  });

  test('the latest term is the highest value', () => {
    assert.equal(latestTerm([{ value: '481', label: 'a' }, { value: '482', label: 'b' }]), '482');
    assert.equal(latestTerm([{ value: '482', label: 'b' }, { value: '481', label: 'a' }]), '482');
    assert.equal(latestTerm([]), '');
  });

  test('cookies joined by React Native', () => {
    const jar = new Map<string, string>();
    cookiesFrom('JSESSIONID=a!1; path=/; HttpOnly, BIGipServerATS_Web.app~ATS_Web_pool=99.1.0000; path=/; Httponly; Secure', jar);
    assert.deepEqual([...jar], [['JSESSIONID', 'a!1'], ['BIGipServerATS_Web.app~ATS_Web_pool', '99.1.0000']]);
    cookiesFrom(null, jar);
    assert.equal(jar.size, 2);
  });

  test('entities', () => {
    assert.equal(decodeHtml('a&amp;b&nbsp;&#1575;&#x627;&quot;'), 'a&b اا"');
  });
});

/** A fake stu-gate: answers each step and records what was posted. */
function fakePortal(opts: { failAt?: number; opensOn?: string } = {}) {
  const posts: Record<string, string>[] = [];
  const cookies: (string | null)[] = [];
  let n = 0;
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    n++;
    if (opts.failAt === n) throw new TypeError('Network request failed');
    cookies.push((init?.headers as Record<string, string>)?.Cookie ?? null);
    assert.equal(init?.credentials, 'omit');
    const body = init?.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : null;
    if (body) posts.push(body);
    const html = !body ? lists : body.showLink ? majorsPage : body.commandLink ? termPage(opts.opensOn ?? '') : termPage(body.semesterSelect);
    return new Response(html, { status: 200, headers: { 'set-cookie': `JSESSIONID=s${n}; path=/` } });
  }) as typeof fetch;
  return { fetchImpl, posts, cookies };
}

describe('loading a major as a guest', () => {
  const pick = { campus: '1', degree: '1', collegeId: '35', major: 'علوم الحاسب', term: '' };

  test('walks the steps, keeps its own cookies, picks the latest term', async () => {
    const portal = fakePortal();
    const steps: number[] = [];
    const r = await loadGuestCourses(pick, { campusLabel: 'الرئيس', fetchImpl: portal.fetchImpl, onStep: (s) => steps.push(s) });
    assert.deepEqual(steps, [1, 2, 3]);
    assert.equal(r.courses[0].campus, 'الرئيس');
    assert.equal(r.term, '482');
    assert.equal(r.courses.length, 3);
    assert.equal(r.terms.length, 2);
    assert.deepEqual(portal.posts.map((p) => p.showLink ?? p.commandLink ?? p.semesterSelect), ['showLink', 'commandLink', '482']);
    assert.equal(portal.posts[1].index, '31');
    assert.equal(portal.posts[0]['javax.faces.ViewState'], '-1:2');
    assert.deepEqual(portal.cookies, [null, 'JSESSIONID=s1', 'JSESSIONID=s2', 'JSESSIONID=s3']);
  });

  test('the first term is posted too: the page opens with none marked and no sections', async () => {
    const portal = fakePortal();
    const r = await loadGuestCourses({ ...pick, term: '481' }, { fetchImpl: portal.fetchImpl });
    assert.equal(r.term, '481');
    assert.deepEqual(portal.posts.map((p) => p.showLink ?? p.commandLink ?? p.semesterSelect), ['showLink', 'commandLink', '481']);
    assert.deepEqual(r.courses.map((c) => [c.code, c.section, c.status]), [['CHEM101', '1458', 'closed']]);
  });

  test('a term the page already marks is not posted again', async () => {
    const portal = fakePortal({ opensOn: '482' });
    const r = await loadGuestCourses({ ...pick, term: '482' }, { fetchImpl: portal.fetchImpl });
    assert.equal(r.term, '482');
    assert.equal(r.courses.length, 3);
    assert.equal(portal.posts.length, 2);
  });

  test('a major no longer listed, and a network failure', async () => {
    await assert.rejects(loadGuestCourses({ ...pick, major: 'غير موجود' }, { fetchImpl: fakePortal().fetchImpl }), (e: unknown) => e instanceof GuestError && e.kind === 'noMajor');
    await assert.rejects(loadGuestCourses(pick, { fetchImpl: fakePortal({ failAt: 2 }).fetchImpl }), (e: unknown) => e instanceof GuestError && e.kind === 'network');
  });
});
