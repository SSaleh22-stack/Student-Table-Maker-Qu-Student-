/**
 * How an academic calendar event is named and grouped, shared by the calendar screen
 * (app/calendar.tsx) and the car screens (lib/carData.ts), so both show the same short titles and
 * the same kinds.
 */
import type { CalendarEvent } from './parse';

/** Final exams and other exam periods. */
export const isExamEvent = (e: Pick<CalendarEvent, 'title'>): boolean => /اختبار|الاختبارات/.test(e.title);

/**
 * The official title cut down to its first clause, without the academic year or the
 * "at the end of Thursday" note: "إجازة الخريف بنهاية دوام يوم الخميس" → "إجازة الخريف".
 * The full title stays in the "All events" list and in the screen-reader label.
 */
export const shortEventTitle = (title: string): string => {
  const short = title
    .split(/[،,]/)[0]
    .replace(/\s*من العام الجامعي\s*[\d/–-]+\s*هـ?/, '')
    .replace(/\s*بنهاية دوام يوم\s*\S+/, '')
    .trim();
  return short || title;
};

export type EventKind = 'study' | 'deadline' | 'holiday' | 'exam' | 'reg';

export const eventKind = (e: CalendarEvent): EventKind =>
  e.holiday
    ? 'holiday'
    : isExamEvent(e)
      ? 'exam'
      : /تحويل|تسجيل|تخصيص/.test(e.title)
        ? 'reg'
        : e.end
          ? 'deadline'
          : 'study';
