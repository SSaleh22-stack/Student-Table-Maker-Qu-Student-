/**
 * How long is left until a task is due, or how late it is: the rule behind the pill at the end of a
 * task's row. The words are in lib/tasks.ts (remainingLabel); this file has no imports, so the tests
 * can load it on its own.
 *
 * - 24 hours or more: whole days, counted by date, the way people say it. From Monday morning, a
 *   task on Wednesday is 2 days away at any hour.
 * - Under 24 hours: whole hours, rounded down so it never promises more time than there is.
 * - Under an hour: minutes.
 * - No time on the task: days only. On its own day it is just "today", since no hour was chosen.
 */

const HOUR = 60;
const DAY = 24 * HOUR;

export type Remaining =
  /** Due today, with no time set. */
  | { kind: 'today' }
  /** `minutes` is a whole number of days, hours or minutes, ready for durationWords. 0 = just now. */
  | { kind: 'left' | 'late'; minutes: number };

/** Whole calendar days from a to b. Rounded, because a day with a clock change isn't 24 hours. */
const daysBetween = (a: Date, b: Date): number =>
  Math.round(
    (new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime() -
      new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime()) /
      (DAY * 60_000),
  );

/** `due` is the task's date and time, or any moment of its day when it has no time. */
export function remainingUntil(due: Date, hasTime: boolean, now: Date): Remaining {
  const days = daysBetween(now, due);
  if (!hasTime) return days === 0 ? { kind: 'today' } : { kind: days > 0 ? 'left' : 'late', minutes: Math.abs(days) * DAY };

  const ms = due.getTime() - now.getTime();
  const kind = ms >= 0 ? 'left' : 'late';
  // A started minute still counts as left, but not yet as late.
  const minutes = ms >= 0 ? Math.ceil(ms / 60_000) : Math.floor(-ms / 60_000);
  if (minutes >= DAY) return { kind, minutes: Math.max(1, Math.abs(days)) * DAY };
  if (minutes >= HOUR) return { kind, minutes: Math.floor(minutes / HOUR) * HOUR };
  return { kind, minutes };
}
