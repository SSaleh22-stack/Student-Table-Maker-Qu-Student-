import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  buildCarData,
  carAbsence,
  carEvents,
  carNotebookKey,
  carNotebooks,
  guessTaskKind,
  LECTURE_ALERT_MINUTES,
  type AbsenceSettings,
  type NotebookInfo,
} from '../../src/lib/carData.ts';
import type { CalendarEvent, CalendarSection } from '../../src/lib/calendar/parse.ts';

const ev = (title: string, start: string, end?: string, holiday = false): CalendarEvent => ({
  title,
  start: { weekday: '', hijri: '', iso: start },
  end: end ? { weekday: '', hijri: '', iso: end } : undefined,
  holiday,
});

const section = (kind: CalendarSection['kind'], events: CalendarEvent[]): CalendarSection => ({ title: '', kind, events });

const absence = (patch: Partial<AbsenceSettings> = {}): AbsenceSettings => ({
  studyWeeks: 16,
  maxPercent: 25,
  absent: {},
  weeklyOverride: {},
  ...patch,
});

describe('carAbsence', () => {
  test('works out hours, percent, hours left and the level like the absence screen', () => {
    const [a] = carAbsence([{ code: 'CS101', hoursPerWeek: 3 }], absence({ absent: { CS101: 8 } }));
    assert.equal(a.code, 'CS 101');
    assert.equal(a.absent, 8);
    assert.equal(a.total, 48);
    assert.equal(a.percent, 17);
    assert.equal(a.left, 4);
    assert.equal(a.level, 'safe');
  });

  test('a weekly-hours override wins, and a course without hours is left out', () => {
    const out = carAbsence(
      [
        { code: 'CS101', hoursPerWeek: 3 },
        { code: 'ENG102', hoursPerWeek: 0 },
      ],
      absence({ absent: { CS101: 12 }, weeklyOverride: { CS101: 4 } }),
    );
    assert.equal(out.length, 1);
    assert.equal(out[0].total, 64);
    assert.equal(out[0].level, 'warning');
  });

  test('past the limit is exceeded, with no hours left', () => {
    const [a] = carAbsence([{ code: 'MATH201', hoursPerWeek: 3 }], absence({ absent: { MATH201: 13 } }));
    assert.equal(a.level, 'exceeded');
    assert.equal(a.left, 0);
  });
});

describe('carEvents', () => {
  const now = new Date(2026, 11, 13, 10, 50);

  test('keeps the undergraduate events of the last 30 days and ahead, by start, with short titles and kinds', () => {
    const out = carEvents(
      [
        section('grad', [ev('حذف الفصل الدراسي (الاعتذار)', '2026-12-01', '2026-12-20')]),
        section('undergrad', [
          ev('الاختبارات النهائية للفصل الدراسي الأول (481)', '2026-12-27', '2027-01-07'),
          ev('الاعتذار عن الفصل الدراسي الأول (481)، والانسحاب من الجامعة', '2026-09-20', '2026-12-13'),
          ev('إجازة منتصف العام الدراسي بنهاية دوام يوم الخميس', '2027-01-07', undefined, true),
          ev('استئناف الدراسة بعد إجازة الخريف', '2026-11-29'),
          ev('إجازة الخريف بنهاية دوام يوم الخميس', '2026-11-12', undefined, true),
          ev('التحويل من داخل الجامعة', '2026-12-19', '2027-01-09'),
        ]),
      ],
      now,
    );
    assert.deepEqual(
      out.map((e) => [e.title, e.kind]),
      [
        ['الاعتذار عن الفصل الدراسي الأول (481)', 'deadline'],
        ['استئناف الدراسة بعد إجازة الخريف', 'study'],
        ['التحويل من داخل الجامعة', 'reg'],
        ['الاختبارات النهائية للفصل الدراسي الأول (481)', 'exam'],
        ['إجازة منتصف العام الدراسي', 'holiday'],
      ],
    );
    assert.equal(out[0].end, '2026-12-13');
    assert.equal(out[4].end, undefined);
  });

  test('leaves out events more than 120 days ahead, and works without a calendar', () => {
    assert.deepEqual(carEvents([section('undergrad', [ev('بداية الدراسة', '2027-06-01')])], now), []);
    assert.deepEqual(carEvents([], now), []);
  });
});

describe('carNotebooks', () => {
  const nb = (id: string, updatedAt: string, patch: Partial<NotebookInfo> = {}): NotebookInfo => ({
    id,
    title: `دفتر ${id}`,
    pageCount: 3,
    updatedAt,
    ...patch,
  });

  test('the last changed first, deleted ones left out, the course code as the lectures write it', () => {
    const out = carNotebooks([
      nb('a', '2026-12-01T10:00:00Z'),
      nb('b', '2026-12-09T10:00:00Z', { courseCode: 'CS101' }),
      nb('c', '2026-12-10T10:00:00Z', { deletedAt: '2026-12-10T11:00:00Z' }),
    ]);
    assert.deepEqual(
      out.map((n) => n.id),
      ['b', 'a'],
    );
    assert.equal(out[0].code, 'CS 101');
    assert.equal(out[1].code, undefined);
  });

  test('the key ignores saves on the same day and follows new pages', () => {
    const base = [nb('a', '2026-12-09T10:00:00Z')];
    const key = carNotebookKey(base);
    assert.equal(carNotebookKey([nb('a', '2026-12-09T18:30:00Z')]), key);
    assert.notEqual(carNotebookKey([nb('a', '2026-12-09T18:30:00Z', { pageCount: 4 })]), key);
  });
});

describe('guessTaskKind', () => {
  test('quizzes and exams', () => {
    assert.equal(guessTaskKind('اختبار قصير 2'), 'quiz');
    assert.equal(guessTaskKind('Quiz 3 – Loops'), 'quiz');
    assert.equal(guessTaskKind('Midterm review'), 'quiz');
  });

  test('homework, reports and projects', () => {
    assert.equal(guessTaskKind('واجب 2 – المصفوفات'), 'homework');
    assert.equal(guessTaskKind('Assignment 1'), 'homework');
    assert.equal(guessTaskKind('تقرير المعمل 4'), 'homework');
  });

  test('anything else has no kind', () => {
    assert.equal(guessTaskKind('مراجعة مفردات الوحدة 5'), undefined);
    assert.equal(guessTaskKind('Buy a calculator'), undefined);
  });
});

test('buildCarData puts it together', () => {
  const car = buildCarData({
    courses: [{ code: 'CS101', hoursPerWeek: 3 }],
    calendar: [],
    absence: absence(),
    notebooks: [],
    lectureAlert: true,
    now: new Date(2026, 11, 13),
  });
  assert.equal(car.alert, true);
  assert.equal(car.alertMinutes, LECTURE_ALERT_MINUTES);
  assert.equal(car.absence.length, 1);
  assert.deepEqual(car.events, []);
  assert.deepEqual(car.notebooks, []);
});
