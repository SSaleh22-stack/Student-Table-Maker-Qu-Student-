import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

// Task dates and times are the phone's local ones: read these tests on a phone in Saudi Arabia.
process.env.TZ = 'Asia/Riyadh';

import { parseIcs } from '../../src/lib/blackboard/ics.ts';
import { isGradeOnly, itemsFromIcs, kindOf, matchCourse, type CourseRef } from '../../src/lib/blackboard/items.ts';
import {
  announcementTitle,
  findDate,
  isBlackboardMail,
  itemsFromMail,
  parseBlackboardEmail,
  type MailMessage,
} from '../../src/lib/blackboard/mailItems.ts';
import { mergeFound } from '../../src/lib/blackboard/merge.ts';

const COURSES: CourseRef[] = [
  { code: 'CS211', name: 'مفاهيم الخوارزميات' },
  { code: 'CS213', name: 'مبادئ لغات البرمجة' },
  { code: 'COE223', name: 'عمارة الحاسب' },
  { code: 'CS2111', name: 'Another course' },
];

/** Saudi wall time → instant. */
const riyadh = (y: number, mo: number, d: number, h: number, mi: number) => Date.UTC(y, mo - 1, d, h, mi) - 3 * 3600_000;
/** 2 December 2026, 6:23 PM in Riyadh: when the samples were taken. */
const NOW = riyadh(2026, 12, 2, 18, 23);

describe('matchCourse', () => {
  test("Blackboard's course id and name lines", () => {
    assert.equal(matchCourse('1_1_481_CS211_5960', COURSES)?.code, 'CS211');
    assert.equal(matchCourse('مفاهيم الخوارزميات_CS 211_5960', COURSES)?.code, 'CS211');
    assert.equal(matchCourse('1_1_481_COE223_5948', COURSES)?.code, 'COE223');
  });

  test('codes with or without spaces and dashes, and inside titles', () => {
    assert.equal(matchCourse('cs-211 quiz', COURSES)?.code, 'CS211');
    assert.equal(matchCourse('IT131-Project', [{ code: 'IT131', name: '' }])?.code, 'IT131');
  });

  test('a code glued to more letters or digits is another course', () => {
    assert.equal(matchCourse('CS2111 lab', COURSES)?.code, 'CS2111');
    assert.equal(matchCourse('CS21155', [{ code: 'CS211', name: '' }]), undefined);
    assert.equal(matchCourse('XCOE223', [{ code: 'COE223', name: '' }]), undefined);
  });

  test('by the Arabic course name when the code differs', () => {
    assert.equal(matchCourse('عمارة الحاسب_COE 223_5948', [{ code: 'عال 223', name: 'عمارة الحاسب' }])?.code, 'عال 223');
  });

  test('nothing when no course fits', () => {
    assert.equal(matchCourse('PHYS110 lab', COURSES), undefined);
    assert.equal(matchCourse('', COURSES), undefined);
  });
});

describe('kindOf and isGradeOnly', () => {
  test('tests, assignments, the rest', () => {
    assert.equal(kindOf('Quiz 2'), 'test');
    assert.equal(kindOf('QUIZ2'), 'test');
    assert.equal(kindOf('الأختبار القصير 2'), 'test');
    assert.equal(kindOf('Final_Lab_Exam'), 'test');
    assert.equal(kindOf('HW #1'), 'assignment');
    assert.equal(kindOf('Lab1 Task'), 'assignment');
    assert.equal(kindOf('واجب جديد ٢‏/٣‏/٢٠٢٦'), 'assignment');
    assert.equal(kindOf('مقياس رضا طلاب الشعبة عن المقرر'), 'other');
    assert.equal(kindOf('contest'), 'other');
  });

  test('grade columns from the QU calendar', () => {
    for (const t of ['Internal Mark', 'MidTerm Mark', 'Subtotal out of 60', 'LAB Reports Out of 36', 'Mid term out of 30', 'الاختبار الفصلي من 30']) {
      assert.equal(isGradeOnly(t), true, t);
    }
    for (const t of ['Quiz 2', 'Project', 'New Assignment 11/26/26', 'Final Project Submission', 'مقياس رضا طلاب الشعبة عن المقرر']) {
      assert.equal(isGradeOnly(t), false, t);
    }
  });
});

describe("itemsFromIcs on QU's feed", () => {
  // The same shape as lms.qu.edu.sa/webapps/calendar/calendarFeed/<token>/learn.ics
  const event = (id: number, start: string, summary: string, desc = false) =>
    [
      'BEGIN:VEVENT',
      'DTSTAMP:20261202T152315Z',
      `DTSTART;TZID=Asia/Riyadh:${start}`,
      `DTEND;TZID=Asia/Riyadh:${start}`,
      `SUMMARY:${summary}`,
      `UID:_blackboard.platform.gradebook2.GradableItem-_${id}_1`,
      ...(desc ? ['DESCRIPTION:'] : []),
      'END:VEVENT',
    ].join('\r\n');
  const feed = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Blackboard//EN',
    'VERSION:2.0',
    'X-WR-CALNAME:Qassim University',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Riyadh',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0300',
    'TZOFFSETTO:+0300',
    'TZNAME:+03',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE',
    event(2196340, '20261202T183000', 'Quiz 2'),
    event(2196148, '20261203T180000', 'QUIZ2'),
    event(2192615, '20261212T235900', 'Project'),
    event(2196336, '20261215T235900', 'New Assignment 11/26/26'),
    event(2032476, '20261219T235900', 'مقياس رضا طلاب الشعبة عن المقرر'),
    event(2033652, '20261219T235900', 'مقياس رضا طلاب الشعبة عن المقرر'),
    event(2191768, '20261109T143000', 'MidTerm Mark', true),
    event(2021582, '20261210T132133', 'Internal Mark'),
    'END:VCALENDAR',
  ].join('\r\n');

  test('graded items in Riyadh time, without grade columns or the time zone block', () => {
    const items = itemsFromIcs(parseIcs(feed), COURSES);
    assert.deepEqual(
      items.map((i) => i.title),
      ['Quiz 2', 'QUIZ2', 'Project', 'New Assignment 11/26/26', 'مقياس رضا طلاب الشعبة عن المقرر', 'مقياس رضا طلاب الشعبة عن المقرر'],
    );
    assert.equal(items[0].due, riyadh(2026, 12, 2, 18, 30));
    assert.equal(items[0].key, 'ics:_blackboard.platform.gradebook2.GradableItem-_2196340_1');
    assert.equal(items[0].kind, 'test');
    assert.equal(items[0].courseCode, undefined);
  });
});

describe('findDate', () => {
  test("Blackboard's due line", () => {
    assert.deepEqual(findDate('Tuesday, December 15, 2026 11:59:00 PM AST'), { at: riyadh(2026, 12, 15, 23, 59), allDay: false });
  });

  test('without a year: the year closest to the email', () => {
    assert.equal(findDate('Online Quiz-Wednesday, December 2 at 6:00 PM', NOW)?.at, riyadh(2026, 12, 2, 18, 0));
    assert.equal(findDate('on Wednesday, December 2, at 6:00 PM.', NOW)?.at, riyadh(2026, 12, 2, 18, 0));
    // An email from late December about early January is about next year.
    assert.equal(findDate('Quiz on January 4 at 10:00 AM', riyadh(2026, 12, 28, 9, 0))?.at, riyadh(2027, 1, 4, 10, 0));
  });

  test('Arabic: day-first numbers, الساعة and مساء', () => {
    assert.deepEqual(findDate('يوم الخميس الموافق ل 03-12-2026 الساعة 5:30 مساء عن طريق البلاك بورد'), {
      at: riyadh(2026, 12, 3, 17, 30),
      allDay: false,
    });
    assert.deepEqual(findDate('موعد التسليم: ٥ ديسمبر ٢٠٢٦ ١١:٥٩ م'), { at: riyadh(2026, 12, 5, 23, 59), allDay: false });
    assert.deepEqual(findDate('ينتهي 12 أكتوبر، 2026'), { at: new Date(2026, 9, 12).getTime(), allDay: true });
  });

  test('other numeric forms', () => {
    assert.equal(findDate('05/12/2026 14:00')?.at, riyadh(2026, 12, 5, 14, 0));
    assert.equal(findDate('12/25/2026')?.at, new Date(2026, 11, 25).getTime());
    assert.equal(findDate('2026-12-05 08:30')?.at, riyadh(2026, 12, 5, 8, 30));
    assert.equal(findDate('Dec 5, 2026 12:00 AM')?.at, riyadh(2026, 12, 5, 0, 0));
  });

  test('no date', () => {
    assert.equal(findDate('The quiz will cover Chapters 6, 7, 8 and 9.'), null);
    assert.equal(findDate('you may submit 5 files'), null);
    assert.equal(findDate('Room 12/40'), null);
  });
});

describe('announcementTitle', () => {
  test('the date, the weekday and filler words are cut out', () => {
    assert.equal(announcementTitle('Online Quiz-Wednesday, December 2 at 6:00 PM', NOW), 'Online Quiz');
    assert.equal(announcementTitle('موعد QUIZ2', NOW), 'QUIZ2');
    assert.equal(announcementTitle('اختبار قصير يوم الخميس 03-12-2026', NOW), 'اختبار قصير');
    assert.equal(announcementTitle('الواجب الواحد', NOW), 'الواجب الواحد');
  });
});

/** The 7 sample emails, as Outlook gives their text (instructor names made up). */
const email = (id: string, body: string[], received = NOW - 3600_000): MailMessage => ({
  id,
  subject: '',
  from: 'do-not-reply@blackboard.com',
  fromName: 'Blackboard',
  received,
  body: body.join('\n'),
});
const CS211 = ['1_1_481_CS211_5960', 'مفاهيم الخوارزميات_CS 211_5960'];
const COE223 = ['1_1_481_COE223_5948', 'عمارة الحاسب_COE 223_5948'];
const CS213 = ['1_1_481_CS213_5944', 'مبادئ لغات البرمجة_CS 213_5944'];
const SAMPLES: MailMessage[] = [
  email(
    'quiz-announcement',
    [
      ...CS211,
      'New announcement from د. أحمد علي .',
      'Online Quiz-Wednesday, December 2 at 6:00 PM',
      'Dear Students,',
      '',
      'Please be informed that you will have a 30-minute online quiz on Wednesday, December 2, at 6:00 PM.',
      'The quiz will cover Chapters 6, 7, 8 and 9.',
      'Good luck.',
    ],
    riyadh(2026, 11, 30, 10, 0),
  ),
  email('cs211-due', [...CS211, 'Assignment due soon', 'New Assignment 11/26/26', 'Due Tuesday, December 15, 2026 11:59:00 PM AST']),
  email('cs211-new', [...CS211, 'New Assignment', 'New Assignment 11/26/26']),
  email('coe223-announcement', [
    ...COE223,
    'New announcement from خالد بن سعد',
    'موعد QUIZ2',
    'السلام عليكم و رحمة الله و بركاته',
    'يكون موعد ال الأختبار القصير 2 أن شاء الله يوم الخميس الموافق ل 03-12-2026 الساعة 5:30 مساء عن طريق البلاك بورد',
    '...... ب التوفيق',
  ]),
  email('coe223-new', [...COE223, 'New Assignment', 'Project', 'View <https://lms.qu.edu.sa/ultra/courses/_1_1/outline>']),
  email('coe223-due', [...COE223, 'Assignment due soon', 'Project', 'Due Saturday, December 12, 2026 11:59:00 PM AST', 'View']),
  email('cs213-new', [...CS213, 'New Assignment', 'Course_Project', 'View']),
];

describe('parseBlackboardEmail on the samples', () => {
  test('course, header, title and due date', () => {
    const [quiz, due, fresh, coeQuiz, coeNew, coeDue, cs213] = SAMPLES.map((m) => parseBlackboardEmail(m));
    assert.deepEqual(
      { code: quiz?.code, name: quiz?.courseName, kind: quiz?.header.kind, title: quiz?.title, due: quiz?.due?.at },
      { code: 'CS211', name: 'مفاهيم الخوارزميات', kind: 'announcement', title: 'Online Quiz', due: riyadh(2026, 12, 2, 18, 0) },
    );
    assert.deepEqual(
      { kind: due?.header.kind, title: due?.title, due: due?.due?.at },
      { kind: 'due', title: 'New Assignment 11/26/26', due: riyadh(2026, 12, 15, 23, 59) },
    );
    // The title's own '11/26/26' is not read as a due date.
    assert.deepEqual({ kind: fresh?.header.kind, title: fresh?.title, due: fresh?.due }, { kind: 'new', title: 'New Assignment 11/26/26', due: null });
    assert.deepEqual(
      { code: coeQuiz?.code, title: coeQuiz?.title, due: coeQuiz?.due?.at },
      { code: 'COE223', title: 'QUIZ2', due: riyadh(2026, 12, 3, 17, 30) },
    );
    assert.equal(coeNew?.title, 'Project');
    assert.equal(coeDue?.due?.at, riyadh(2026, 12, 12, 23, 59));
    assert.deepEqual({ code: cs213?.code, name: cs213?.courseName, title: cs213?.title }, { code: 'CS213', name: 'مبادئ لغات البرمجة', title: 'Course_Project' });
  });

  test('a Blackboard email is recognised by its course id even from another sender', () => {
    assert.equal(isBlackboardMail({ from: 'lms-noreply@qu.edu.sa', fromName: 'QU', body: SAMPLES[1].body }), true);
    assert.equal(isBlackboardMail({ from: 'friend@qu.edu.sa', fromName: 'Ali', body: 'see you at 6' }), false);
  });

  test('an announcement that is not about a test or an assignment gives no item', () => {
    const notice = email('notice', [...CS211, 'New announcement from د. أحمد علي', 'Lecture moved', 'The lecture on December 6 at 10:00 AM is moved online.']);
    assert.equal(itemsFromMail([notice], COURSES).length, 0);
  });
});

describe('the samples end to end', () => {
  test('emails → items', () => {
    const items = itemsFromMail(SAMPLES, COURSES);
    const brief = items.map((i) => `${i.courseCode} | ${i.title} | ${i.kind} | ${i.due === null ? 'no date' : new Date(i.due).toISOString()}`).sort();
    assert.deepEqual(brief, [
      'COE223 | Project | assignment | 2026-12-12T20:59:00.000Z',
      'COE223 | Project | assignment | no date',
      'COE223 | QUIZ2 | test | 2026-12-03T14:30:00.000Z',
      'CS211 | New Assignment 11/26/26 | assignment | 2026-12-15T20:59:00.000Z',
      'CS211 | New Assignment 11/26/26 | assignment | no date',
      'CS211 | Online Quiz | test | 2026-12-02T15:00:00.000Z',
      'CS213 | Course_Project | assignment | no date',
    ]);
  });

  test('calendar + emails → one task per thing, with courses filled in', () => {
    const calendar = itemsFromIcs(
      parseIcs(
        [
          'BEGIN:VCALENDAR',
          ...[
            ['1', '20261202T183000', 'Quiz 2'],
            ['2', '20261203T180000', 'QUIZ2'],
            ['3', '20261212T235900', 'Project'],
            ['4', '20261215T235900', 'New Assignment 11/26/26'],
          ].flatMap(([id, start, summary]) => ['BEGIN:VEVENT', `DTSTART;TZID=Asia/Riyadh:${start}`, `SUMMARY:${summary}`, `UID:${id}`, 'END:VEVENT']),
          'END:VCALENDAR',
        ].join('\r\n'),
      ),
      COURSES,
    );
    // At noon, before the CS211 quiz. Emails first in the list: the order must not matter.
    const noon = riyadh(2026, 12, 2, 12, 0);
    const r = mergeFound([], {}, [...itemsFromMail(SAMPLES, COURSES), ...calendar], noon);
    const brief = r.tasks.map((t) => `${t.courseCode ?? '-'} | ${t.title} | ${t.date ?? 'no date'} ${t.time ?? ''}`.trim()).sort();
    // The quizzes keep the calendar's title and get the course and the start time from the announcements.
    assert.deepEqual(brief, [
      'COE223 | Project | 2026-12-12 23:59',
      'COE223 | QUIZ2 | 2026-12-03 17:30',
      'CS211 | New Assignment 11/26/26 | 2026-12-15 23:59',
      'CS211 | Quiz 2 | 2026-12-02 18:00',
      'CS213 | Course_Project | no date',
    ]);
    // Nothing changes when the same things are read again.
    assert.equal(mergeFound(r.tasks, r.links, [...calendar, ...itemsFromMail(SAMPLES, COURSES)], noon).changed, false);
  });
});
