/**
 * The notifications of the section watch (lib/sectionWatch.ts), and its live status for the screens.
 *
 * "فُتحت شعبة في CS 101" (or closed, new, removed, changed): a change the student asked to hear
 * about, on a watched course or section. A tap opens the timetable. The watch reads QU's public page
 * (no sign-in), so there is no "sign in again" notice any more.
 *
 * Local notifications only (expo-notifications); every function is a no-op on web and never throws.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { displayCode } from '@/lib/courseCode';
import { activityLabel, formatMeetingLines } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { changeNote, changeTitle, moreTitle, splitShown, type Change } from '@/lib/sectionWatch';
import type { Course } from '@/lib/types';

const CHANNEL_ID = 'sections';
const enabled = Platform.OS !== 'web';

/** What a section-watch notification carries, read back when it is tapped (lib/reminders.ts). */
export interface SectionWatchData {
  kind: 'section-watch';
  /** Only on notifications from before the watch read the public page: the import screen, to sign in */
  signIn?: boolean;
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
      name: tr('مراقبة الشعب', 'Section watch'),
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
          data: { kind: 'section-watch' } satisfies SectionWatchData,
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
          data: { kind: 'section-watch' } satisfies SectionWatchData,
          sound: 'default',
        },
        trigger: { channelId: CHANNEL_ID },
      }),
    );
  }
}

/* ── Live status, for the bell and the line under the course list ── */

export type WatchState =
  /** Nothing watched, or not checked yet */
  | 'idle'
  | 'checking'
  /** The last check read the page */
  | 'ok'
  /** No page to read yet: the student hasn't said which major (app/watch-major.tsx) */
  | 'noSource'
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

/** Asks the watcher to read the page now (a new bell, a new major, or "check now"). */
let checkNow: (() => void) | null = null;
export const setCheckNow = (fn: (() => void) | null) => {
  checkNow = fn;
};
export const requestCheck = () => checkNow?.();

/* ── The last read and the last change, for the watch page (app/watch.tsx) and the home card ── */

/** A tiny store the screens can follow. */
function store<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  const get = () => value;
  const subscribe = (l: () => void) => {
    subs.add(l);
    return () => {
      subs.delete(l);
    };
  };
  return {
    get,
    set: (next: T) => {
      value = next;
      for (const l of subs) l();
    },
    use: () => useSyncExternalStore(subscribe, get, get),
  };
}

/** The watched courses' sections as the last read found them (the page's open / closed counts). */
export interface WatchRead {
  sections: Course[];
  at: number;
}
const lastRead = store<WatchRead | null>(null);
export const setWatchRead = (next: WatchRead | null): void => lastRead.set(next);
export const useWatchRead = (): WatchRead | null => lastRead.use();

/** The last change the watch found ("فُتحت شعبة في CS 214"), kept across launches for the home card. */
export interface LastChange {
  title: string;
  at: number;
}
const LAST_CHANGE_KEY = 'qu-student:section-watch-last-change';
const lastChange = store<LastChange | null>(null);
let lastChangeLoaded = false;
export function loadLastChange(): void {
  if (lastChangeLoaded) return;
  lastChangeLoaded = true;
  void AsyncStorage.getItem(LAST_CHANGE_KEY)
    .then((raw) => {
      const v = raw ? (JSON.parse(raw) as Partial<LastChange>) : null;
      if (!lastChange.get() && v && typeof v.title === 'string' && typeof v.at === 'number') lastChange.set({ title: v.title, at: v.at });
    })
    .catch(() => {});
}
export function noteLastChange(change: Change): void {
  const next = { title: changeTitle(change, tr), at: Date.now() };
  lastChange.set(next);
  void AsyncStorage.setItem(LAST_CHANGE_KEY, JSON.stringify(next)).catch(() => {});
}
export function clearLastChange(): void {
  lastChange.set(null);
  void AsyncStorage.removeItem(LAST_CHANGE_KEY).catch(() => {});
}
export const useLastChange = (): LastChange | null => lastChange.use();
