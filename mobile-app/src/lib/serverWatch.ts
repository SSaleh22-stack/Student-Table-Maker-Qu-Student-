/**
 * The section watch on the server (section-watch-worker/): keeps checking the watched courses and
 * sections while the app is closed, and sends a push notification for the changes the student chose.
 *
 * The app keeps no password. After a check in the app reads the offered courses page (the student
 * is signed in), it hands the server that portal session: the stu-gate cookies the app's web views
 * hold (modules/portal-session). The server keeps it encrypted, renews it with each check, and drops
 * it when the portal ends it or the student stops watching.
 *
 * - Asked once, with an explanation (askServerConsent), before anything is sent.
 * - The phone is known to the server by a random id kept in the secure store, never by the student.
 * - Only phones on the server's allow-list are served for now ("not allowed": the app keeps the
 *   in-app watch and doesn't ask again for a day).
 * - Needs a build with the portal-session module and remote notifications; elsewhere (web, Expo Go,
 *   older builds) only the in-app watch runs.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { getLang, tr } from '@/lib/i18n';
import { prepareSectionAlerts, requestCheck } from '@/lib/sectionAlerts';
import type { Watch } from '@/lib/sectionWatch';

import { canReadPortalSession, readPortalCookies } from '../../modules/portal-session';

export const SECTION_WATCH_URL = 'https://qu-student-section-watch.qasd-trips.workers.dev';

/** The address the portal session is read for (stu-gate's pages all sit under /qu/). */
const PORTAL_COOKIE_URL = 'https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces';

const DEVICE_KEY = 'qu-student.section-watch.device';
const CONSENT_KEY = 'qu-student:section-watch-consent';
const NOT_ALLOWED_KEY = 'qu-student:section-watch-not-allowed';
/** Set while the server holds something for this phone, so "stop" is only sent when needed. */
const REGISTERED_KEY = 'qu-student:section-watch-registered';
const NOT_ALLOWED_RETRY_MS = 24 * 3600_000;
/** The session is sent at most this often (the server checks at once when it gets one). */
const SESSION_GAP_MS = 60_000;
const TIMEOUT_MS = 30_000;

export type ServerState =
  /** Not in use: unsupported build, no consent, nothing watched */
  | 'off'
  /** This phone isn't on the server's list yet */
  | 'notAllowed'
  /** Registered, no session yet (waiting for a check in the app) */
  | 'idle'
  /** The server read the page with the session */
  | 'ok'
  /** The portal ended the session: sign in again in the app */
  | 'signedOut'
  /** The server's last check failed (portal down); it tries again */
  | 'failed'
  /** An hour without reaching the portal: the server stopped and dropped the session; sign in to reconnect */
  | 'lost'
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

/** The server is watching with a working session, so the in-app watch leaves the notifications to it. */
export const serverIsWatching = (): boolean => status.state === 'ok';

/** This build can take part (native module present, not web). */
export const serverWatchSupported = (): boolean => Platform.OS !== 'web' && canReadPortalSession();

/* ── Device id and push token ── */

let deviceId: Promise<string> | null = null;
const getDeviceId = (): Promise<string> => {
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
const getPushToken = async (): Promise<string | null> => {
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

type Reply = { ok: true; state?: ServerState; lastRead?: number | null } | { ok: false; error: string };

async function call(path: string, body: object): Promise<Reply> {
  const id = await getDeviceId();
  try {
    const res = await fetch(`${SECTION_WATCH_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${id}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => null)) as Reply | null;
    if (data && typeof data === 'object' && 'ok' in data) {
      if (!data.ok && (data as { device?: string }).device) {
        // The id to put on the server's allow-list (README.md); seen in the dev server log.
        console.log('[section watch] device not allowed:', (data as { device?: string }).device);
      }
      return data;
    }
    return { ok: false, error: `http-${res.status}` };
  } catch {
    return { ok: false, error: 'network' };
  }
}

const SERVER_STATES = new Set<ServerState>(['idle', 'ok', 'signedOut', 'failed', 'lost']);

const apply = async (r: Reply) => {
  if (r.ok) {
    const state = r.state && SERVER_STATES.has(r.state) ? r.state : 'idle';
    setStatus({ state, lastRead: r.lastRead ?? undefined });
    return;
  }
  if (r.error === 'not-allowed') {
    await AsyncStorage.setItem(NOT_ALLOWED_KEY, String(Date.now())).catch(() => {});
    setStatus({ state: 'notAllowed' });
    return;
  }
  setStatus({ state: 'unreachable', lastRead: status.lastRead });
};

const consentGiven = async () => (await AsyncStorage.getItem(CONSENT_KEY).catch(() => null)) === 'yes';

/** Recently told "not allowed": don't ask the server (or the student) again for a while. */
const recentlyRefused = async () => {
  const at = Number(await AsyncStorage.getItem(NOT_ALLOWED_KEY).catch(() => null));
  return Number.isFinite(at) && at > 0 && Date.now() - at < NOT_ALLOWED_RETRY_MS;
};

/**
 * Whether this phone may use the server watch: asks the server without sending anything but the
 * device id. Used before showing the consent question, so a phone not on the list never sees it.
 * Only called when the student taps something, so it always asks (a phone added to the list since
 * the last refusal works at once), and a yes ends the wait the automatic calls keep after a refusal.
 */
export async function serverWatchAvailable(): Promise<boolean> {
  if (!serverWatchSupported()) return false;
  const r = await call('/v1/status', {});
  if (!r.ok) {
    await apply(r);
    return false;
  }
  await AsyncStorage.removeItem(NOT_ALLOWED_KEY).catch(() => {});
  return true;
}

/**
 * The one-time question before the portal session ever leaves the phone. Resolves to the answer;
 * "not now" is remembered too, so it is asked once (the status line can ask again).
 */
export function askServerConsent(): Promise<boolean> {
  return new Promise((resolve) => {
    const answer = (yes: boolean) => {
      // A yes (again) means the server has no session yet: the next read in the app sends one at once.
      if (yes) lastSession = 0;
      void AsyncStorage.setItem(CONSENT_KEY, yes ? 'yes' : 'no').catch(() => {});
      resolve(yes);
    };
    appAlert(
      tr('المتابعة والتطبيق مغلق', 'Watch while the app is closed'),
      tr(
        'لنخبرك بتغيّر الشعب التي تتابعها حتى والتطبيق مغلق، يرسل التطبيق جلسة دخولك في بوابة الطالب (وليس كلمة المرور) إلى خادم QU Student، فيتحقق من المقررات المطروحة كل 5 دقائق. تُحفظ الجلسة مشفّرة، وتُحذف عندما توقف المتابعة أو تنتهي الجلسة.',
        'To tell you about the sections you follow even while the app is closed, the app sends your student portal session (not your password) to the QU Student server, which checks the offered courses every 5 minutes. The session is stored encrypted, and deleted when you stop watching or the session ends.',
      ),
      [
        { text: tr('ليس الآن', 'Not now'), style: 'cancel', onPress: () => answer(false) },
        { text: tr('السماح', 'Allow'), onPress: () => answer(true) },
      ],
      { cancelable: false },
    );
  });
}

/** Whether the student has answered the question (either way). */
export const consentAsked = async () => (await AsyncStorage.getItem(CONSENT_KEY).catch(() => null)) !== null;

/** When the session was last handed over (at most every SESSION_GAP_MS while connected). */
let lastSession = 0;
let syncing: Promise<void> = Promise.resolve();

/**
 * Tells the server what is watched (courses, sections, and the changes chosen) and, with `withSession` (right after the app read the
 * page, so the student is signed in), hands it the current portal session. Without consent, on an
 * unsupported build or a phone not on the list, it does nothing. Never throws; calls run in order.
 */
export function syncServerWatch(watches: readonly Watch[], { withSession }: { withSession: boolean }): Promise<void> {
  const run = async () => {
    if (!serverWatchSupported()) {
      setStatus({ state: 'off' });
      return;
    }
    if (!(await consentGiven())) {
      // Disconnected while the server couldn't be reached: finish deleting what it keeps.
      if (await AsyncStorage.getItem(REGISTERED_KEY).catch(() => null)) {
        if ((await call('/v1/stop', {})).ok) await AsyncStorage.removeItem(REGISTERED_KEY).catch(() => {});
      }
      setStatus({ state: 'off' });
      return;
    }
    if (watches.length === 0) {
      if (await AsyncStorage.getItem(REGISTERED_KEY).catch(() => null)) {
        const r = await call('/v1/stop', {});
        if (r.ok) await AsyncStorage.removeItem(REGISTERED_KEY).catch(() => {});
      }
      setStatus({ state: 'off' });
      return;
    }
    if (await recentlyRefused()) {
      setStatus({ state: 'notAllowed' });
      return;
    }
    const token = await getPushToken();
    if (!token) {
      setStatus({ state: 'unreachable' });
      return;
    }
    await prepareSectionAlerts();
    let cookies: string | undefined;
    if (withSession && Date.now() - lastSession >= SESSION_GAP_MS) {
      const c = await readPortalCookies(PORTAL_COOKIE_URL);
      if (c) {
        cookies = c;
        lastSession = Date.now();
      }
    }
    const r = await call('/v1/watch', { watches, pushToken: token, lang: getLang(), ...(cookies ? { cookies } : {}) });
    if (r.ok) await AsyncStorage.setItem(REGISTERED_KEY, '1').catch(() => {});
    await apply(r);
  };
  syncing = syncing.then(run, run).catch(() => {});
  return syncing;
}

/** Reads the server's state (when the app comes back), without sending the session. */
export function refreshServerStatus(): Promise<void> {
  const run = async () => {
    if (!serverWatchSupported() || !(await consentGiven()) || (await recentlyRefused())) return;
    await apply(await call('/v1/status', {}));
  };
  syncing = syncing.then(run, run).catch(() => {});
  return syncing;
}

/** Stops the server watch and deletes what it kept (the student turned the question to "no"). */
export async function stopServerWatch(): Promise<void> {
  lastSession = 0;
  await AsyncStorage.setItem(CONSENT_KEY, 'no').catch(() => {});
  if (serverWatchSupported() && (await call('/v1/stop', {})).ok) await AsyncStorage.removeItem(REGISTERED_KEY).catch(() => {});
  setStatus({ state: 'off' });
}

/** Turns the server watch on, after the one-time question (the status line, the timetable options). */
export async function connectServerWatch(): Promise<void> {
  if (!(await serverWatchAvailable())) {
    appAlert(
      tr('غير متاحة بعد', 'Not available yet'),
      tr('المتابعة والتطبيق مغلق غير متاحة لجهازك بعد. نواصل التحقق والتطبيق مفتوح.', "Watching while the app is closed isn't available on your phone yet. We keep checking while the app is open."),
      [{ text: tr('حسناً', 'OK') }],
    );
    return;
  }
  if (await askServerConsent()) requestCheck();
}

/**
 * Asks, then deletes the portal session and everything else the server keeps for this phone. The
 * bells stay, and the app still checks while it is open.
 */
export function disconnectServerWatch(): void {
  appAlert(
    tr('قطع الاتصال؟', 'Disconnect?'),
    tr(
      'نحذف جلستك في البوابة من خادم QU Student ونتوقف عن التحقق والتطبيق مغلق. تبقى الأجراس، ونواصل التحقق والتطبيق مفتوح. يمكنك إعادة الاتصال في أي وقت.',
      'We delete your portal session from the QU Student server and stop checking while the app is closed. Your bells stay, and we keep checking while the app is open. You can reconnect anytime.',
    ),
    [
      { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
      { text: tr('قطع الاتصال', 'Disconnect'), style: 'destructive', onPress: () => void stopServerWatch() },
    ],
  );
}
