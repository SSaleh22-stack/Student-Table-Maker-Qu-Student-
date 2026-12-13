/**
 * Which public page the section watch reads (lib/sectionWatch.ts WatchSource): QU's offered courses
 * of one campus, degree and major, for a term. Kept on the phone and sent to the server watch.
 *
 * Only the student sets it, on the watch page (app/watch.tsx: the university, then the five fields of
 * components/watch/WatchFields.tsx). Imports no longer change it: nothing is chosen for the student.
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

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useWatchSource = (): WatchSource | null => useSyncExternalStore(subscribe, getWatchSource, getWatchSource);
