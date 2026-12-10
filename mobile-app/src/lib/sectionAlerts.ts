/**
 * The notifications of the section watch (lib/sectionWatch.ts), and its live status for the screens.
 *
 * - "فُتحت شعبة في CS 101" (or closed, new, removed, changed): a change the student asked to hear
 *   about, on a watched course or section. A tap opens the timetable.
 * - "سجّل دخولك لمتابعة الشعب": the portal signed the student out, so the watch has stopped until they
 *   sign in again. A tap opens the import screen, where they sign in. Sent once per sign-out.
 *
 * Local notifications only (expo-notifications); every function is a no-op on web and never throws.
 */
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { displayCode } from '@/lib/courseCode';
import { activityLabel, formatMeetingLines } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { changeNote, changeTitle, moreTitle, splitShown, type Change } from '@/lib/sectionWatch';

const CHANNEL_ID = 'sections';
const enabled = Platform.OS !== 'web';

/** What a section-watch notification carries, read back when it is tapped (lib/reminders.ts). */
export interface SectionWatchData {
  kind: 'section-watch';
  /** The import screen (to sign in again) rather than the timetable */
  signIn: boolean;
}

export const isSectionWatchData = (data: unknown): data is SectionWatchData =>
  !!data && typeof data === 'object' && (data as { kind?: unknown }).kind === 'section-watch';

async function safely<T>(run: () => Promise<T>): Promise<T | undefined> {
  if (!enabled) return undefined;
  try {
    return await run();
  } catch {
    return undefined;
  }
}

let channelReady: Promise<unknown> | null = null;
const ensureChannel = () => {
  if (Platform.OS !== 'android') return Promise.resolve();
  channelReady ??= safely(() =>
    Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: tr('متابعة الشعب', 'Section watch'),
      importance: AndroidImportance.HIGH,
      lightColor: '#0E7490',
    }),
  );
  return channelReady;
};

/** Creates the Android channel, so a push from the server watch (lib/serverWatch.ts) lands in it. */
export const prepareSectionAlerts = (): Promise<unknown> => ensureChannel();

/** One notification per change: what happened, then the section, its times and instructor. */
export async function notifySectionChanges(changes: readonly Change[]): Promise<void> {
  if (!enabled || changes.length === 0) return;
  await ensureChannel();
  const { shown, rest } = splitShown(changes);
  const stamp = Date.now();
  for (const c of shown) {
    const s = c.section;
    const activity = activityLabel(s);
    await safely(() =>
      Notifications.scheduleNotificationAsync({
        identifier: `section-${c.event}-${stamp}-${displayCode(s.code)}-${s.section}-${activity ?? ''}`,
        content: {
          title: changeTitle(c, tr),
          body: [
            [`${tr('الشعبة', 'Section')} ${s.section}`, activity, s.name].filter(Boolean).join(' · '),
            changeNote(c, tr),
            formatMeetingLines(s).join(tr('، ', ', ')),
            s.instructor || null,
          ]
            .filter(Boolean)
            .join('\n'),
          data: { kind: 'section-watch', signIn: false } satisfies SectionWatchData,
          sound: 'default',
        },
        trigger: { channelId: CHANNEL_ID },
      }),
    );
  }
  if (rest.length > 0) {
    const codes = [...new Set(rest.map((c) => displayCode(c.section.code)))].join(tr('، ', ', '));
    await safely(() =>
      Notifications.scheduleNotificationAsync({
        identifier: `section-more-${stamp}`,
        content: {
          title: moreTitle(rest.length, tr),
          body: codes,
          data: { kind: 'section-watch', signIn: false } satisfies SectionWatchData,
          sound: 'default',
        },
        trigger: { channelId: CHANNEL_ID },
      }),
    );
  }
}

/** The portal signed the student out: the watch waits until they sign in again. */
export async function notifyWatchSignedOut(): Promise<void> {
  if (!enabled) return;
  await ensureChannel();
  await safely(() =>
    Notifications.scheduleNotificationAsync({
      identifier: 'section-watch-signin',
      content: {
        title: tr('توقفت متابعة الشعب', 'Section watch paused'),
        body: tr(
          'انتهت جلستك في بوابة الطالب. سجّل دخولك مرة أخرى لنواصل متابعة الشعب.',
          'Your student portal session ended. Sign in again so we can keep watching your sections.',
        ),
        data: { kind: 'section-watch', signIn: true } satisfies SectionWatchData,
        sound: false,
      },
      trigger: { channelId: CHANNEL_ID },
    }),
  );
}

/** Removes the "sign in again" notification once the watch is running again. */
export function clearSignedOutNotice(): void {
  void safely(() => Notifications.dismissNotificationAsync('section-watch-signin'));
}

/* ── Live status, for the bell and the line under the course list ── */

export type WatchState =
  /** Nothing watched, or not checked yet */
  | 'idle'
  | 'checking'
  /** The last check read the page */
  | 'ok'
  /** The portal wants the student to sign in again */
  | 'signedOut'
  /** The last check failed (no network, the page didn't load); tried again next time */
  | 'failed';

export interface WatchStatus {
  state: WatchState;
  /** When the page was last read (ms) */
  lastRead?: number;
}

let status: WatchStatus = { state: 'idle' };
const listeners = new Set<() => void>();

export function setWatchStatus(next: WatchStatus): void {
  if (next.state === status.state && next.lastRead === status.lastRead) return;
  status = next;
  for (const l of listeners) l();
}

export const getWatchStatus = (): WatchStatus => status;

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useWatchStatus = (): WatchStatus => useSyncExternalStore(subscribe, getWatchStatus, getWatchStatus);

/** Asks the watcher to read the page now (after the student signed in, or tapped "check now"). */
let checkNow: (() => void) | null = null;
export const setCheckNow = (fn: (() => void) | null) => {
  checkNow = fn;
};
export const requestCheck = () => checkNow?.();
