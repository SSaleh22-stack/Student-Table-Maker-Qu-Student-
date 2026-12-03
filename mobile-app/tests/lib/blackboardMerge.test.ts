import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  dueParts,
  mergeFound,
  normalizeTitle,
  readLinks,
  stableHash,
  taskIdFor,
  type FoundItem,
} from '../../src/lib/blackboard/merge.ts';
import type { Task } from '../../src/lib/tasks.ts';

const NOW = new Date(2026, 11, 2, 12, 0).getTime();
const at = (d: number, h = 23, m = 59) => new Date(2026, 11, d, h, m).getTime();

const item = (patch: Partial<FoundItem> = {}): FoundItem => ({
  key: 'ics:a1',
  title: 'Assignment 1',
  courseCode: 'CS102',
  due: at(5),
  allDay: false,
  kind: 'assignment',
  ...patch,
});

const typed = (patch: Partial<Task>): Task => ({
  id: 'mine',
  title: 'Something',
  date: '2026-12-05',
  reminder: null,
  repeat: 'none',
  done: false,
  createdAt: new Date(NOW).toISOString(),
  ...patch,
});

describe('helpers', () => {
  test('stable ids', () => {
    assert.equal(stableHash('ics:a1'), stableHash('ics:a1'));
    assert.notEqual(stableHash('ics:a1'), stableHash('ics:a2'));
    assert.match(taskIdFor('ics:a1'), /^bb-[0-9a-z]+$/);
  });

  test('due parts are local date and time', () => {
    assert.deepEqual(dueParts({ due: at(5, 23, 59), allDay: false }), { date: '2026-12-05', time: '23:59' });
    assert.deepEqual(dueParts({ due: new Date(2026, 11, 5).getTime(), allDay: true }), { date: '2026-12-05' });
  });

  test('titles are compared without case, punctuation or Arabic letter forms', () => {
    assert.equal(normalizeTitle('  Assignment #1 — Part A '), 'assignment 1 part a');
    assert.equal(normalizeTitle('الواجب الأول، مقرر'), normalizeTitle('الواجب الاول مقرر'));
    assert.equal(normalizeTitle('واجب ١'), 'واجب 1');
    assert.equal(normalizeTitle('اختبار قصيرة'), normalizeTitle('اختبار قصيره'));
  });

  test('damaged links are dropped', () => {
    assert.deepEqual(readLinks({ a: { taskId: 'x', date: '2026-12-05' }, b: { taskId: 3 }, c: null }), {
      a: { taskId: 'x', date: '2026-12-05', time: undefined },
    });
    assert.deepEqual(readLinks('nope'), {});
  });
});

describe('mergeFound', () => {
  test('a new upcoming item becomes a task with a reminder a day before', () => {
    const r = mergeFound([], {}, [item()], NOW);
    assert.equal(r.added.length, 1);
    const t = r.tasks[0];
    assert.equal(t.id, taskIdFor('ics:a1'));
    assert.equal(t.title, 'Assignment 1');
    assert.equal(t.courseCode, 'CS102');
    assert.equal(t.date, '2026-12-05');
    assert.equal(t.time, '23:59');
    assert.equal(t.reminder, '1d');
    assert.equal(t.source, 'blackboard');
    assert.deepEqual(r.links['ics:a1'], { taskId: t.id, date: '2026-12-05', time: '23:59' });
    assert.equal(r.changed, true);
  });

  test('the course name goes in the notes only when no course code matched', () => {
    assert.equal(mergeFound([], {}, [item({ courseName: 'Programming 1' })], NOW).tasks[0].notes, undefined);
    assert.equal(
      mergeFound([], {}, [item({ courseCode: undefined, courseName: 'Programming 1' })], NOW).tasks[0].notes,
      'Programming 1',
    );
  });

  test('past items are skipped; an all-day item due today is not past yet', () => {
    assert.equal(mergeFound([], {}, [item({ due: at(1) })], NOW).added.length, 0);
    const today = mergeFound([], {}, [item({ due: new Date(2026, 11, 2).getTime(), allDay: true })], NOW);
    assert.equal(today.added.length, 1);
    assert.equal(today.added[0].time, undefined);
  });

  test('running again changes nothing', () => {
    const first = mergeFound([], {}, [item()], NOW);
    const again = mergeFound(first.tasks, first.links, [item()], NOW);
    assert.equal(again.changed, false);
    assert.equal(again.tasks.length, 1);
  });

  test('a task the student deleted is not added back', () => {
    const first = mergeFound([], {}, [item()], NOW);
    const again = mergeFound([], first.links, [item()], NOW);
    assert.equal(again.tasks.length, 0);
    assert.equal(again.changed, false);
  });

  test('a moved due date moves the task', () => {
    const first = mergeFound([], {}, [item()], NOW);
    const moved = mergeFound(first.tasks, first.links, [item({ due: at(8, 12, 0) })], NOW);
    assert.equal(moved.updated.length, 1);
    assert.equal(moved.tasks[0].date, '2026-12-08');
    assert.equal(moved.tasks[0].time, '12:00');
    assert.deepEqual(moved.links['ics:a1'], { taskId: first.tasks[0].id, date: '2026-12-08', time: '12:00' });
  });

  test("the student's own date change wins over Blackboard", () => {
    const first = mergeFound([], {}, [item()], NOW);
    const edited = first.tasks.map((t) => ({ ...t, date: '2026-12-04', time: '18:00' }));
    const r = mergeFound(edited, first.links, [item({ due: at(8) })], NOW);
    assert.equal(r.updated.length, 0);
    assert.equal(r.tasks[0].date, '2026-12-04');
  });

  test('a ticked-off task is not moved', () => {
    const first = mergeFound([], {}, [item()], NOW);
    const done = first.tasks.map((t) => ({ ...t, done: true }));
    assert.equal(mergeFound(done, first.links, [item({ due: at(8) })], NOW).updated.length, 0);
  });

  test('the same homework from the calendar and an email is one task', () => {
    const r = mergeFound([], {}, [item(), item({ key: 'mail:x', title: 'assignment #1', due: at(5, 23, 0) })], NOW);
    assert.equal(r.tasks.length, 1);
    assert.equal(r.links['mail:x'].taskId, r.tasks[0].id);
  });

  test('a task the student typed in already is linked, not duplicated', () => {
    const mine = typed({ title: 'Assignment 1', courseCode: 'CS102', date: '2026-12-05' });
    const r = mergeFound([mine], {}, [item()], NOW);
    assert.equal(r.tasks.length, 1);
    assert.equal(r.links['ics:a1'].taskId, 'mine');
    assert.equal(r.added.length, 0);
  });

  test('same title in another course is a different homework', () => {
    const mine = typed({ title: 'Assignment 1', courseCode: 'MATH101' });
    assert.equal(mergeFound([mine], {}, [item()], NOW).tasks.length, 2);
  });

  test('two items linked to one task do not fight over its date', () => {
    const first = mergeFound([], {}, [item({ key: 'ics:a' }), item({ key: 'mail:b' })], NOW);
    assert.equal(first.tasks.length, 1);
    // The calendar moves it; the email still says the old day and must not move it back.
    const moved = mergeFound(first.tasks, first.links, [item({ key: 'ics:a', due: at(8) }), item({ key: 'mail:b' })], NOW);
    assert.equal(moved.tasks[0].date, '2026-12-08');
    const again = mergeFound(moved.tasks, moved.links, [item({ key: 'ics:a', due: at(8) }), item({ key: 'mail:b' })], NOW);
    assert.equal(again.changed, false);
    assert.equal(again.tasks[0].date, '2026-12-08');
  });

  test('items without a key, a title or a due time are ignored', () => {
    const r = mergeFound([], {}, [item({ key: '' }), item({ key: 'k', title: '  ' }), item({ key: 'n', due: NaN })], NOW);
    assert.equal(r.tasks.length, 0);
  });

  test('the inputs are not changed', () => {
    const tasks: Task[] = [];
    const links = {};
    mergeFound(tasks, links, [item()], NOW);
    assert.deepEqual(tasks, []);
    assert.deepEqual(links, {});
  });
});

describe('mergeFound with QU calendar entries and emails', () => {
  // QU's calendar names no course.
  const cal = (patch: Partial<FoundItem>) => item({ courseCode: undefined, ...patch });
  const mailItem = (patch: Partial<FoundItem>) => item({ key: 'mail:x', received: NOW - 60_000, ...patch });

  test('two calendar entries with the same title and day stay two tasks (one survey per course)', () => {
    const r = mergeFound([], {}, [cal({ key: 'ics:s1', title: 'مقياس رضا' }), cal({ key: 'ics:s2', title: 'مقياس رضا' })], NOW);
    assert.equal(r.tasks.length, 2);
    // And they stay apart on the next run too.
    assert.equal(mergeFound(r.tasks, r.links, [cal({ key: 'ics:s1', title: 'مقياس رضا' }), cal({ key: 'ics:s2', title: 'مقياس رضا' })], NOW).changed, false);
  });

  test("an email fills in the calendar task's course", () => {
    const r = mergeFound([], {}, [cal({ key: 'ics:p', title: 'Project' }), mailItem({ title: 'Project', courseCode: 'COE223' })], NOW);
    assert.equal(r.tasks.length, 1);
    assert.equal(r.tasks[0].courseCode, 'COE223');
    // Also when the email comes on a later run.
    const first = mergeFound([], {}, [cal({ key: 'ics:p', title: 'Project' })], NOW);
    const later = mergeFound(first.tasks, first.links, [cal({ key: 'ics:p', title: 'Project' }), mailItem({ title: 'Project', courseCode: 'COE223' })], NOW);
    assert.equal(later.tasks[0].courseCode, 'COE223');
    assert.equal(later.updated.length, 1);
  });

  test("a course is never written over the student's own task", () => {
    const mine = typed({ title: 'Project', courseCode: undefined, date: '2026-12-05' });
    const r = mergeFound([mine], {}, [mailItem({ title: 'Project', courseCode: 'COE223' })], NOW);
    assert.equal(r.tasks[0].courseCode, undefined);
    assert.equal(r.links['mail:x'].taskId, 'mine');
  });

  test('a recent "New Assignment" email without a date becomes a task without a date or reminder', () => {
    const r = mergeFound([], {}, [mailItem({ key: 'mail:cp', title: 'Course_Project', courseCode: 'CS213', due: null })], NOW);
    assert.equal(r.added.length, 1);
    assert.equal(r.tasks[0].date, undefined);
    assert.equal(r.tasks[0].reminder, null);
    assert.equal(r.tasks[0].courseCode, 'CS213');
  });

  test('an old email without a date is not added', () => {
    const r = mergeFound([], {}, [mailItem({ due: null, received: NOW - 8 * 24 * 3600_000 })], NOW);
    assert.equal(r.tasks.length, 0);
  });

  test('the date arrives later (calendar or "due soon" email): filled in, with the reminder', () => {
    const first = mergeFound([], {}, [mailItem({ key: 'mail:new', title: 'Course_Project', courseCode: 'CS213', due: null })], NOW);
    const fromCalendar = mergeFound(first.tasks, first.links, [cal({ key: 'ics:cp', title: 'Course_Project' })], NOW);
    assert.equal(fromCalendar.tasks.length, 1);
    assert.equal(fromCalendar.tasks[0].date, '2026-12-05');
    assert.equal(fromCalendar.tasks[0].time, '23:59');
    assert.equal(fromCalendar.tasks[0].reminder, '1d');
    const fromEmail = mergeFound(first.tasks, first.links, [mailItem({ key: 'mail:due', title: 'Course_Project', courseCode: 'CS213' })], NOW);
    assert.equal(fromEmail.tasks.length, 1);
    assert.equal(fromEmail.tasks[0].date, '2026-12-05');
  });

  test('the "new" and "due soon" emails and the calendar entry of one homework are one task', () => {
    const r = mergeFound(
      [],
      {},
      [
        cal({ key: 'ics:a', title: 'New Assignment 11/26/26', due: at(15) }),
        mailItem({ key: 'mail:due', title: 'New Assignment 11/26/26', courseCode: 'CS211', due: at(15) }),
        mailItem({ key: 'mail:new', title: 'New Assignment 11/26/26', courseCode: 'CS211', due: null }),
      ],
      NOW,
    );
    assert.equal(r.tasks.length, 1);
    assert.equal(r.tasks[0].courseCode, 'CS211');
    assert.equal(r.tasks[0].date, '2026-12-15');
  });

  test('an announced quiz matches the one calendar quiz without a course near that time', () => {
    const r = mergeFound(
      [],
      {},
      [
        cal({ key: 'ics:q', title: 'Quiz 2', due: at(5, 18, 30), kind: 'test' }),
        mailItem({ key: 'mail:a', title: 'Online Quiz', courseCode: 'CS211', due: at(5, 18, 0), kind: 'test', loose: true }),
      ],
      NOW,
    );
    assert.equal(r.tasks.length, 1);
    assert.equal(r.tasks[0].title, 'Quiz 2');
    assert.equal(r.tasks[0].courseCode, 'CS211');
  });

  test('…but not when two calendar quizzes are near that time, or far from it', () => {
    const two = mergeFound(
      [],
      {},
      [
        cal({ key: 'ics:q1', title: 'Quiz 2', due: at(5, 18, 30), kind: 'test' }),
        cal({ key: 'ics:q2', title: 'Quiz 3', due: at(5, 19, 0), kind: 'test' }),
        mailItem({ key: 'mail:a', title: 'Online Quiz', courseCode: 'CS211', due: at(5, 18, 0), kind: 'test', loose: true }),
      ],
      NOW,
    );
    assert.equal(two.tasks.length, 3);
    const far = mergeFound(
      [],
      {},
      [
        cal({ key: 'ics:q1', title: 'Quiz 2', due: at(5, 8, 0), kind: 'test' }),
        mailItem({ key: 'mail:a', title: 'Online Quiz', courseCode: 'CS211', due: at(5, 18, 0), kind: 'test', loose: true }),
      ],
      NOW,
    );
    assert.equal(far.tasks.length, 2);
  });
});
