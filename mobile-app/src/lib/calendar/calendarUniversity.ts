/**
 * Whose academic calendar the app follows: the university or college the student picked on the
 * calendar screen (app/calendar.tsx). Picked once, then kept until they tap «تغيير».
 *
 * Until they pick one, the calendar screen asks (nothing is chosen for the student there), while the
 * things that read the calendar in the background (lecture alerts, after-lecture follow-ups, widgets,
 * the car screens) follow the university of the last import, or Qassim University.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { QU_ID, universityById } from '@/lib/portal/universities';

const KEY = 'qu-student:calendar-university';
/** The import's last university (components/UniversityPicker.tsx) */
const IMPORT_KEY = 'qu-student:import-university';

let chosen: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

const known = (id: string | null | undefined): string | null => (id && universityById(id) ? id : null);

/** Reads the saved choice once; later calls return the same answer. */
let loading: Promise<string | null> | null = null;
export function loadCalendarUniversity(): Promise<string | null> {
  loading ??= AsyncStorage.getItem(KEY)
    .then(known)
    .catch(() => null)
    .then((id) => {
      // A choice made while this was reading wins.
      if (!loaded) {
        chosen = id;
        loaded = true;
        emit();
      }
      return chosen;
    });
  return loading;
}

export function setCalendarUniversity(id: string): void {
  if (!known(id)) return;
  chosen = id;
  loaded = true;
  emit();
  void AsyncStorage.setItem(KEY, id).catch(() => {});
}

/** The picked university, null when none yet, undefined while the saved choice is being read. */
const snapshot = (): string | null | undefined => (loaded ? chosen : undefined);

const subscribe = (l: () => void) => {
  listeners.add(l);
  void loadCalendarUniversity();
  return () => {
    listeners.delete(l);
  };
};

export const useCalendarUniversity = (): string | null | undefined => useSyncExternalStore(subscribe, snapshot, snapshot);

/** The university the background readers follow: the picked one, else the last import's, else QU. */
export async function backgroundCalendarUniversity(): Promise<string> {
  const picked = await loadCalendarUniversity();
  if (picked) return picked;
  try {
    return known(await AsyncStorage.getItem(IMPORT_KEY)) ?? QU_ID;
  } catch {
    return QU_ID;
  }
}
