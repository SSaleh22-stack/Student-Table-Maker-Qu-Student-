import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { isNoClassDay, noClassRanges } from '../../src/lib/calendar/classDays.ts';
import { FAYHA_CALENDAR } from '../../src/lib/calendar/copies/fayha.ts';
import type { CalendarSection } from '../../src/lib/calendar/parse.ts';
import { parseIuCalendar, parseKsuCalendar, parsePsauCalendar, parsePsuCalendar, weekdayOf } from '../../src/lib/calendar/universityParsers.ts';

const line = (s: CalendarSection) => s.events.map((e) => `${e.holiday ? 'H ' : ''}${e.start.iso}${e.end ? `>${e.end.iso}` : ''} ${e.title}`);

describe('King Saud University (dar.ksu.edu.sa/ar/academictable)', () => {
  const row = (title: string, start: string, end: string) =>
    `<tr><td>${title}&nbsp;</td><td><p class="text-align-center">الأحد<br>${start}</p></td><td><p class="text-align-center">السبت<br>${end}</p></td></tr>`;
  const html = `
    <p>&nbsp;الفصل الدراسي الأول &nbsp;للعام الدراسي &nbsp;2026 /2027 م</p>
    <table><tr class="firstRow"><td><strong>الحركة الأكاديمية</strong></td><td><strong>البداية</strong></td><td><strong>النهاية</strong></td></tr>
    <tr><td colspan="3"><strong>بداية الفصل الدراسي الأول &nbsp;- &nbsp;الأحد &nbsp;23 /08 /2026م</strong></td></tr>
    ${row('الحذف والإضافة', '18 /08 /2026 م', '22 /08 /2026م')}
    ${row('إجازة الخريف', '22 /11 /2026 م', '28 /11 /2026م')}
    ${row('أسبوع التعزيز الأكاديمي *', '06 /12 /2026م', '12 /12 /2026م')}
    ${row('الاختبارات النهائية للفصل الدراسي الأول', '13 /12 /2026م', '02 /01 /2027م')}
    <tr><td>تقديم طلب اختبار نهائي بديل</td><td>تاريخ عقد الاختبار</td><td>اسبوع من تاريخ عقد الاختبار</td></tr>
    </table>
    <p>الفصل الدراسي الثاني للعام الدراسي 2026 /2027 م</p>
    <table>${row('الحذف والإضافة', '04 /01 /2027م', '09 /01 /2027م')}
    <tr><td colspan="3"><strong>بداية الفصل الدراسي الثاني - الأحد 10 /01 /2027م</strong></td></tr></table>`;

  test('every term in one section, the term added where the title lacks it', () => {
    const [s] = parseKsuCalendar(html);
    assert.equal(s.title, 'التقويم الأكاديمي للعام الدراسي 2026/2027م — المرحلة الجامعية');
    assert.equal(s.kind, 'undergrad');
    assert.deepEqual(line(s), [
      '2026-08-23 بداية الفصل الدراسي الأول',
      '2026-08-18>2026-08-22 الحذف والإضافة (الفصل الأول)',
      'H 2026-11-22>2026-11-28 إجازة الخريف',
      '2026-12-06>2026-12-12 أسبوع التعزيز الأكاديمي (الفصل الأول)',
      '2026-12-13>2027-01-02 الاختبارات النهائية للفصل الدراسي الأول',
      '2027-01-04>2027-01-09 الحذف والإضافة (الفصل الثاني)',
      '2027-01-10 بداية الفصل الدراسي الثاني',
    ]);
    assert.equal(s.events[0].start.weekday, 'الأحد');
  });

  test('a page without the tables reads as nothing', () => {
    assert.deepEqual(parseKsuCalendar('<html><body>صيانة</body></html>'), []);
  });
});

describe('Prince Sattam bin Abdulaziz University (psau.edu.sa/dar/ar/academic-calendar)', () => {
  const row = (title: string, day: string, h: string, g: string, endDay: string, eh: string, eg: string) =>
    `<tr><td>${title}</td><td></td><td>${day}</td><td>${h}</td><td>${g}</td><td></td><td>${endDay}</td><td>${eh}</td><td>${eg}</td></tr>`;
  const html = `<a role="tab">الفصل الدراسي الصيفي</a> <span>الفصل الدراسي الأول</span>
    <table class="tablefield"><tr><th>الإجراء</th><th></th><th>بداية الفترة</th><th>هجري</th><th>ميلادي</th><th></th><th>نهاية الفترة</th><th>هجري</th><th>ميلادي</th></tr>
    ${row('بداية الفصل الدراسي الأول (481)', 'الأحد', '1448/03/10', '2026/08/23', 'الخميس (نهاية الدوام)', '1448/07/29', '2027/01/07')}
    ${row('الحذف والاضافة عبر الخدمات الأكاديمية', 'الخميس', '1448/03/07', '2026/08/20', 'السبت', '1448/03/09', '2026/08/22')}
    ${row('إجازة الخريف', 'نهاية دوام الخميس', '1448/06/09', '2026/11/19', 'السبت', '1448/06/18', '2026/11/28')}
    ${row('تقديم طلب تأجيل الفصل الدراسي', 'الأحد', '1448/03/03', '2026/08/16', 'السبت', '1448/03/09', '2026/08/22')}
    </table>`;

  test('Hijri and Gregorian dates; a term start is not a window; a break after Thursday says so', () => {
    const [s] = parsePsauCalendar(html);
    assert.equal(s.title, 'التقويم الأكاديمي للعام الجامعي 1448هـ — المرحلة الجامعية');
    assert.deepEqual(line(s), [
      '2026-08-23 بداية الفصل الدراسي الأول (481)',
      '2026-08-20>2026-08-22 الحذف والاضافة عبر الخدمات الأكاديمية (الفصل الأول)',
      'H 2026-11-19>2026-11-28 إجازة الخريف بنهاية دوام يوم الخميس',
      '2026-08-16>2026-08-22 تقديم طلب تأجيل الفصل الدراسي (الفصل الأول)',
    ]);
    assert.equal(s.events[0].start.hijri, '1448/03/10');
  });
});

describe('Prince Sultan University (psu.edu.sa/ar/academiccalendar)', () => {
  const row = (day: string, h: string, g: string, title: string) =>
    `<tr><td>${day}</td><td><span class="calendar-date-entry hijri"><span class="calendar-date-type">هجري:</span>${h}</span><span class="calendar-date-entry gregorian"><span class="calendar-date-type">ميلادي:</span>${g}</span></td><td>${title}</td></tr>`;
  const pane = (code: string, rows: string) => `<div id="term${code}" role="tabpanel"><div class="table-responsive"><table><tr><th>اليوم</th><th>التاريخ</th><th>الحدث</th></tr>${rows}</table></div></div>`;
  const html = `<div class="acad-tab-pane active" id="acad-current">${pane('262', row('الأحد', '4 رجب 1448', '13 ديسمبر 2026', 'بداية الدراسة للفصل الدراسي الثاني') + row('الجمعة', '28 شعبان 1448', '5 فبراير 2027', 'بداية إجازة عيد الفطر المبارك') + row('الأحد', '6 شوال 1448', '14 مارس 2027', 'استئناف الدراسة بعد إجازة عيد الفطر'))}</div>
    <div id="acad-upcoming">${pane('271', row('الأحد', '20 ربيع الأول 1449', '22 أغسطس 2027', 'بداية الدراسة للفصل الدراسي الأول'))}</div>
    <div id="acad-previous">${pane('261', row('الأربعاء - الخميس', '12 - 13 ربيع الآخر 1448', '23 - 24 سبتمبر 2026', '📌 إجازة اليوم الوطني') + row('الخميس', '٩ جمادى الآخرة ١٤٤٨', '١٩ نوفمبر ٢٠٢٦', 'آخر يوم للمحاضرات'))}
    ${pane('253', row('الأحد', '1 محرم 1447', '1 يونيو 2025', 'بداية الدراسة للفصل الدراسي الصيفي'))}</div>`;

  test("the current term's year only, ranges, Hijri month names and Arabic digits", () => {
    const [s] = parsePsuCalendar(html);
    assert.equal(s.title, 'التقويم الأكاديمي للعام الجامعي 1448هـ — المرحلة الجامعية');
    assert.deepEqual(line(s), [
      '2026-12-13 بداية الدراسة للفصل الدراسي الثاني',
      'H 2027-02-05 بداية إجازة عيد الفطر المبارك',
      '2027-03-14 استئناف الدراسة بعد إجازة عيد الفطر (الفصل الثاني)',
      'H 2026-09-23>2026-09-24 إجازة اليوم الوطني',
      '2026-11-19 آخر يوم للمحاضرات (الفصل الأول)',
    ]);
    assert.equal(s.events[0].start.hijri, '1448/07/04');
    assert.equal(s.events[4].start.hijri, '1448/06/09');
  });

  test('without the current tab, nothing', () => {
    assert.deepEqual(parsePsuCalendar(html.replace('acad-current', 'x')), []);
  });
});

describe('Islamic University of Madinah (its portal’s «التقويم الجامعي»)', () => {
  const col = (name: string, values: string[]) => values.map((v, i) => `<tr><td><span id="j_id_id90:j_id_id1${name.length}:${i}:${name}">${v}</span></td></tr>`).join('');
  const html = `<select id="j_id_id90:select2" name="j_id_id90:select2"><option value="482" selected="selected">الفصل الثاني للعام الجامعي 1448هـ</option><option value="481">الفصل الأول للعام الجامعي 1448</option></select>
    <table>${col('itemDesc', ['&nbsp;قبول الطلبة', '&nbsp;الفصل الدراسي', '&nbsp;الحذف والاضافة'])}</table>
    <table>${col('startGDate', ['01/11/2026', '20/12/2026', '15/12/2026'])}</table>
    <table>${col('startHDate', ['21/05/1448', '11/07/1448', '6/07/1448'])}</table>
    <table>${col('endGDate', ['19/12/2026', '07/05/2027', '21/12/2026'])}</table>
    <table>${col('endHDate', ['10/07/1448', '1/12/1448', '12/07/1448'])}</table>`;

  test('the columns matched by row; the term span becomes its start and end', () => {
    const [s] = parseIuCalendar(html);
    assert.equal(s.title, 'التقويم الأكاديمي للفصل الثاني للعام الجامعي 1448هـ — المرحلة الجامعية');
    assert.deepEqual(line(s), [
      '2026-11-01>2026-12-19 قبول الطلبة',
      '2026-12-20 بداية الفصل الدراسي',
      '2027-05-07 نهاية الفصل الدراسي',
      '2026-12-15>2026-12-21 الحذف والاضافة',
    ]);
    assert.equal(s.events[0].start.hijri, '1448/05/21');
    assert.equal(s.events[0].start.weekday, 'الأحد');
  });
});

describe('Al Fayha College (the copy typed in from its files)', () => {
  const [s] = FAYHA_CALENDAR;

  test('weekdays worked out from the dates match the files', () => {
    assert.equal(weekdayOf('2026-08-23'), 'الأحد');
    assert.equal(s.events.find((e) => e.start.iso === '2026-12-05')?.start.weekday, 'السبت');
    for (const e of s.events) assert.notEqual(e.start.weekday, 'الجمعة', e.title);
  });

  test('its holidays and the days after the last class have no lectures', () => {
    const ranges = noClassRanges(FAYHA_CALENDAR);
    assert.equal(isNoClassDay('2026-09-23', ranges), true);
    assert.equal(isNoClassDay('2026-12-03', ranges), false);
    assert.equal(isNoClassDay('2026-12-04', ranges), true);
    assert.equal(isNoClassDay('2026-12-26', ranges), true);
    assert.equal(isNoClassDay('2026-12-27', ranges), false);
    assert.equal(isNoClassDay('2027-03-01', ranges), true);
    assert.equal(isNoClassDay('2027-03-14', ranges), false);
  });
});

describe('no-class rules for the other universities’ wording', () => {
  const ev = (title: string, start: string, end?: string, holiday = false) => ({
    title,
    start: { weekday: '', hijri: '', iso: start },
    end: end ? { weekday: '', hijri: '', iso: end } : undefined,
    holiday,
  });
  const section = (events: ReturnType<typeof ev>[]): CalendarSection[] => [{ title: '', kind: 'undergrad', events }];

  test('«بداية إجازة …» lasts until classes resume', () => {
    const ranges = noClassRanges(section([ev('بداية إجازة عيد الفطر المبارك', '2027-02-05', undefined, true), ev('استئناف الدراسة بعد إجازة عيد الفطر', '2027-03-14')]));
    assert.equal(isNoClassDay('2027-02-04', ranges), false);
    assert.equal(isNoClassDay('2027-02-05', ranges), true);
    assert.equal(isNoClassDay('2027-03-13', ranges), true);
    assert.equal(isNoClassDay('2027-03-14', ranges), false);
  });

  test('finals end the term until «بداية الفصل الدراسي …»; the preparatory year’s finals don’t', () => {
    const ranges = noClassRanges(
      section([
        ev('بداية الاختبارات النهائية لبرنامج السنة التحضيرية', '2026-11-14'),
        ev('الاختبارات النهائية للفصل الدراسي الأول', '2026-12-13', '2027-01-02'),
        ev('بداية الفصل الدراسي الثاني', '2027-01-10'),
      ]),
    );
    assert.equal(isNoClassDay('2026-11-15', ranges), false);
    assert.equal(isNoClassDay('2026-12-13', ranges), true);
    assert.equal(isNoClassDay('2027-01-09', ranges), true);
    assert.equal(isNoClassDay('2027-01-10', ranges), false);
  });
});
