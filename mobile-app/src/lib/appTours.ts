/**
 * The app's own first-time tours (outside the notebook): one per feature screen, shown the first
 * time that screen opens (components/AppTours.tsx has the steps). 'home' (import courses, then build
 * the timetable) runs on the first launch.
 *
 * - Flags live in AsyncStorage ('qu-student:app-tours:v1'): a tour that finished or was skipped never
 *   shows again on its own. A tour whose targets could not be found leaves its flag unseen.
 *   A tour added in a later version starts unseen, so students who already used the app see it once
 *   too (Dec 14 decision: everyone, once per screen).
 * - introDone: the opening animation has finished (the root layout reports it), so a tour never
 *   starts under it.
 * - resetAppTours(): «إعادة جولات التعريف» in the More tab marks every tour unseen again.
 * - useAppTour(name) re-renders when the flags load or change.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export const APP_TOURS = [
  'home',
  'tasks',
  'timetable',
  'import',
  'importPortal',
  'importGuest',
  'builder',
  'builderResults',
  'watch',
  'watchPick',
  'swap',
  'swapAdd',
  'swapMine',
  'gpa',
  'absence',
  'calendar',
  'studyPlan',
  'summary',
  'export',
  'addCourse',
  'qeeem',
  'reviews',
  'blackboard',
  'tutorials',
  'more',
] as const;

export type AppTourName = (typeof APP_TOURS)[number];
export type AppTourFlag = 'unseen' | 'done' | 'skipped';
type Flags = Record<AppTourName, AppTourFlag>;

const KEY = 'qu-student:app-tours:v1';

interface State {
  loaded: boolean;
  introDone: boolean;
  flags: Flags;
}

const allFlags = (flag: AppTourFlag): Flags => Object.fromEntries(APP_TOURS.map((n) => [n, flag])) as Flags;

let state: State = { loaded: false, introDone: false, flags: allFlags('unseen') };
const listeners = new Set<() => void>();

function set(next: State): void {
  state = next;
  for (const cb of [...listeners]) cb();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

const isFlag = (v: unknown): v is AppTourFlag => v === 'unseen' || v === 'done' || v === 'skipped';

let loading = false;
function load(): void {
  if (state.loaded || loading) return;
  loading = true;
  AsyncStorage.getItem(KEY)
    .then((json) => {
      const raw = json ? (JSON.parse(json) as Record<string, unknown>) : {};
      const flags = allFlags('unseen');
      for (const name of APP_TOURS) if (isFlag(raw[name])) flags[name] = raw[name];
      set({ ...state, loaded: true, flags });
    })
    .catch(() => {
      // Unreadable: show nothing rather than a tour every launch.
      set({ ...state, loaded: true, flags: allFlags('skipped') });
    })
    .finally(() => {
      loading = false;
    });
}

function save(flags: Flags): void {
  set({ ...state, flags });
  AsyncStorage.setItem(KEY, JSON.stringify(flags)).catch(() => {});
}

/** The root layout calls this once the opening animation is gone. */
export function markIntroDone(): void {
  if (!state.introDone) set({ ...state, introDone: true });
}

export function setAppTourFlag(name: AppTourName, flag: AppTourFlag): void {
  save({ ...state.flags, [name]: flag });
}

/** Marks every tour unseen again (each shows the next time its screen opens). */
export function resetAppTours(): void {
  save(allFlags('unseen'));
}

/** Whether the tour should run now: flags loaded, still unseen, and the intro is gone. */
export function useAppTour(name: AppTourName): boolean {
  load();
  const s = useSyncExternalStore(subscribe, () => state, () => state);
  return s.loaded && s.introDone && s.flags[name] === 'unseen';
}
