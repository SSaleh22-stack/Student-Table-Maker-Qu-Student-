/**
 * The timetable builder's choices (picked courses, max hours, busy times, preferences), kept on
 * the device so the student finds them again next time. A small store of its own, apart from the
 * timetable data, and the hand-off from the choices screen to the results screen.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { BuilderInput, BuilderPrefs, BusyTime, InstructorChoice, InstructorPick } from './build';

export interface BuilderSettings {
  codes: string[];
  must: string[];
  locked: string[];
  maxHours: number | null;
  allowClosed: boolean;
  busy: BusyTime[];
  prefs: BuilderPrefs;
}

export const DEFAULT_PREFS: BuilderPrefs = {
  startAfter: null,
  endBefore: null,
  fewerDays: false,
  shortGaps: false,
  noonBreak: false,
  maxDailyHours: null,
  instructors: [],
};

const DEFAULT_SETTINGS: BuilderSettings = {
  codes: [],
  must: [],
  locked: [],
  maxHours: null,
  allowClosed: false,
  busy: [],
  prefs: DEFAULT_PREFS,
};

const STORAGE_KEY = 'qu-student:builder:v1';
const DAYS = new Set(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

const strings = (v: unknown, max = 200): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 120)))].slice(0, max) : [];

const minutes = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 24 * 60 ? Math.round(v) : null;

const busyTimes = (v: unknown): BusyTime[] =>
  Array.isArray(v)
    ? v
        .map((b): BusyTime | null => {
          if (!b || typeof b !== 'object') return null;
          const o = b as Record<string, unknown>;
          const start = minutes(o.start);
          const end = minutes(o.end);
          return typeof o.day === 'string' && DAYS.has(o.day) && start !== null && end !== null && end > start
            ? { day: o.day, start, end }
            : null;
        })
        .filter((b): b is BusyTime => !!b)
        .slice(0, 40)
    : [];

const PICKS: ReadonlySet<string> = new Set<InstructorPick>(['only', 'prefer', 'avoid']);

/** Instructor choices, one per course and instructor. */
const instructorChoices = (v: unknown): InstructorChoice[] => {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: InstructorChoice[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    if (typeof o.code !== 'string' || typeof o.name !== 'string' || typeof o.pick !== 'string' || !PICKS.has(o.pick)) continue;
    const code = o.code.slice(0, 120);
    const name = o.name.slice(0, 120);
    if (seen.has(`${code}|${name}`)) continue;
    seen.add(`${code}|${name}`);
    out.push({ code, name, pick: o.pick as InstructorPick });
  }
  return out.slice(0, 400);
};

/** Keeps only well-formed values from a save. */
const readSaved = (raw: unknown): BuilderSettings => {
  if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS;
  const o = raw as Record<string, unknown>;
  const p = (o.prefs && typeof o.prefs === 'object' ? o.prefs : {}) as Record<string, unknown>;
  const hours = typeof o.maxHours === 'number' && o.maxHours >= 1 && o.maxHours <= 40 ? Math.round(o.maxHours) : null;
  const daily = typeof p.maxDailyHours === 'number' && p.maxDailyHours >= 1 && p.maxDailyHours <= 12 ? p.maxDailyHours : null;
  return {
    codes: strings(o.codes),
    must: strings(o.must),
    locked: strings(o.locked, 400),
    maxHours: hours,
    allowClosed: o.allowClosed === true,
    busy: busyTimes(o.busy),
    prefs: {
      startAfter: minutes(p.startAfter),
      endBefore: minutes(p.endBefore),
      fewerDays: p.fewerDays === true,
      shortGaps: p.shortGaps === true,
      noonBreak: p.noonBreak === true,
      maxDailyHours: daily,
      instructors: instructorChoices(p.instructors),
    },
  };
};

/** The saved choices; changes are saved shortly after they are made. */
export function useBuilderSettings() {
  const [settings, setSettings] = useState<BuilderSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) setSettings(readSaved(JSON.parse(raw)));
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const latest = useRef(settings);
  useEffect(() => {
    latest.current = settings;
  });

  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings)).catch(() => {});
    }, 300);
  }, [settings, loaded]);

  // Leaving the screen right after a change: save it now.
  useEffect(
    () => () => {
      if (!saveTimer.current) return;
      clearTimeout(saveTimer.current);
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(latest.current)).catch(() => {});
    },
    [],
  );

  const update = useCallback((patch: Partial<BuilderSettings> | ((prev: BuilderSettings) => Partial<BuilderSettings>)) => {
    setSettings((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  }, []);

  const updatePrefs = useCallback((patch: Partial<BuilderPrefs>) => {
    setSettings((prev) => ({ ...prev, prefs: { ...prev.prefs, ...patch } }));
  }, []);

  return { settings, loaded, update, updatePrefs };
}

let request: BuilderInput | null = null;

/** What the results screen builds: set by the choices screen right before it opens the results. */
export const setBuilderRequest = (input: BuilderInput) => {
  request = input;
};

export const builderRequest = (): BuilderInput | null => request;
