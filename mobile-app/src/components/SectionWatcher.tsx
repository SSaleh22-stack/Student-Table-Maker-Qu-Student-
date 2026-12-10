/**
 * The section watch: while the student watches a course or a section (the bells on the course list)
 * and the app is open, the offered courses page is read again every WATCH_INTERVAL_MS in a hidden web
 * view, with the portal session the import screen signed in to (web views share their cookies). The
 * changes the student chose (a section opened, closed, was added or removed, or changed) get a
 * notification (lib/sectionAlerts.ts), and the saved sections take the page's open / closed state.
 *
 * Each read is compared with the one before (kept in storage, see readBase), so a change is told
 * once; a course watched since then is compared with the imported sections.
 *
 * The app keeps no password, so the watch only lasts as long as the portal session. Reading the page
 * every few minutes keeps that session alive while the app is open; once the portal asks to sign in
 * again, the watch says so (and sends one notification if it had been working), and starts again by
 * itself after the student signs in on the import screen.
 *
 * The web view is mounted only for one check, then removed. Mounted once in the root layout; renders
 * nothing on web.
 */
import { usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import RNWebView, { type WebViewProps } from 'react-native-webview';

import {
  clearSignedOutNotice,
  getWatchStatus,
  notifySectionChanges,
  notifyWatchSignedOut,
  setCheckNow,
  setWatchStatus,
  type WatchStatus,
} from '@/lib/sectionAlerts';
import {
  allowImportFrame,
  EXTRACT_SCRIPT,
  isLoginPage,
  isMyQuPage,
  isPortalUrl,
  OFFERED_COURSES_URL,
  parsePortalMessage,
  SCAN_SCRIPT,
} from '@/lib/portal/portal';
import { displayCode } from '@/lib/courseCode';
import { CHECK_TIMEOUT_MS, findChanges, WATCH_INTERVAL_MS, watchedCodes, type Watch } from '@/lib/sectionWatch';
import { refreshServerStatus, serverIsWatching, syncServerWatch } from '@/lib/serverWatch';
import type { Course } from '@/lib/types';
import { httpsUpgrade } from '@/lib/webNav';
import { useAppData } from '@/store/AppData';

interface WebViewInstance {
  injectJavaScript: (script: string) => void;
}

// Same alias as WebFrame: the library's default generic turns its props into `never` under TypeScript 6.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewInstance> }>;

/** A page that shows no sections this long after its last change has nothing more to show. */
const SETTLE_MS = 10_000;

/** The sections of the watched courses as the last read found them. */
const BASE_KEY = 'qu-student:section-watch-base';

const readBase = async (): Promise<Course[] | null> => {
  try {
    const raw = await AsyncStorage.getItem(BASE_KEY);
    const v: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(v) ? (v as Course[]) : null;
  } catch {
    return null;
  }
};

/**
 * What a new read is compared with: the last read, for the courses it had; the imported sections for
 * a course watched since (so a section that opened since the import is still news).
 */
function previousRead(base: readonly Course[] | null, saved: readonly Course[], watches: readonly Watch[]): Course[] {
  const codes = new Set(watchedCodes(watches).map(displayCode));
  const inBase = new Set((base ?? []).map((c) => displayCode(c.code)));
  return [
    ...(base ?? []).filter((c) => codes.has(displayCode(c.code))),
    ...saved.filter((c) => codes.has(displayCode(c.code)) && !inBase.has(displayCode(c.code))),
  ];
}

/** Screens with their own portal page: the watch waits until the student leaves them. */
const BUSY_PATHS = new Set(['/import', '/reviews']);

export function SectionWatcher() {
  if (Platform.OS === 'web') return null;
  return <Watching />;
}

type Outcome = { kind: 'courses'; courses: Course[] } | { kind: 'signedOut' } | { kind: 'failed' };

function Watching() {
  const { ready, watches, courses, applyStatuses } = useAppData();
  const pathname = usePathname();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  /** Bumped for each check; the web view is shown while it is set. */
  const [check, setCheck] = useState<number | null>(null);
  /** When the last check started (ms); the next one is due WATCH_INTERVAL_MS later. */
  const [lastStart, setLastStart] = useState(0);
  /** A check was asked for while the watch couldn't run; it runs as soon as it can. */
  const pending = useRef(false);

  const latest = useRef({ courses, watches });
  useEffect(() => {
    latest.current = { courses, watches };
  });

  /** One check's progress, reset when it starts. */
  const run = useRef<{
    extracted: boolean;
    done: boolean;
    lastScan: { url: string; signedIn: boolean } | null;
    /** The status before this check, put back if it is cut short */
    before: WatchStatus;
  }>({ extracted: false, done: false, lastScan: null, before: { state: 'idle' } });
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const web = useRef<WebViewInstance>(null);

  const busy = BUSY_PATHS.has(pathname);
  const active = ready && watches.length > 0 && foreground && !busy;

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      setForeground(s === 'active');
      // Back in the app: what the server found meanwhile (signed out, last read).
      if (s === 'active' && latest.current.watches.length) void refreshServerStatus();
    });
    return () => sub.remove();
  }, []);

  // The watches changed (or the app started): tell the server. The session goes with the next
  // successful read in the app.
  const watchesKey = JSON.stringify(watches);
  useEffect(() => {
    if (!ready) return;
    void syncServerWatch(JSON.parse(watchesKey) as Watch[], { withSession: false });
  }, [ready, watchesKey]);

  const start = useCallback(() => {
    const before = getWatchStatus();
    run.current = { extracted: false, done: false, lastScan: null, before };
    setLastStart(Date.now());
    setCheck((n) => (n ?? 0) + 1);
    if (before.state !== 'signedOut') setWatchStatus({ ...before, state: 'checking' });
  }, []);

  const finish = useCallback(
    (outcome: Outcome) => {
      if (run.current.done) return;
      run.current.done = true;
      clearTimeout(settle.current);
      setCheck(null);
      const before = run.current.before;
      if (outcome.kind === 'courses') {
        const { courses: saved, watches } = latest.current;
        const read = outcome.courses;
        void (async () => {
          const changes = findChanges(previousRead(await readBase(), saved, watches), read, watches);
          // The server watch sends the same news as a push: one notification is enough.
          if (changes.length && !serverIsWatching()) void notifySectionChanges(changes);
          const codes = new Set(watchedCodes(watches).map(displayCode));
          await AsyncStorage.setItem(BASE_KEY, JSON.stringify(read.filter((c) => codes.has(displayCode(c.code))))).catch(() => {});
        })();
        applyStatuses(read);
        if (before.state === 'signedOut') clearSignedOutNotice();
        setWatchStatus({ state: 'ok', lastRead: Date.now() });
        // Signed in right now: hand the server the fresh session, so it can go on while the app is closed.
        void syncServerWatch(watches, { withSession: true });
      } else if (outcome.kind === 'signedOut') {
        // Only a session that ended while the watch was working is worth a notification; at app
        // start the line under the course list says it.
        if (before.lastRead && before.state !== 'signedOut' && !serverIsWatching()) void notifyWatchSignedOut();
        setWatchStatus({ state: 'signedOut', lastRead: before.lastRead });
      } else {
        setWatchStatus({ state: before.state === 'signedOut' ? 'signedOut' : 'failed', lastRead: before.lastRead });
      }
    },
    [applyStatuses],
  );

  // "Check now" from the screens, and the first check after a course is watched.
  useEffect(() => {
    setCheckNow(() => {
      pending.current = true;
      if (active && check === null) {
        pending.current = false;
        start();
      }
    });
    return () => setCheckNow(null);
  }, [active, check, start]);

  // Leaving the import screen: the student may have just signed in, so look again at once.
  // (Before the effect below, which reads `pending` in the same render.)
  const prevPath = useRef(pathname);
  useEffect(() => {
    if (BUSY_PATHS.has(prevPath.current) && !busy) pending.current = true;
    prevPath.current = pathname;
  }, [pathname, busy]);

  // The next check: due WATCH_INTERVAL_MS after the last one started, or now when one was asked for.
  useEffect(() => {
    if (!active || check !== null) return;
    if (pending.current) {
      pending.current = false;
      start();
      return;
    }
    const wait = Math.max(0, lastStart + WATCH_INTERVAL_MS - Date.now());
    const timer = setTimeout(start, wait);
    return () => clearTimeout(timer);
  }, [active, check, lastStart, start]);

  // Nothing watched any more: back to idle.
  useEffect(() => {
    if (ready && watches.length === 0) {
      setWatchStatus({ state: 'idle' });
      clearSignedOutNotice();
      void AsyncStorage.removeItem(BASE_KEY).catch(() => {});
    }
  }, [ready, watches.length]);

  // A check that never ends (no network, a page that hangs) fails after CHECK_TIMEOUT_MS. A check cut
  // short (the app went to the background, a portal screen opened) is dropped and runs again later.
  useEffect(() => {
    if (check === null || !active) return;
    const timer = setTimeout(() => finish(conclude(run.current.lastScan)), CHECK_TIMEOUT_MS);
    return () => {
      clearTimeout(timer);
      if (run.current.done) return;
      run.current.done = true;
      clearTimeout(settle.current);
      setCheck(null);
      setWatchStatus(run.current.before);
      // Cut short, not done: run it again as soon as the watch can.
      pending.current = true;
    };
  }, [check, active, finish]);

  const onMessage = (data: string) => {
    const msg = parsePortalMessage(data);
    if (!msg || run.current.done) return;
    if (msg.type === 'scan') {
      run.current.lastScan = { url: msg.url, signedIn: msg.signedIn };
      clearTimeout(settle.current);
      if (msg.count > 0 && isPortalUrl(msg.url)) {
        if (!run.current.extracted) {
          run.current.extracted = true;
          web.current?.injectJavaScript(EXTRACT_SCRIPT);
        }
        return;
      }
      // Redirects and the portal's own loading pass through pages with nothing on them: decide only
      // once the page has stopped changing for a while.
      settle.current = setTimeout(() => finish(conclude(run.current.lastScan)), SETTLE_MS);
      return;
    }
    if (msg.type === 'courses') finish(msg.courses.length > 0 ? { kind: 'courses', courses: msg.courses } : { kind: 'failed' });
    else if (msg.type === 'error') finish({ kind: 'failed' });
  };


  if (check === null) return null;
  return (
    <View style={styles.hidden} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
        key={check}
        ref={web}
        source={{ uri: OFFERED_COURSES_URL }}
        style={styles.web}
        // The library opens any address outside this list in the phone's browser before
        // onShouldStartLoadWithRequest runs, and the portal redirects through plain http (an
        // expired session goes http://stu-gate…/home.faces → MyQU), so http must pass here too.
        originWhitelist={['https://*', 'http://*']}
        injectedJavaScript={SCAN_SCRIPT}
        onMessage={(e) => onMessage(e.nativeEvent.data)}
        // Only the university's own pages, and nothing ever opens outside the app from here.
        onShouldStartLoadWithRequest={(req) => {
          if (req.isTopFrame === false || allowImportFrame(req.url)) return true;
          // An allowed page reached over plain http (a redirect) loads over https, in place.
          const secure = httpsUpgrade(req.url, allowImportFrame);
          if (secure) web.current?.injectJavaScript(`window.location.replace(${JSON.stringify(secure)}); true;`);
          return false;
        }}
        onError={() => finish({ kind: 'failed' })}
        onHttpError={(e) => {
          if (e.nativeEvent.statusCode >= 500) finish({ kind: 'failed' });
        }}
        onContentProcessDidTerminate={() => finish({ kind: 'failed' })}
        onRenderProcessGone={() => finish({ kind: 'failed' })}
        sharedCookiesEnabled
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        mediaPlaybackRequiresUserAction
      />
    </View>
  );
}

/** What a page that showed no sections means: a sign-in page, or a check that didn't work. */
function conclude(scan: { url: string; signedIn: boolean } | null): Outcome {
  if (!scan) return { kind: 'failed' };
  if (isLoginPage(scan.url) || isMyQuPage(scan.url) || (isPortalUrl(scan.url) && !scan.signedIn)) return { kind: 'signedOut' };
  return { kind: 'failed' };
}

const styles = StyleSheet.create({
  // Kept in the window (a web view off screen may be paused) but never seen or touched.
  hidden: { position: 'absolute', left: 0, bottom: 0, width: 2, height: 2, opacity: 0, overflow: 'hidden' },
  web: { width: 320, height: 640 },
});
