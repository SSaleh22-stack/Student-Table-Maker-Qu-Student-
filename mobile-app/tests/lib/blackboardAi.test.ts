import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

// Task dates and times are the phone's local ones: read these tests on a phone in Saudi Arabia.
process.env.TZ = 'Asia/Riyadh';

import { isStaffMail, itemsFromAi, readAiAnswer, scrub, unclearMail, type AiEmail, type AiTask } from '../../src/lib/blackboard/aiPick.ts';
import type { CourseRef } from '../../src/lib/blackboard/items.ts';
import { itemsFromMail, type MailMessage } from '../../src/lib/blackboard/mailItems.ts';

const COURSES: CourseRef[] = [
  { code: 'CS211', name: 'مفاهيم الخوارزميات' },
  { code: 'COE223', name: 'عمارة الحاسب' },
];

const riyadh = (y: number, mo: number, d: number, h: number, mi: number) => Date.UTC(y, mo - 1, d, h, mi) - 3 * 3600_000;
const NOW = riyadh(2026, 12, 2, 18, 23);

const bb = (id: string, body: string[]): MailMessage => ({
  id,
  subject: '',
  from: 'do-not-reply@blackboard.com',
  fromName: 'Blackboard',
  received: NOW - 3600_000,
  body: body.join('\n'),
});
const staff = (id: string, subject: string, body: string[], from = 'a.alharbi@qu.edu.sa'): MailMessage => ({
  id,
  subject,
  from,
  fromName: 'Dr. A',
  received: NOW - 3600_000,
  body: body.join('\n'),
});
const CS211 = ['1_1_481_CS211_5960', 'مفاهيم الخوارزميات_CS 211_5960'];
const ids = (list: AiEmail[]) => list.map((e) => e.id);

describe('unclearMail: which emails go to the AI check', () => {
  test('emails the rules read fully are never sent', () => {
    const clear = [
      bb('announced-quiz', [...CS211, 'New announcement from د. أحمد', 'Online Quiz-Wednesday, December 2 at 6:00 PM', 'A 30-minute quiz.']),
      bb('due', [...CS211, 'Assignment due soon', 'Homework 3', 'Due Tuesday, December 15, 2026 11:59:00 PM AST']),
      bb('new', [...CS211, 'New Assignment', 'Homework 4']),
    ];
    assert.deepEqual(unclearMail(clear), []);
  });

  test("Blackboard emails the rules can't decide about", () => {
    const sent = unclearMail([
      // About a quiz, but the day is a relative one.
      bb('relative', [...CS211, 'New announcement from د. أحمد', 'Quiz 3', 'Quiz 3 will be next Sunday in the lecture.']),
      // A date, but no word saying what it is.
      bb('dated-other', [...CS211, 'New announcement from د. أحمد', 'Important', 'Please hand in your work by December 9.']),
      // A "due soon" without a readable date.
      bb('due-no-date', [...CS211, 'Assignment due soon', 'Lab 2', 'Due soon']),
      // A layout the rules don't know, about a test.
      bb('unknown', [...CS211, 'New message from your instructor', 'The midterm exam moves to Monday.']),
    ]);
    assert.deepEqual(ids(sent), ['relative', 'dated-other', 'due-no-date', 'unknown']);
    assert.equal(sent[0].source, 'blackboard');
    assert.equal(sent[0].course, 'CS211');
  });

  test('Blackboard emails with nothing to decide are not sent', () => {
    const none = unclearMail([
      bb('welcome', [...CS211, 'New announcement from د. أحمد', 'Welcome', 'Welcome to the course.']),
      bb('content', [...CS211, 'New content available', 'Lecture 5 slides']),
    ]);
    assert.deepEqual(none, []);
  });

  test("staff emails about a test or an assignment; not students', replies, robots or the student's own", () => {
    const own = 'me.student@qu.edu.sa';
    const sent = unclearMail(
      [
        staff('quiz', 'Quiz next week', ['Dear students,', 'We will have a quiz next Tuesday.']),
        staff('ar', 'تنبيه', ['سيكون الاختبار القصير يوم الأحد القادم']),
        staff('sub', 'Reading', ['Read chapter 4.'], 'dr.x@cs.qu.edu.sa'),
        staff('no-task', 'Office hours', ['My office hours change to Monday.']),
        staff('student', 'Homework help', ['Can we do the homework together?'], '441234567@qu.edu.sa'),
        staff('reply', 'RE: Project', ['Your project is fine.']),
        staff('reply-ar', 'رد: الواجب', ['تم استلام الواجب']),
        staff('robot', 'Exam timetable', ['The exam timetable is out.'], 'noreply@qu.edu.sa'),
        staff('self', 'My project', ['Notes for my project'], own),
        staff('outside', 'Quiz', ['A quiz'], 'someone@gmail.com'),
      ],
      own,
    );
    assert.deepEqual(ids(sent), ['quiz', 'ar']);
    assert.equal(sent[0].source, 'staff');
    assert.equal(sent[0].course, undefined);
  });

  test('isStaffMail', () => {
    assert.equal(isStaffMail({ from: 'Dr.Name@QU.EDU.SA' }), true);
    assert.equal(isStaffMail({ from: 'x@dept.qu.edu.sa' }), true);
    assert.equal(isStaffMail({ from: '441234567@qu.edu.sa' }), false);
    assert.equal(isStaffMail({ from: 'x@notqu.edu.sa' }), false);
    assert.equal(isStaffMail({ from: 'x@qu.edu.sa.evil.com' }), false);
    assert.equal(isStaffMail({ from: 'x@qu.edu.sa' }, 'X@qu.edu.sa'), false);
  });
});

describe('scrub: what is sent', () => {
  test('links, addresses, phone numbers and university numbers go; dates and times stay', () => {
    const text = scrub(
      [
        'Quiz on 03-12-2026 at 5:30 PM (or 2026-12-03 11:59 PM), chapters 6 and 7.',
        'Details: https://lms.qu.edu.sa/ultra/courses/_1_1 and <https://x.y/z>',
        'Ask me at dr.x@qu.edu.sa, 0551234567, +966 55 123 4567 or 016 380 0050.',
        'Student 441234567 missed the last one.',
      ].join('\n'),
    );
    assert.match(text, /03-12-2026 at 5:30 PM \(or 2026-12-03 11:59 PM\), chapters 6 and 7\./);
    assert.doesNotMatch(text, /https?:|lms\.qu|x\.y/);
    assert.doesNotMatch(text, /@/);
    assert.doesNotMatch(text, /055|966|016|380|441234567/);
  });

  test('the greeting, the signature and quoted emails go', () => {
    const text = scrub(
      [
        'Dear Saleh,',
        '',
        'The project is due on December 12.',
        'Bring your report.',
        '',
        'Best regards,',
        'Dr. Ahmed Ali',
        'Office 12, Building 3',
        'From: Saleh <441234567@qu.edu.sa>',
        'Sent: Monday',
      ].join('\n'),
    );
    assert.equal(text, 'The project is due on December 12.\nBring your report.');
    const ar = scrub(['عزيزي الطالب،', 'الاختبار يوم الخميس.', 'مع التحية', 'د. خالد'].join('\n'));
    assert.equal(ar, 'الاختبار يوم الخميس.');
    // A sign-off word at the very start is the message, not a signature.
    assert.equal(scrub('Thanks to everyone who came.\nQuiz moved to Monday.'), 'Thanks to everyone who came.\nQuiz moved to Monday.');
  });

  test('long text is cut to 2000 characters', () => {
    assert.equal(scrub('word '.repeat(1000)).length, 2000);
  });

  test("the sender's name and address are never part of what is sent", () => {
    const [e] = unclearMail([staff('quiz', 'Quiz next week', ['We will have a quiz next Tuesday.'])]);
    assert.deepEqual(Object.keys(e).sort(), ['id', 'received', 'source', 'subject', 'text']);
    assert.doesNotMatch(JSON.stringify(e), /alharbi|Dr\. A/);
  });
});

describe("readAiAnswer: the Worker's answer", () => {
  test('tasks per email, retry for failures, bad tasks dropped', () => {
    const r = readAiAnswer({
      ok: true,
      results: [
        { id: 'a', tasks: [{ kind: 'test', title: ' Quiz 2 ', date: '2026-12-06', time: '10:00', course: 'CS211', confidence: 'high' }] },
        { id: 'b', tasks: [] },
        { id: 'c', error: 'busy' },
        { id: 'd', tasks: [{ kind: 'party', title: 'x', confidence: 'high' }, { kind: 'test', title: 'Q', date: 'soon', time: '10:00', confidence: 'low' }] },
        { nope: true },
      ],
    });
    assert.ok(r);
    assert.deepEqual(r.get('a'), [{ kind: 'test', title: 'Quiz 2', date: '2026-12-06', time: '10:00', course: 'CS211', confidence: 'high' }]);
    assert.deepEqual(r.get('b'), []);
    assert.equal(r.get('c'), 'retry');
    assert.deepEqual(r.get('d'), [{ kind: 'test', title: 'Q', date: null, time: null, course: null, confidence: 'low' }]);
    assert.equal(r.size, 4);
  });

  test('anything else is not an answer', () => {
    assert.equal(readAiAnswer({ ok: false, error: 'rate' }), null);
    assert.equal(readAiAnswer(null), null);
    assert.equal(readAiAnswer({ ok: true }), null);
  });
});

describe('itemsFromAi', () => {
  const email: AiEmail = { id: 'm', source: 'blackboard', received: NOW, subject: 'Quiz 3', text: '…', course: 'CS211' };
  const task = (t: Partial<AiTask>): AiTask => ({ kind: 'test', title: 'Quiz 3', date: null, time: null, course: null, confidence: 'high', ...t });

  test('only tasks the AI is sure of', () => {
    const items = itemsFromAi(email, [task({ confidence: 'medium' }), task({ confidence: 'low', title: 'Other' })], COURSES);
    assert.deepEqual(items, []);
  });

  test('dates in Saudi time, all-day without a time, none without a date', () => {
    const [timed, allDay, undated] = itemsFromAi(
      email,
      [task({ date: '2026-12-06', time: '10:00' }), task({ title: 'Report', kind: 'assignment', date: '2026-12-09' }), task({ title: 'Lab 2' })],
      COURSES,
    );
    assert.deepEqual(
      { due: timed.due, allDay: timed.allDay, course: timed.courseCode, name: timed.courseName, loose: timed.loose, received: timed.received },
      { due: riyadh(2026, 12, 6, 10, 0), allDay: false, course: 'CS211', name: 'مفاهيم الخوارزميات', loose: true, received: NOW },
    );
    assert.deepEqual({ due: allDay.due, allDay: allDay.allDay, kind: allDay.kind }, { due: riyadh(2026, 12, 9, 0, 0), allDay: true, kind: 'assignment' });
    assert.deepEqual({ due: undated.due, key: undated.key }, { due: null, key: 'mail:CS211:lab 2:nodate' });
  });

  test("the AI's course first, else the one Blackboard named; a staff email may have none", () => {
    assert.equal(itemsFromAi(email, [task({ course: 'COE223' })], COURSES)[0].courseCode, 'COE223');
    assert.equal(itemsFromAi({ ...email, course: undefined, source: 'staff' }, [task({})], COURSES)[0].courseCode, undefined);
  });

  test("keyed like the rules' items, so the same quiz found both ways is one item", () => {
    const ruled = itemsFromMail(
      [bb('x', [...CS211, 'New announcement from د. أحمد', 'Quiz 3', 'Quiz 3 on Sunday, December 6, 2026 at 10:00 AM.'])],
      COURSES,
    );
    const [ai] = itemsFromAi(email, [task({ date: '2026-12-06', time: '10:00' })], COURSES);
    assert.equal(ruled.length, 1);
    assert.equal(ai.key, ruled[0].key);
  });
});
