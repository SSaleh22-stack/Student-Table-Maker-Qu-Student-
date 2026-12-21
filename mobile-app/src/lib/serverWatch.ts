/**
 * The section watch on the server (section-watch-worker/): keeps reading the student's public page
 * (QU's offered courses for their campus, degree, major and term: lib/watchSource.ts) while the app
 * is closed, and sends a push notification for the changes the student chose.
 *
 * Nothing that signs the student in ever leaves the phone: the server gets the watches, the page,
 * the push token, the language, and a random id the app makes for the phone (kept in the secure
 * store). Every phone is served. Needs remote notifications (a store build); elsewhere (web, Expo Go)
 * only the in-app watch runs.
 *
 * The app reads the page too while it is open (components/SectionWatcher.tsx). Each change is told
 * once: the server's replies list what it pushed lately (serverSent), and the app tells the server
 * what it told the student itself (tellServer), by the change's key (lib/sectionWatch.ts changeKey).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { getLang } from '@/lib/i18n';
import { prepareSectionAlerts } from '@/lib/sectionAlerts';
import { cleanTold, type Told, type Watch, type WatchSource } from '@/lib/sectionWatch';

/** EXPO_PUBLIC_SECTION_WATCH_URL points a development build at a local `wrangler dev` instead. */
export const SECTION_WATCH_URL = process.env.EXPO_PUBLIC_SECTION_WATCH_URL || 'https://qu-student-section-watch.qasd-trips.workers.dev';

const DEVICE_KEY = 'qu-student.section-watch.device';
/** Set while the server holds something for this phone, so "stop" is only sent when needed. */
const REGISTERED_KEY = 'qu-student:section-watch-registered';
/** Left from the watch that read the signed-in page (a consent question, an allow-list): removed once. */
const OLD_KEYS = ['qu-student:section-watch-consent', 'qu-student:section-watch-not-allowed'];
const TIMEOUT_MS = 30_000;

export type ServerState =
  /** Not in use: no push on this build, nothing watched, or no page to read yet */
  | 'off'
  /** Registered, not read yet */
  | 'idle'
  /** The server read the page */
  | 'ok'
  /** The server's last read failed (QU down); it tries again */
  | 'failed'
  /** The server couldn't be reached */
  | 'unreachable';

export interface ServerStatus {
  state: ServerState;
  lastRead?: number;
}

let status: ServerStatus = { state: 'off' };
const listeners = new Set<() => void>();
const setStatus = (next: ServerStatus) => {
  if (next.state === status.state && next.lastRead === status.lastRead) return;
  status = next;
  for (const l of listeners) l();
};
export const getServerStatus = (): ServerStatus => status;
export const useServerStatus = (): ServerStatus =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    getServerStatus,
    getServerStatus,
  );

/** What the server pushed lately (from its last reply), so the in-app watch doesn't tell it again. */
let sent: Told[] = [];
export const serverSent = (): readonly Told[] => sent;

/* ── Device id and push token ── */

let deviceId: Promise<string> | null = null;
export const getDeviceId = (): Promise<string> => {
  deviceId ??= (async () => {
    const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
    const saved = await SecureStore.getItemAsync(DEVICE_KEY, opts);
    if (saved && /^[0-9a-f]{64}$/.test(saved)) return saved;
    const bytes = Crypto.getRandomBytes(32);
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    await SecureStore.setItemAsync(DEVICE_KEY, id, opts);
    return id;
  })().catch((e) => {
    deviceId = null;
    throw e;
  });
  return deviceId;
};

let pushToken: string | null = null;
export const getPushToken = async (): Promise<string | null> => {
  if (pushToken) return pushToken;
  try {
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
    const t = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    pushToken = t.data;
    return pushToken;
  } catch {
    return null;
  }
};

/* ── Talking to the server ── */

type Reply = { ok: true; state?: ServerState; lastRead?: number | null; sent?: unknown } | { ok: false; error: string };

async function call(path: string, body: object): Promise<Reply> {
  try {
    const id = await getDeviceId();
    const res = await fetch(`${SECTION_WATCH_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${id}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => null)) as Reply | null;
    if (data && typeof data === 'object' && 'ok' in data) return data;
    return { ok: false, error: `http-${res.status}` };
  } catch {
    return { ok: false, error: 'network' };
  }
}

const SERVER_STATES = new Set<ServerState>(['idle', 'ok', 'failed']);

const apply = (r: Reply) => {
  if (r.ok) {
    const state = r.state && SERVER_STATES.has(r.state) ? r.state : 'idle';
    setStatus({ state, lastRead: r.lastRead ?? undefined });
    if ('sent' in r) sent = cleanTold(r.sent, Date.now());
    return;
  }
  setStatus({ state: 'unreachable', lastRead: status.lastRead });
};

let syncing: Promise<void> = Promise.resolve();
let oldKeysGone = false;

/**
 * Tells the server what is watched (courses, sections, and the changes chosen) and which page to
 * read. With nothing watched, or no page yet, it deletes what the server keeps. Never throws; calls
 * run in order.
 */
export function syncServerWatch(watches: readonly Watch[], source: WatchSource | null): Promise<void> {
  const run = async () => {
    if (!oldKeysGone) {
      oldKeysGone = true;
      await AsyncStorage.multiRemove(OLD_KEYS).catch(() => {});
    }
    if (Platform.OS === 'web') return;
    if (watches.length === 0 || !source) {
      if (await AsyncStorage.getItem(REGISTERED_KEY).catch(() => null)) {
        if ((await call('/v1/stop', {})).ok) await AsyncStorage.removeItem(REGISTERED_KEY).catch(() => {});
      }
      sent = [];
      setStatus({ state: 'off' });
      return;
    }
    const token = await getPushToken();
    if (!token) {
      // No push on this build (Expo Go): the in-app watch carries on alone.
      setStatus({ state: 'off' });
      return;
    }
    await prepareSectionAlerts();
    const r = await call('/v1/watch', { watches, source, pushToken: token, lang: getLang() });
    if (r.ok) await AsyncStorage.setItem(REGISTERED_KEY, '1').catch(() => {});
    apply(r);
  };
  syncing = syncing.then(run, run).catch(() => {});
  return syncing;
}

/** At most this many changes per /v1/told. */
const MAX_TOLD_KEYS = 20;

/**
 * Tells the server the changes the app told the student itself (it read the page while open), so it
 * doesn't push them too. Only when the server holds something for this phone. Never throws.
 */
export function tellServer(keys: readonly string[]): Promise<void> {
  const run = async () => {
    if (Platform.OS === 'web' || keys.length === 0 || !(await AsyncStorage.getItem(REGISTERED_KEY).catch(() => null))) return;
    await call('/v1/told', { keys: keys.slice(0, MAX_TOLD_KEYS) });
  };
  syncing = syncing.then(run, run).catch(() => {});
  return syncing;
}

/** Reads the server's state and what it pushed lately (when the app comes back, and before the in-app watch tells a change). */
export function refreshServerStatus(): Promise<void> {
  const run = async () => {
    if (Platform.OS === 'web' || !(await AsyncStorage.getItem(REGISTERED_KEY).catch(() => null))) return;
    apply(await call('/v1/status', {}));
  };
  syncing = syncing.then(run, run).catch(() => {});
  return syncing;
}
