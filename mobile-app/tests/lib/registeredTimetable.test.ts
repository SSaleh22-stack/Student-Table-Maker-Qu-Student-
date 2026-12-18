import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parsePortalMessage, portalSiteOf } from '../../src/lib/portal/portal.ts';
import { clockOf, daysOf, gridOf, readTimetable, type Cell, type Grid } from '../../src/lib/portal/registeredTimetable.ts';
import { importsTimetable, PICKER_UNIVERSITIES, universityById } from '../../src/lib/portal/universities.ts';

/**
 * Al Baha University's registered timetable (Banner, banner.bu.edu.sa), as a student's screenshot
 * showed it on 17 December 2026: the day's cell spans its rows; a section has a row per lecture.
 */
const HEADINGS = ['اليوم', 'بداية الوقت', 'نهاية الوقت', 'الرقم المرجعي للشعبة', 'المقرر', 'الشعبة', 'النوع', 'اسم المادة', 'الوحدات', 'المبنى', 'الغرفة'];

const ROWS: Array<[string, string[]]> = [
  ['الأحد', ['08:00', '09:40', '13928', 'PHYS-1826', 'CD1', 'عملي/ نظري', 'فيزياء حاسوبية', '3', 'مبنى العلوم الإنسانية', 'EG-09']],
  ['الأحد', ['10:00', '11:40', '13930', 'PHYS-1823', 'CD2', 'عملي/ نظري', 'فيزياء الليزر', '3', 'مبنى علوم2', 'PL4']],
  ['الإثنين', ['08:00', '09:40', '14102', 'PHYS-1526', 'CD1', 'عملي/ نظري', 'الكترونيات (2)', '3', 'مبنى علوم2', 'PL2']],
  ['الإثنين', ['12:00', '13:40', '13930', 'PHYS-1823', 'CD2', 'عملي/ نظري', 'فيزياء الليزر', '3', 'مبنى علوم2', 'PL4']],
  ['الإثنين', ['14:00', '15:40', '13929', 'PHYS-1821', 'CD2', 'نظري', 'فيزياء إشعاعية', '2', 'مبنى علوم1', 'AF-03']],
  ['الإثنين', ['19:00', '20:40', '17655', 'PHYS-1908', 'CD1', 'نظري', 'فيزياء طبية', '2', 'القاعات الافتراضية', 'رافد103']],
  ['الثلاثاء', ['10:00', '11:40', '13927', 'PHYS-1825', 'CD1', 'نظري', 'فيزياء المواد', '2', 'مبنى علوم2', 'PL1']],
  ['الثلاثاء', ['12:00', '13:40', '13928', 'PHYS-1826', 'CD1', 'عملي/ نظري', 'فيزياء حاسوبية', '3', 'مبنى العلوم الإنسانية', 'EG-09']],
  ['الأربعاء', ['08:00', '09:40', '14102', 'PHYS-1526', 'CD1', 'عملي/ نظري', 'الكترونيات (2)', '3', 'مبنى علوم2', 'BS-03']],
  ['الأربعاء', ['14:00', '15:40', '13926', 'PHYS-1824', 'CD1', 'نظري', 'فيزياء أشباه الموصلات', '2', 'مبنى علوم2', 'PL2']],
];

const cells = (texts: string[], header = false): Cell[] => texts.map((text) => ({ text, header }));

/** The page's two tables: the student's college and department, then the timetable. */
const PAGE: Grid[] = [
  [cells(['الكلية', 'العلوم', 'القسم', 'الفيزياء'])],
  [cells(HEADINGS, true), ...ROWS.map(([day, rest]) => cells([day, ...rest]))],
];

describe('Al Baha in the import', () => {
  test('in the picker, sign-in only, reading the registered timetable on its Banner portal', () => {
    const bu = universityById('bu')!;
    assert.equal(bu.name, 'جامعة الباحة');
    assert.equal(bu.signInOnly, true);
    assert.equal(importsTimetable(bu), true);
    assert.ok(PICKER_UNIVERSITIES.some((u) => u.id === 'bu'));
    assert.equal(importsTimetable(universityById('ksu')!), false);

    const site = portalSiteOf(bu);
    assert.equal(site.kind, 'timetable');
    assert.equal(site.host, 'banner.bu.edu.sa');
    assert.equal(site.startUrl, 'https://banner.bu.edu.sa/PROD_ar/twbkwbis.P_WWWLogin');
    assert.equal(site.offeredUrl, 'https://banner.bu.edu.sa/PROD_ar/twbkwbis.P_GenMenu?name=bmenu.P_MainMnu');
    assert.ok(site.scanScript.includes('window.__quTimetable(document)'));
    assert.ok(site.scanScript.includes('location.hostname === "banner.bu.edu.sa"'));
    assert.ok(site.extractScript.includes('window.__quTimetable(document)'));
    assert.ok(!site.extractScript.includes('__quFillTimes'));
    assert.equal(site.allowUrl('https://banner.bu.edu.sa/PROD_ar/twbkwbis.P_ValLogin'), true);
    assert.equal(site.allowUrl('https://bu.edu.sa/ar'), true);
    assert.equal(site.allowUrl('https://banner.bu.edu.sa.example.com/'), false);

    assert.equal(portalSiteOf(universityById('ksu')!).kind, 'offered');
  });
});

describe('readTimetable: the screenshot’s timetable', () => {
  const courses = readTimetable(PAGE);

  test('seven sections, one per CRN, in the page’s order', () => {
    assert.deepEqual(
      courses.map((c) => `${c.code} ${c.section}`),
      ['PHYS-1826 CD1', 'PHYS-1823 CD2', 'PHYS-1526 CD1', 'PHYS-1821 CD2', 'PHYS-1908 CD1', 'PHYS-1825 CD1', 'PHYS-1824 CD1'],
    );
    assert.equal(new Set(courses.map((c) => c.id)).size, 7);
    assert.equal(courses[0].id, 'PHYS-1826-CD1-13928');
    // 17 hours in all
    assert.equal(courses.reduce((sum, c) => sum + Number(c.hours), 0), 17);
  });

  test('a section with lectures on two days at different times keeps both', () => {
    const computational = courses[0];
    assert.equal(computational.name, 'فيزياء حاسوبية');
    assert.deepEqual(computational.days, ['Sun', 'Tue']);
    assert.equal(computational.startTime, '08:00');
    assert.equal(computational.endTime, '09:40');
    assert.equal(computational.location, 'EG-09 مبنى العلوم الإنسانية');
    assert.deepEqual(computational.timeSlots, [
      { days: ['Sun'], startTime: '08:00', endTime: '09:40', location: 'EG-09 مبنى العلوم الإنسانية' },
      { days: ['Tue'], startTime: '12:00', endTime: '13:40', location: 'EG-09 مبنى العلوم الإنسانية' },
    ]);
    // «عملي/ نظري» is both: shown as the page writes it, no single type
    assert.equal(computational.activity, 'عملي/ نظري');
    assert.equal(computational.classType, undefined);
  });

  test('the same time in different rooms stays two slots', () => {
    const electronics = courses.find((c) => c.code === 'PHYS-1526')!;
    assert.deepEqual(
      electronics.timeSlots?.map((s) => `${s.days.join('+')} ${s.startTime}-${s.endTime} ${s.location}`),
      ['Mon 08:00-09:40 PL2 مبنى علوم2', 'Wed 08:00-09:40 BS-03 مبنى علوم2'],
    );
  });

  test('a section with one lecture has no slot list (as the other readers)', () => {
    const medical = courses.find((c) => c.code === 'PHYS-1908')!;
    assert.deepEqual(medical.days, ['Mon']);
    assert.equal(medical.startTime, '19:00');
    assert.equal(medical.endTime, '20:40');
    assert.equal(medical.location, 'رافد103 القاعات الافتراضية');
    assert.equal(medical.timeSlots, undefined);
    assert.equal(medical.classType, 'theoretical');
    assert.equal(medical.hours, '2');
  });

  test('passes the import’s checks whole', () => {
    const msg = parsePortalMessage(JSON.stringify({ type: 'courses', courses }));
    assert.equal(msg?.type, 'courses');
    if (msg?.type !== 'courses') return;
    assert.equal(msg.courses.length, 7);
    assert.deepEqual(msg.courses[1].timeSlots?.map((s) => s.days[0]), ['Sun', 'Mon']);
    assert.equal(msg.courses[1].order, 1);
  });

  test('the page’s other tables, and pages without a timetable, give nothing', () => {
    assert.deepEqual(readTimetable([PAGE[0]]), []);
    assert.deepEqual(readTimetable([[cells(['الاسم', 'الرقم الجامعي']), cells(['طالب', '444'])]]), []);
  });
});

describe('readTimetable: other forms the page could take', () => {
  test('headings broken over lines, a day row above its lectures, one time cell in 12-hour time', () => {
    const grid: Grid = [
      cells(['الوقت', 'رمز المقرر', 'اسم المقرر', 'الشعبة', 'المكان', 'المحاضر']),
      cells(['الأحد', 'الأحد', 'الأحد', 'الأحد', 'الأحد', 'الأحد']),
      cells(['08:00 ص - 09:40 ص', 'MATH 101', 'تفاضل', '3', 'قاعة 12', 'أحمد']),
      cells(['الثلاثاء', 'الثلاثاء', 'الثلاثاء', 'الثلاثاء', 'الثلاثاء', 'الثلاثاء']),
      cells(['01:00 م - 02:40 م', 'MATH 101', 'تفاضل', '3', 'قاعة 12', 'أحمد']),
    ];
    const [math] = readTimetable([grid]);
    assert.equal(math.code, 'MATH 101');
    assert.equal(math.instructor, 'أحمد');
    assert.deepEqual(math.timeSlots, [
      { days: ['Sun'], startTime: '08:00', endTime: '09:40', location: 'قاعة 12' },
      { days: ['Tue'], startTime: '13:00', endTime: '14:40', location: 'قاعة 12' },
    ]);
  });

  test('same time and room on two days is one slot; an empty day cell is the day above', () => {
    const grid: Grid = [
      cells(['اليوم', 'من', 'إلى', 'المقرر', 'الشعبة', 'النوع', 'الغرفة']),
      cells(['الأحد', '8:00', '9:40', 'CS-101', '1', 'نظري', 'A1']),
      cells(['', '10:00', '11:40', 'CS-102', '1', 'عملي', 'L2']),
      cells(['الثلاثاء', '8:00', '9:40', 'CS-101', '1', 'نظري', 'A1']),
    ];
    const [cs101, cs102] = readTimetable([grid]);
    assert.deepEqual(cs101.days, ['Sun', 'Tue']);
    assert.equal(cs101.timeSlots, undefined);
    assert.equal(cs101.startTime, '08:00');
    assert.deepEqual(cs102.days, ['Sun']);
    assert.equal(cs102.classType, 'practical');
  });

  test('the heading row in a table of its own, above the rows', () => {
    const head: Grid = [cells(HEADINGS, true)];
    const body: Grid = ROWS.slice(0, 2).map(([day, rest]) => cells([day, ...rest]));
    assert.deepEqual(readTimetable([head, body]).map((c) => c.code), ['PHYS-1826', 'PHYS-1823']);
  });
});

describe('clockOf and daysOf', () => {
  test('times', () => {
    assert.equal(clockOf('08:00'), '08:00');
    assert.equal(clockOf('8:05'), '08:05');
    assert.equal(clockOf('٠٨:٠٠'), '08:00');
    assert.equal(clockOf('01:40 م'), '13:40');
    assert.equal(clockOf('12:30 PM'), '12:30');
    assert.equal(clockOf('12:10 ص'), '00:10');
    assert.equal(clockOf('0940'), '09:40');
    assert.equal(clockOf('25:00'), '');
    assert.equal(clockOf(''), '');
  });

  test('days', () => {
    assert.deepEqual(daysOf('الإثنين'), ['Mon']);
    assert.deepEqual(daysOf('الأحد والثلاثاء'), ['Sun', 'Tue']);
    assert.deepEqual(daysOf('UTR'), ['Sun', 'Tue', 'Thu']);
    assert.deepEqual(daysOf('ح ث'), ['Sun', 'Tue']);
    assert.deepEqual(daysOf('Sun, Wed'), ['Sun', 'Wed']);
    assert.deepEqual(daysOf('فيزياء'), []);
  });
});

describe('gridOf: the page’s table, spans spread', () => {
  /** Just enough of a DOM table for gridOf: rows, cells with spans, and text nodes. */
  const td = (text: string, opts: { rowSpan?: number; colSpan?: number; tag?: string } = {}) => ({
    tagName: opts.tag ?? 'TD',
    rowSpan: opts.rowSpan ?? 1,
    colSpan: opts.colSpan ?? 1,
    childNodes: text.split('|').flatMap((part, i) => [
      ...(i > 0 ? [{ nodeType: 1, tagName: 'BR', childNodes: [] }] : []),
      { nodeType: 3, nodeValue: part },
    ]),
  });
  const table = (rows: unknown[][]) => ({ rows: rows.map((cellsOfRow) => ({ cells: cellsOfRow })) }) as unknown as HTMLTableElement;

  test('the day’s cell spreads down its rows; a line break is a space', () => {
    const grid = gridOf(
      table([
        [td('اليوم', { tag: 'TH' }), td('بداية|الوقت', { tag: 'TH' }), td('المقرر', { tag: 'TH' })],
        [td('الأحد', { rowSpan: 2 }), td('08:00'), td('PHYS-|1826')],
        [td('10:00'), td('PHYS-1823')],
        [td('الإثنين'), td('12:00'), td('PHYS-1526')],
      ]),
    );
    assert.deepEqual(
      grid.map((r) => r.map((c) => c.text)),
      [
        ['اليوم', 'بداية الوقت', 'المقرر'],
        ['الأحد', '08:00', 'PHYS- 1826'],
        ['الأحد', '10:00', 'PHYS-1823'],
        ['الإثنين', '12:00', 'PHYS-1526'],
      ],
    );
    assert.equal(grid[0][0].header, true);
  });

  test('a cell spanning columns fills each of them', () => {
    const grid = gridOf(table([[td('الأحد', { colSpan: 3 })], [td('a'), td('b'), td('c')]]));
    assert.deepEqual(grid[0].map((c) => c.text), ['الأحد', 'الأحد', 'الأحد']);
  });
});
