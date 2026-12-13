/**
 * Which public page the section watch reads (lib/sectionWatch.ts WatchSource): QU's offered courses
 * of one campus, degree and major, for a term. Kept on the phone and sent to the server watch.
 *
 * - The no-sign-in import at QU sets it: its pick and its term (components/GuestImport.tsx).
 * - A sign-in import at QU keeps the major and watches the latest term: the signed-in page is the
 *   registration term's, and the app doesn't know the student's major from it.
 * - With no source yet, turning on a bell first asks for the campus, degree and major
 *   (app/watch-major.tsx), and the latest term is watched.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { cleanSource, type WatchSource } from '@/lib/sectionWatch';

const KEY = 'qu-student:section-watch-source';

let source: WatchSource | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

/** Reads the saved source once (at app start); later calls return the same answer. */
let loading: Promise<WatchSource | null> | null = null;
export function loadWatchSource(): Promise<WatchSource | null> {
  loading ??= AsyncStorage.getItem(KEY)
    .then((raw) => cleanSource(raw ? JSON.parse(raw) : null))
    .catch(() => null)
    .then((s) => {
      // A source set while this was reading wins.
      if (!loaded) {
        source = s;
        loaded = true;
        emit();
      }
      return source;
    });
  return loading;
}

export const getWatchSource = (): WatchSource | null => source;
export const watchSourceLoaded = (): boolean => loaded;

export function setWatchSource(next: WatchSource | null): void {
  source = next ? cleanSource(next) : null;
  loaded = true;
  emit();
  void (source ? AsyncStorage.setItem(KEY, JSON.stringify(source)) : AsyncStorage.removeItem(KEY)).catch(() => {});
}

/** After a sign-in import at QU: the same major, the latest term (nothing to do without a source). */
export function watchLatestTerm(): void {
  if (!source || source.term === '') return;
  const { termLabel: _old, ...rest } = source;
  setWatchSource({ ...rest, term: '' });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useWatchSource = (): WatchSource | null => useSyncExternalStore(subscribe, getWatchSource, getWatchSource);
