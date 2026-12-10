/**
 * Which after-lecture notifications a rebuild cancels and which it adds (lectureFollowUps.ts).
 * Kept free of React Native so it can be unit-tested.
 *
 * A rebuild used to cancel every `lecture-` notification and schedule again only the lecture ends
 * still in the future. Android delivers these alarms late by design (inexact alarms: up to an hour
 * for ones scheduled days ahead), and the app rebuilds whenever it comes back to the screen, so a
 * lecture that had just ended but whose notification Android had not shown yet was cancelled and
 * never came back: exactly when students open the app after class. Now a rebuild:
 *  - keeps a notification that is already due (its time has passed): it is about to be shown;
 *  - keeps one that is still wanted, untouched, so its alarm isn't moved;
 *  - cancels only future ones that are no longer wanted (timetable, calendar or language changed);
 *  - adds the wanted ones that aren't scheduled yet.
 */

/** Every after-lecture identifier starts with this. */
export const FOLLOW_UP_PREFIX = 'lecture-';
/** The before-lecture alerts (lectureAlerts.ts) share the start of the name: never touch those. */
export const LECTURE_ALERT_PREFIX = 'lecture-alert-';

export const isFollowUpId = (id: string): boolean => id.startsWith(FOLLOW_UP_PREFIX) && !id.startsWith(LECTURE_ALERT_PREFIX);

/** `lecture-<ms>-<code>[-<lang>]`: the moment the notification is for, or NaN for another shape. */
export const followUpTime = (id: string): number => Number(id.slice(FOLLOW_UP_PREFIX.length).split('-')[0]);

export function planFollowUpSync<T extends { id: string }>(
  scheduledIds: readonly string[],
  wanted: readonly T[],
  nowMs: number,
): { cancel: string[]; add: T[] } {
  const mine = scheduledIds.filter(isFollowUpId);
  const wantedIds = new Set(wanted.map((w) => w.id));
  const have = new Set(mine);
  const cancel = mine.filter((id) => {
    if (wantedIds.has(id)) return false;
    const at = followUpTime(id);
    // Due already (or an unreadable old name that may be due): leave it for Android to show.
    if (!Number.isFinite(at) || at <= nowMs) return false;
    return true;
  });
  const add = wanted.filter((w) => !have.has(w.id));
  return { cancel, add };
}
