/**
 * "التفاضل والتكامل 2 تبدأ بعد 15 د": a notification LECTURE_ALERT_MINUTES before each lecture, with
 * the room and a Navigate button, while the setting is on (More › Settings, off by default).
 *
 * - iOS: scheduled here with expo-notifications. The category allows CarPlay, so the alert also
 *   shows in the car (iOS 18.4 and later, once the app has the CarPlay entitlement).
 * - Android: scheduled by the native module from the widget snapshot (car.alert), because only a
 *   native notification can carry Android Auto's CarAppExtender (modules/qu-widgets/android/.../car/
 *   LectureAlerts.kt). Nothing here runs on Android.
 *
 * Like lectureFollowUps.ts: one-off dates for the next LOOKAHEAD_DAYS, skipping holidays, rebuilt when
 * the app starts or comes back, and when the timetable, the calendar or the setting changes.
 * Identifiers start with `lecture-alert-`. Every function is a no-op off iOS and never throws.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { noClassRanges, upcomingLectureEnds } from '@/lib/calendar/classDays';
import type { CalendarSection } from '@/lib/calendar/parse';
import { LECTURE_ALERT_MINUTES } from '@/lib/carData';
import { tr } from '@/lib/i18n';
import { blocksOf } from '@/lib/schedule';
import type { Course } from '@/lib/types';

const PREFIX = 'lecture-alert-';
export const LECTURE_ALERT_CATEGORY = 'lecture-alert';
export const NAVIGATE_ACTION = 'navigate';
const LOOKAHEAD_DAYS = 14;

const enabled = Platform.OS === 'ios';

/** What a before-lecture notification carries, read back when it is tapped. */
export interface LectureAlertData {
  kind: 'lecture-alert';
  courseCode: string;
  room: string;
}

export const isLectureAlert = (data: unknown): data is LectureAlertData =>
  !!data &&
  typeof data === 'object' &&
  (data as { kind?: unknown }).kind === 'lecture-alert' &&
  typeof (data as { room?: unknown }).room === 'string';

async function safely<T>(run: () => Promise<T>): Promise<T | undefined> {
  if (!enabled) return undefined;
  try {
    return await run();
  } catch {
    return undefined;
  }
}

let queue: Promise<unknown> = Promise.resolve();
const inOrder = (run: () => Promise<void>): Promise<void> => {
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
};

/** "10:00" (12-hour, no AM/PM), as the widgets write lecture times. */
const clock = (minutes: number): string => {
  const h = Math.floor(minutes / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(minutes % 60).padStart(2, '0')}`;
};

/** Maps directions to the building, searched by name ("جامعة القصيم مبنى 5"), as the car screens do. */
export function buildingQuery(room: string): string {
  const building = room.split('·')[0]?.trim() || room.trim();
  return `جامعة القصيم ${building}`;
}

async function ensureCategory(): Promise<void> {
  await safely(() =>
    Notifications.setNotificationCategoryAsync(
      LECTURE_ALERT_CATEGORY,
      [
        {
          identifier: NAVIGATE_ACTION,
          buttonTitle: tr('ملاحة', 'Navigate'),
          options: { opensAppToForeground: true },
        },
      ],
      { allowInCarPlay: true },
    ),
  );
}

async function cancelAllNow(): Promise<void> {
  const scheduled = (await safely(() => Notifications.getAllScheduledNotificationsAsync())) ?? [];
  for (const req of scheduled) {
    if (req.identifier.startsWith(PREFIX)) {
      await safely(() => Notifications.cancelScheduledNotificationAsync(req.identifier));
    }
  }
}

/** Removes every scheduled before-lecture alert (the setting was turned off). */
export function cancelLectureAlerts(): Promise<void> {
  if (!enabled) return Promise.resolve();
  return inOrder(cancelAllNow);
}

/**
 * Schedules the before-lecture alerts for the coming days (at most `slots`), replacing the ones
 * scheduled before. Call only while the setting is on and notifications are allowed.
 */
export function syncLectureAlerts(chosen: readonly Course[], calendar: readonly CalendarSection[], slots: number): Promise<void> {
  if (!enabled) return Promise.resolve();
  return inOrder(async () => {
    await cancelAllNow();
    const blocks = chosen.flatMap((course) =>
      blocksOf(course)
        .filter((b) => b.end > b.start && b.start >= LECTURE_ALERT_MINUTES)
        .map((b) => ({ course, day: b.day, start: b.start, end: b.end, room: b.location ?? '' })),
    );
    // upcomingLectureEnds finds the coming moments of a weekly minute: here, each start minus the lead.
    const at = upcomingLectureEnds(
      blocks.map((b) => ({
        day: b.day,
        endMinutes: b.start - LECTURE_ALERT_MINUTES,
        code: `${b.course.code}|${b.start}`,
        name: b.course.name || b.course.code,
      })),
      new Date(),
      LOOKAHEAD_DAYS,
      noClassRanges(calendar),
    ).slice(0, slots);
    if (!at.length) return;
    await ensureCategory();
    for (const alert of at) {
      const [code, startText] = alert.code.split('|');
      const block = blocks.find((b) => b.course.code === code && String(b.start) === startText);
      if (!block) continue;
      const data: LectureAlertData = { kind: 'lecture-alert', courseCode: code, room: block.room };
      const time = `⁦${clock(block.start)}–${clock(block.end)}⁩`;
      await safely(() =>
        Notifications.scheduleNotificationAsync({
          identifier: `${PREFIX}${alert.at.getTime()}-${code}`,
          content: {
            title: tr(
              `${alert.name} تبدأ بعد ${LECTURE_ALERT_MINUTES} د`,
              `${alert.name} starts in ${LECTURE_ALERT_MINUTES} min`,
            ),
            body: [time, block.room].filter(Boolean).join(' · '),
            data: data as unknown as Record<string, unknown>,
            categoryIdentifier: LECTURE_ALERT_CATEGORY,
            sound: 'default',
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: alert.at },
        }),
      );
    }
  });
}
