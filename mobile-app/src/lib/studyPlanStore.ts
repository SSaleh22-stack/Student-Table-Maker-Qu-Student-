/**
 * The student's study plan (app/study-plan.tsx), kept on the phone: the major they picked, until
 * they tap «تغيير», and its courses, so the page opens at once and without internet.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { cleanStudyPlan, type StudyPlan } from '@/lib/studyPlan';

const KEY = 'qu-student:study-plan';

let plan: StudyPlan | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

/** Reads the saved plan once; later calls return the same answer. */
let loading: Promise<void> | null = null;
function load(): Promise<void> {
  loading ??= AsyncStorage.getItem(KEY)
    .then((raw) => cleanStudyPlan(raw ? JSON.parse(raw) : null))
    .catch(() => null)
    .then((saved) => {
      // A plan picked while this was reading wins.
      if (loaded) return;
      plan = saved;
      loaded = true;
      emit();
    });
  return loading;
}

export function setStudyPlan(next: StudyPlan): void {
  plan = next;
  loaded = true;
  emit();
  void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
}

export const getStudyPlan = (): StudyPlan | null => plan;

const subscribe = (l: () => void) => {
  listeners.add(l);
  void load();
  return () => {
    listeners.delete(l);
  };
};

/** The saved plan, null when none was picked, undefined while it is being read. */
const snapshot = (): StudyPlan | null | undefined => (loaded ? plan : undefined);
export const useStudyPlan = (): StudyPlan | null | undefined => useSyncExternalStore(subscribe, snapshot, snapshot);
