/**
 * What the car screens (Android Auto and CarPlay) read beyond the widgets' data: each course's
 * absences, the academic calendar's coming events, the notebooks, and the before-lecture alert
 * setting. It is written into the widget snapshot as `car` (lib/widgets.ts), so the car screens work
 * without opening the app.
 *
 * Read by modules/qu-widgets/android/.../car/ (Kotlin) and modules/qu-widgets/ios/CarPlaySceneDelegate.swift:
 * keep the field names in step with both. Every field is optional there, so older snapshots still load.
 *
 * Only plain modules are imported (relative paths), so tests/lib/carData.test.ts can run it in Node.
 */
import { calculateAbsence, type AbsenceResult } from './absence.ts';
import { eventKind, shortEventTitle, type EventKind } from './calendar/eventKind.ts';
import type { CalendarSection } from './calendar/parse.ts';
import { displayCode } from './courseCode.ts';

/** A course's absences, as the absence calculator shows them (app/absence.tsx). */
export interface CarAbsence {
  /** The course code as the lectures carry it (displayCode), to match a lecture to its absences */
  code: string;
  /** Hours absent */
  absent: number;
  /** Hours of class in the term */
  total: number;
  /** Whole percent */
  percent: number;
  /** Hours that can still be missed */
  left: number;
  level: AbsenceResult['warningLevel'];
}

/** One academic calendar event, kept short for the car. */
export interface CarEvent {
  /** The short title (shortEventTitle) */
  title: string;
  /** 'YYYY-MM-DD' */
  start: string;
  end?: string;
  kind: EventKind;
}

/** A notebook (المذكرات). Its cover is the file notebooks/<id>/thumbs/cover.png in the app's documents. */
export interface CarNotebook {
  id: string;
  title: string;
  /** displayCode of its course, when it has one */
  code?: string;
  pages: number;
  /** ISO time of the last change */
  updated: string;
}

export interface CarData {
  /** The before-lecture alert is on (More › Settings) */
  alert: boolean;
  /** How long before a lecture the alert comes */
  alertMinutes: number;
  absence: CarAbsence[];
  events: CarEvent[];
  notebooks: CarNotebook[];
}

/** The absence calculator's settings (AppData's `absence`). */
export interface AbsenceSettings {
  studyWeeks: number;
  maxPercent: number;
  absent: Record<string, number>;
  weeklyOverride: Record<string, number>;
}

/** The parts of a notebook index entry the car needs (notebook/core/model/types.ts IndexEntry). */
export interface NotebookInfo {
  id: string;
  title: string;
  courseCode?: string;
  pageCount: number;
  updatedAt: string;
  deletedAt?: string;
}

export const LECTURE_ALERT_MINUTES = 15;
/** Calendar events up to this many days ahead (a term is about 120 days). */
const EVENT_DAYS_AHEAD = 120;
/** …and back, for the name of a holiday going on now (the longest breaks are about three weeks). */
const EVENT_DAYS_BACK = 30;
const MAX_EVENTS = 40;
/** The notebooks changed last; the car shows a grid of a few. */
const MAX_NOTEBOOKS = 12;

const round1 = (n: number): number => Math.round(n * 10) / 10;
const pad2 = (n: number): string => String(n).padStart(2, '0');
const dateKey = (d: Date): string => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** A timetable course: its raw code and its class hours a week (lib/courses.ts courseWeeklyHours). */
export interface CourseHours {
  code: string;
  hoursPerWeek: number;
}

/** Each timetable course's absences, worked out the way the absence screen does. */
export function carAbsence(courses: readonly CourseHours[], absence: AbsenceSettings): CarAbsence[] {
  return courses.flatMap((g) => {
    const perWeek = absence.weeklyOverride[g.code] ?? g.hoursPerWeek;
    if (!(perWeek > 0)) return [];
    const absent = absence.absent[g.code] ?? 0;
    const r = calculateAbsence({
      studyWeeks: absence.studyWeeks,
      hoursPerWeek: perWeek,
      hoursAbsent: absent,
      maxAbsencePercent: absence.maxPercent,
    });
    return [
      {
        code: displayCode(g.code),
        absent: round1(absent),
        total: round1(r.totalHours),
        percent: Math.round(r.absencePercent),
        left: round1(r.hoursRemaining),
        level: r.warningLevel,
      },
    ];
  });
}

/**
 * The undergraduate calendar's events from EVENT_DAYS_BACK days ago to EVENT_DAYS_AHEAD days ahead, by
 * start date. The car sorts them into "closing soon" and "coming up" when it draws, and leaves out
 * the past ones; those are kept so a holiday that began a few days ago still has its name
 * (most holidays are one dated row: "إجازة منتصف العام" on the Thursday it starts).
 */
export function carEvents(sections: readonly CalendarSection[], now: Date): CarEvent[] {
  const section = sections.find((s) => s.kind === 'undergrad') ?? sections[0];
  if (!section) return [];
  const first = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - EVENT_DAYS_BACK));
  const last = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + EVENT_DAYS_AHEAD));
  return section.events
    .filter((e) => (e.end?.iso ?? e.start.iso) >= first && e.start.iso <= last)
    .sort((a, b) => a.start.iso.localeCompare(b.start.iso))
    .slice(0, MAX_EVENTS)
    .map((e) => ({
      title: shortEventTitle(e.title),
      start: e.start.iso,
      ...(e.end ? { end: e.end.iso } : {}),
      kind: eventKind(e),
    }));
}

/** The notebooks changed last (deleted ones left out). */
export function carNotebooks(entries: readonly NotebookInfo[]): CarNotebook[] {
  return entries
    .filter((e) => !e.deletedAt)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_NOTEBOOKS)
    .map((e) => ({
      id: e.id,
      title: e.title,
      ...(e.courseCode ? { code: displayCode(e.courseCode) } : {}),
      pages: e.pageCount,
      updated: e.updatedAt,
    }));
}

/**
 * Changes only when what the car shows of the notebooks changes (their order, titles, pages, the day
 * of the last change): a notebook saves its index often while it is being written in.
 */
export function carNotebookKey(entries: readonly NotebookInfo[]): string {
  return carNotebooks(entries)
    .map((n) => `${n.id}|${n.title}|${n.code ?? ''}|${n.pages}|${n.updated.slice(0, 10)}`)
    .join(';');
}

export function buildCarData(p: {
  courses: readonly CourseHours[];
  calendar: readonly CalendarSection[];
  absence: AbsenceSettings;
  notebooks: readonly NotebookInfo[];
  lectureAlert: boolean;
  now: Date;
}): CarData {
  return {
    alert: p.lectureAlert,
    alertMinutes: LECTURE_ALERT_MINUTES,
    absence: carAbsence(p.courses, p.absence),
    events: carEvents(p.calendar, p.now),
    notebooks: carNotebooks(p.notebooks),
  };
}

export type TaskKind = 'quiz' | 'homework';

/**
 * A task's kind, guessed from its title: tasks don't store one. Blackboard titles usually say it
 * ("Quiz 2", "واجب 3"). The student's own tasks with other titles get none.
 */
export function guessTaskKind(title: string): TaskKind | undefined {
  if (/اختبار|امتحان|كويز|\bquiz|\bexam\b|\btest\b|midterm/i.test(title)) return 'quiz';
  if (/واجب|تكليف|تقرير|مشروع|assignment|homework|\bhw\b|report|project/i.test(title)) return 'homework';
  return undefined;
}
