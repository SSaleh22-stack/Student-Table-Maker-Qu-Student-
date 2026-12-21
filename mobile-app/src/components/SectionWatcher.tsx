/**
 * The section watch: while the student watches a course or a section (the bells on the course list)
 * and the app is open, QU's public «المقررات المطروحة» page for their major and term
 * (lib/watchSource.ts) is read again every WATCH_INTERVAL_MS, with no sign-in: the same page and
 * reader as the no-sign-in import (lib/portal/guest.ts). The changes the student chose (a section
 * opened, closed, was added or removed, or changed) get a notification (lib/sectionAlerts.ts), and
 * the saved sections take the page's open / closed state.
 *
 * Each read is compared with the one before (kept in storage with the major and term it was read
 * for, see readBase), so a change is told once. A read of another major or term is never compared
 * with it (section numbers repeat from one term to the next with another state): a course watched
 * since, or a new major or term, is compared with the imported sections instead.
 *
 * The server reads the page too, also while the app is closed (lib/serverWatch.ts), and pushes what
 * it finds. A change found here is told unless the server already pushed it since the read it was
 * found against; the server is then told, so it doesn't push it too. A change the server missed (its
 * push failed, or it started watching after the change, which this read compares from the import)
 * is told here, never dropped.
 *
 * Mounted once in the root layout; renders nothing.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { displayCode } from '@/lib/courseCode';
import { loadGuestCourses } from '@/lib/portal/guest';
import {
  clearLastChange,
  getWatchStatus,
  loadLastChange,
  noteLastChange,
  notifySectionChanges,
  setCheckNow,
  setWatchRead,
  setWatchStatus,
} from '@/lib/sectionAlerts';
import {
  changeKey,
  CHECK_TIMEOUT_MS,
  findChanges,
  sourceKey,
  toldSince,
  WATCH_INTERVAL_MS,
  watchedCodes,
  type Change,
  type Watch,
  type WatchSource,
} from '@/lib/sectionWatch';
import { refreshServerStatus, serverSent, syncServerWatch, tellServer } from '@/lib/serverWatch';
import type { Course } from '@/lib/types';
import { loadWatchSource, useWatchSource } from '@/lib/watchSource';
import { useAppData } from '@/store/AppData';

/** The sections of the watched courses as the last read found them, with the major and term read. */
const BASE_KEY = 'qu-student:section-watch-base';

interface Base {
  key: string;
  courses: Course[];
  /** When it was read (ms) */
  at?: number;
}

const readBase = async (): Promise<Base | null> => {
  try {
    const raw = await AsyncStorage.getItem(BASE_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Base>) : null;
    // Reads saved before the watch knew its page (a plain list) start afresh.
    return v && typeof v.key === 'string' && Array.isArray(v.courses) ? (v as Base) : null;
  } catch {
    return null;
  }
};

/**
 * What a new read is compared with: the last read of the same page and term, for the courses it had;
 * the imported sections for a course watched since (so a section that opened since the import is
 * still news), and for every course when the last read was of another page or term. `imported`: the
 * courses compared with the import, which holds only the student's own sections of them.
 */
function previousRead(
  base: Base | null,
  key: string,
  saved: readonly Course[],
  watches: readonly Watch[],
): { courses: Course[]; imported: Set<string> } {
  const codes = new Set(watchedCodes(watches).map(displayCode));
  const last = base?.key === key ? base.courses : [];
  const inBase = new Set(last.map((c) => displayCode(c.code)));
  const fromImport = saved.filter((c) => codes.has(displayCode(c.code)) && !inBase.has(displayCode(c.code)));
  return {
    courses: [...last.filter((c) => codes.has(displayCode(c.code))), ...fromImport],
    imported: new Set(fromImport.map((c) => displayCode(c.code))),
  };
}

/**
 * Tells the student the changes the server hasn't pushed since the read each was found against
 * (`since`: that read's time; 0 for the imported sections, whose time is unknown). What the server
 * pushed is asked for again first, as it reads the page on its own clock; what is told here, the
 * server is told, so it doesn't push it too.
 */
async function tellNews(changes: readonly Change[], since: (c: Change) => number): Promise<void> {
  await refreshServerStatus();
  const pushed = serverSent();
  const news = changes.filter((c) => !toldSince(pushed, changeKey(c), since(c)));
  if (news.length === 0) return;
  await notifySectionChanges(news);
  void tellServer(news.map(changeKey));
}

/** The page's sections for the source, or null when it couldn't be read (or showed none). */
async function readPage(source: WatchSource): Promise<{ courses: Course[]; term: string } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), CHECK_TIMEOUT_MS);
  });
  try {
    const r = await Promise.race([
      loadGuestCourses(
        { campus: source.campus, degree: source.degree, collegeId: source.collegeId, major: source.major, term: source.term },
        { campusLabel: source.campusLabel },
      ),
      timeout,
    ]);
    // A page that came back without sections (QU's answer cut short) tells nothing: keep the last read.
    return r && r.courses.length > 0 ? { courses: r.courses, term: r.term } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function SectionWatcher() {
  if (Platform.OS === 'web') return null;
  return <Watching />;
}

function Watching() {
  const { ready, watches, courses, applyStatuses } = useAppData();
  const source = useWatchSource();
  const [sourceReady, setSourceReady] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [checking, setChecking] = useState(false);
  /** When the last check started (ms); the next one is due WATCH_INTERVAL_MS later. */
  const [lastStart, setLastStart] = useState(0);
  /** A check was asked for while the watch couldn't run; it runs as soon as it can. */
  const pending = useRef(false);

  const latest = useRef({ courses, watches, source });
  useEffect(() => {
    latest.current = { courses, watches, source };
  });

  useEffect(() => {
    void loadWatchSource().then(() => setSourceReady(true));
    loadLastChange();
    // The last read, for the watch page's counts until the next one.
    void readBase().then((b) => b && setWatchRead({ sections: b.courses, at: b.at ?? 0 }));
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      setForeground(s === 'active');
      // Back in the app: what the server found meanwhile.
      if (s === 'active' && latest.current.watches.length) void refreshServerStatus();
    });
    return () => sub.remove();
  }, []);

  // The watches or the page changed (or the app started): tell the server.
  const syncKey = JSON.stringify([watches, source]);
  useEffect(() => {
    if (!ready || !sourceReady) return;
    const [w, s] = JSON.parse(syncKey) as [Watch[], WatchSource | null];
    void syncServerWatch(w, s);
  }, [ready, sourceReady, syncKey]);

  const active = ready && sourceReady && watches.length > 0 && foreground;

  const start = useCallback(() => {
    const { source: s } = latest.current;
    setLastStart(Date.now());
    if (!s) {
      setWatchStatus({ state: 'noSource' });
      return;
    }
    const before = getWatchStatus();
    setChecking(true);
    setWatchStatus({ state: 'checking', lastRead: before.lastRead });
    void (async () => {
      const read = await readPage(s);
      setChecking(false);
      // The page changed meanwhile (another major or term): this read is for the old one.
      if (sourceKey(latest.current.source ?? { campus: '', degree: '', collegeId: '', major: '', term: '' }) !== sourceKey(s)) {
        pending.current = true;
        setWatchStatus({ state: 'idle', lastRead: before.lastRead });
        return;
      }
      if (!read) {
        setWatchStatus({ state: 'failed', lastRead: before.lastRead });
        return;
      }
      const { courses: saved, watches: w } = latest.current;
      const key = sourceKey({ ...s, term: read.term });
      const last = await readBase();
      const prev = previousRead(last, key, saved, w);
      const changes = findChanges(prev.courses, read.courses, w, prev.imported);
      if (changes.length) {
        // A course compared with the import: the server can't have pushed it since (0: any time).
        const since = (c: Change) => (prev.imported.has(displayCode(c.section.code)) ? 0 : (last?.at ?? 0));
        void tellNews(changes, since);
        noteLastChange(changes[0]);
      }
      const codes = new Set(watchedCodes(w).map(displayCode));
      const base: Base = { key, courses: read.courses.filter((c) => codes.has(displayCode(c.code))), at: Date.now() };
      setWatchRead({ sections: base.courses, at: base.at! });
      await AsyncStorage.setItem(BASE_KEY, JSON.stringify(base)).catch(() => {});
      applyStatuses(read.courses);
      setWatchStatus({ state: 'ok', lastRead: Date.now() });
    })();
  }, [applyStatuses]);

  // "Check now" from the screens, and the first check after a course is watched.
  useEffect(() => {
    setCheckNow(() => {
      pending.current = true;
      if (active && !checking) {
        pending.current = false;
        start();
      }
    });
    return () => setCheckNow(null);
  }, [active, checking, start]);

  // The next check: due WATCH_INTERVAL_MS after the last one started, or now when one was asked for
  // (or the page changed).
  const sourceId = source ? sourceKey(source) : '';
  /** The page the last check was scheduled for: a new one is read at once. */
  const scheduledFor = useRef(sourceId);
  useEffect(() => {
    if (!active || checking) return;
    const moved = scheduledFor.current !== sourceId;
    scheduledFor.current = sourceId;
    if (pending.current || moved) {
      pending.current = false;
      start();
      return;
    }
    const wait = Math.max(0, lastStart + WATCH_INTERVAL_MS - Date.now());
    const timer = setTimeout(start, wait);
    return () => clearTimeout(timer);
  }, [active, checking, lastStart, start, sourceId]);

  // Nothing watched any more: back to idle.
  useEffect(() => {
    if (ready && watches.length === 0) {
      setWatchStatus({ state: 'idle' });
      setWatchRead(null);
      clearLastChange();
      void AsyncStorage.removeItem(BASE_KEY).catch(() => {});
    }
  }, [ready, watches.length]);

  return null;
}
