/**
 * App state: imported sections, the chosen sections (any number, even of the same course),
 * GPA inputs, absence counts and app settings. Everything is saved on the device with AsyncStorage.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { groupCourses, setTimetableCourses, type CourseGroup } from '@/lib/courses';
import type { GPAScale, GradeLetter } from '@/lib/gpa';
import { carryChoices, isManualCourse, MANUAL_PREFIX, mergeImport } from '@/lib/manualCourses';
import { cleanWatches, MAX_WATCHED, sameTarget, withStatuses, type Watch, type WatchEvent } from '@/lib/sectionWatch';
import type { Course } from '@/lib/types';

const STORAGE_KEY = 'qu-student:v1';

/** A course added by hand on the GPA screen (not in the timetable). */
export interface ManualGpaCourse {
  /** "gpa-…"; also its key in `grades` */
  id: string;
  /** Optional, e.g. "CS101" */
  code: string;
  name: string;
  /** Credit hours */
  hours: number;
}

export interface GpaInputs {
  scale: GPAScale;
  prevGpa: string;
  prevHours: string;
  /** Grade per course code (or manual course id) */
  grades: Record<string, GradeLetter>;
  /** Courses added by hand on the GPA screen */
  manual: ManualGpaCourse[];
}

/** A course tracked for absence only (added by hand, not in the timetable). */
export interface ManualAbsenceCourse {
  /** "manual-…"; also its key in `absent` and `weeklyOverride` */
  id: string;
  code: string;
  name: string;
}

export interface AbsenceInputs {
  studyWeeks: number;
  maxPercent: number;
  /** Hours absent per course code (or manual course id) */
  absent: Record<string, number>;
  /** Weekly hours set by hand (for courses with no time, or to override) */
  weeklyOverride: Record<string, number>;
  /** Courses added by hand on the absence screen */
  manual: ManualAbsenceCourse[];
}

/** Choices from the settings group on the More tab. */
export interface AppSettings {
  /** Show the "next lecture" card on the home screen (off unless the user turns it on) */
  showTodayCard: boolean;
  /**
   * After every lecture, a notification asks whether there is anything to add to the tasks
   * (off unless the user turns it on; lib/lectureFollowUps.ts).
   */
  lectureFollowUp: boolean;
  /**
   * 15 minutes before every lecture, a notification with the room and a Navigate button, shown in the
   * car too (Android Auto, CarPlay). Off unless the user turns it on (lib/lectureAlerts.ts).
   */
  lectureAlert: boolean;
  /** Tasks tab: how long is left (or how late it is) at the end of every task's row. On unless turned off. */
  taskRemaining: boolean;
}

interface Persisted {
  version: 1;
  courses: Course[];
  /** Ids of the chosen sections */
  chosenIds: string[];
  importedAt?: string;
  gpa: GpaInputs;
  absence: AbsenceInputs;
  settings: AppSettings;
  /**
   * The bells: a course or one section, and what the student wants to hear about it (a section
   * opened, closed, was added or removed, or changed). lib/sectionWatch.ts, components/SectionWatcher.tsx
   */
  watches: Watch[];
}

/** Keeps the chosen ids that still match a section, without duplicates. */
const keepExisting = (ids: string[], courses: Course[]): string[] => {
  const known = new Set(courses.map((c) => c.id));
  return [...new Set(ids)].filter((id) => known.has(id));
};

const initialState: Persisted = {
  version: 1,
  courses: [],
  chosenIds: [],
  gpa: { scale: 5, prevGpa: '', prevHours: '', grades: {}, manual: [] },
  absence: { studyWeeks: 15, maxPercent: 25, absent: {}, weeklyOverride: {}, manual: [] },
  settings: { showTodayCard: false, lectureFollowUp: false, lectureAlert: false, taskRemaining: true },
  watches: [],
};

interface AppDataValue extends Persisted {
  ready: boolean;
  groups: CourseGroup[];
  /** Chosen sections, in the portal's course order */
  chosen: Course[];
  /** Replaces the imported sections; returns the chosen sections the new import no longer offers. */
  importCourses: (courses: Course[]) => Course[];
  /** Adds a section to the timetable (other sections of the course stay) */
  chooseSection: (section: Course) => void;
  removeSection: (section: Course) => void;
  /** Empties the timetable (the imported courses, grades and absences stay) */
  clearTimetable: () => void;
  /** Puts exactly these sections in the timetable (a suggested timetable) */
  replaceTimetable: (sectionIds: string[]) => void;
  /** Adds a course typed in by hand (id "manual-…") and puts it in the timetable */
  addManualCourse: (course: Course) => void;
  /** Saves changes to a hand-added course, keeping its place and whether it is in the timetable */
  updateManualCourse: (course: Course) => void;
  /** Deletes a hand-added course (from the timetable too) */
  removeManualCourse: (id: string) => void;
  setGpa: (patch: Partial<Omit<GpaInputs, 'grades' | 'manual'>>) => void;
  setGrade: (code: string, grade: GradeLetter) => void;
  /** Adds a course on the GPA screen only; returns its id. */
  addManualGpa: (course: { code: string; name: string; hours: number }) => string;
  removeManualGpa: (id: string) => void;
  setAbsence: (patch: Partial<Pick<AbsenceInputs, 'studyWeeks' | 'maxPercent'>>) => void;
  setAbsent: (code: string, hours: number) => void;
  setWeeklyOverride: (code: string, hours: number) => void;
  /** Adds a course to the absence screen only; returns its id */
  addManualAbsence: (course: { code: string; name: string; hoursPerWeek: number }) => string;
  removeManualAbsence: (id: string) => void;
  setSettings: (patch: Partial<AppSettings>) => void;
  /**
   * Starts, changes or (with no events) stops a watch on a course or one section (`section` = its
   * watchKey). Returns false when a new watch would pass MAX_WATCHED.
   */
  setWatch: (target: { code: string; section?: string; name?: string }, events: readonly WatchEvent[]) => boolean;
  /** Replaces every watch at once (the watch page's picker): checked, at most MAX_WATCHED. */
  setWatches: (watches: readonly Watch[]) => void;
  /** Saves the open / closed state the offered courses page shows now (the watcher's last read). */
  applyStatuses: (now: Course[]) => void;
  clearAll: () => void;
}

const AppDataContext = createContext<AppDataValue | null>(null);

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted>(initialState);
  const [ready, setReady] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The state as of the last render, for callbacks that must answer at once (importCourses) */
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  // Load once
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        // Older saves kept one section per course in `selection` (key → section id).
        const saved = JSON.parse(raw) as Partial<Persisted> & { selection?: Record<string, string> };
        if (saved.version !== 1) return;
        const courses = Array.isArray(saved.courses) ? saved.courses : [];
        const ids = Array.isArray(saved.chosenIds) ? saved.chosenIds : Object.values(saved.selection ?? {});
        setState({
          version: 1,
          courses,
          chosenIds: keepExisting(
            ids.filter((id): id is string => typeof id === 'string'),
            courses,
          ),
          importedAt: saved.importedAt,
          gpa: {
            ...initialState.gpa,
            ...saved.gpa,
            manual: Array.isArray(saved.gpa?.manual)
              ? saved.gpa.manual.filter(
                  (m) => m && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.hours === 'number',
                )
              : [],
          },
          absence: {
            ...initialState.absence,
            ...saved.absence,
            manual: Array.isArray(saved.absence?.manual)
              ? saved.absence.manual.filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string')
              : [],
          },
          settings: { ...initialState.settings, ...saved.settings },
          // Older saves kept `watched`: course codes, each meaning "tell me when a section opens".
          // Watches come from the watch page (app/watch.tsx), not the timetable: they stay whatever is imported.
          watches: cleanWatches(saved.watches ?? (saved as { watched?: unknown }).watched),
        });
      })
      .catch(() => {
        // Corrupt or unreadable data: start fresh rather than crash.
      })
      .finally(() => setReady(true));
  }, []);

  // Save shortly after every change
  useEffect(() => {
    if (!ready) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
    }, 300);
  }, [state, ready]);

  const importCourses = useCallback((courses: Course[]) => {
    const now = latest.current;
    const { lost } = carryChoices(now.courses, now.chosenIds, mergeImport(now.courses, courses));
    setState((prev) => {
      // Courses added by hand stay (the portal doesn't know about them)
      const all = mergeImport(prev.courses, courses);
      // Earlier choices stay when their section is still offered, even under a new id
      return {
        ...prev,
        courses: all,
        chosenIds: carryChoices(prev.courses, prev.chosenIds, all).ids,
        importedAt: new Date().toISOString(),
      };
    });
    return lost;
  }, []);

  const chooseSection = useCallback((section: Course) => {
    setState((prev) =>
      prev.chosenIds.includes(section.id) ? prev : { ...prev, chosenIds: [...prev.chosenIds, section.id] },
    );
  }, []);

  const removeSection = useCallback((section: Course) => {
    setState((prev) => ({ ...prev, chosenIds: prev.chosenIds.filter((id) => id !== section.id) }));
  }, []);

  const clearTimetable = useCallback(() => {
    setState((prev) => (prev.chosenIds.length ? { ...prev, chosenIds: [] } : prev));
  }, []);

  // A suggestion replaces the portal sections only: hand-added courses in the timetable stay (the
  // student added them for a reason the builder doesn't know about, and they used to vanish here).
  const replaceTimetable = useCallback((sectionIds: string[]) => {
    setState((prev) => {
      const next = keepExisting(sectionIds, prev.courses);
      const manual = prev.chosenIds.filter((id) => id.startsWith(MANUAL_PREFIX) && !next.includes(id));
      return { ...prev, chosenIds: [...next, ...manual] };
    });
  }, []);

  const addManualCourse = useCallback((course: Course) => {
    setState((prev) => ({
      ...prev,
      courses: [...prev.courses.filter((c) => c.id !== course.id), course],
      chosenIds: prev.chosenIds.includes(course.id) ? prev.chosenIds : [...prev.chosenIds, course.id],
    }));
  }, []);

  const updateManualCourse = useCallback((course: Course) => {
    if (!isManualCourse(course)) return;
    setState((prev) =>
      prev.courses.some((c) => c.id === course.id)
        ? { ...prev, courses: prev.courses.map((c) => (c.id === course.id ? course : c)) }
        : prev,
    );
  }, []);

  const removeManualCourse = useCallback((id: string) => {
    if (!isManualCourse({ id })) return;
    setState((prev) => ({
      ...prev,
      courses: prev.courses.filter((c) => c.id !== id),
      chosenIds: prev.chosenIds.filter((x) => x !== id),
    }));
  }, []);

  const setGpa = useCallback((patch: Partial<Omit<GpaInputs, 'grades' | 'manual'>>) => {
    setState((prev) => ({ ...prev, gpa: { ...prev.gpa, ...patch } }));
  }, []);

  const setGrade = useCallback((code: string, grade: GradeLetter) => {
    setState((prev) => ({ ...prev, gpa: { ...prev.gpa, grades: { ...prev.gpa.grades, [code]: grade } } }));
  }, []);

  const setAbsence = useCallback((patch: Partial<Pick<AbsenceInputs, 'studyWeeks' | 'maxPercent'>>) => {
    setState((prev) => ({ ...prev, absence: { ...prev.absence, ...patch } }));
  }, []);

  const setAbsent = useCallback((code: string, hours: number) => {
    setState((prev) => ({
      ...prev,
      absence: { ...prev.absence, absent: { ...prev.absence.absent, [code]: Math.max(0, hours) } },
    }));
  }, []);

  const setWeeklyOverride = useCallback((code: string, hours: number) => {
    setState((prev) => ({
      ...prev,
      absence: { ...prev.absence, weeklyOverride: { ...prev.absence.weeklyOverride, [code]: Math.max(0, hours) } },
    }));
  }, []);

  const addManualAbsence = useCallback((course: { code: string; name: string; hoursPerWeek: number }) => {
    const id = `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setState((prev) => ({
      ...prev,
      absence: {
        ...prev.absence,
        manual: [
          ...prev.absence.manual,
          { id, code: course.code.trim().slice(0, 20), name: course.name.trim().slice(0, 120) },
        ],
        weeklyOverride: { ...prev.absence.weeklyOverride, [id]: Math.max(0, course.hoursPerWeek) },
      },
    }));
    return id;
  }, []);

  const addManualGpa = useCallback((course: { code: string; name: string; hours: number }) => {
    const id = `gpa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setState((prev) => ({
      ...prev,
      gpa: {
        ...prev.gpa,
        manual: [
          ...prev.gpa.manual,
          { id, code: course.code.trim().slice(0, 20), name: course.name.trim().slice(0, 120), hours: Math.max(1, Math.round(course.hours)) },
        ],
      },
    }));
    return id;
  }, []);

  const removeManualGpa = useCallback((id: string) => {
    setState((prev) => {
      const grades = { ...prev.gpa.grades };
      delete grades[id];
      return { ...prev, gpa: { ...prev.gpa, manual: prev.gpa.manual.filter((m) => m.id !== id), grades } };
    });
  }, []);

  const removeManualAbsence = useCallback((id: string) => {
    setState((prev) => {
      const absent = { ...prev.absence.absent };
      const weeklyOverride = { ...prev.absence.weeklyOverride };
      delete absent[id];
      delete weeklyOverride[id];
      return {
        ...prev,
        absence: { ...prev.absence, manual: prev.absence.manual.filter((m) => m.id !== id), absent, weeklyOverride },
      };
    });
  }, []);

  const setSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  }, []);

  const setWatch = useCallback((target: { code: string; section?: string; name?: string }, events: readonly WatchEvent[]) => {
    const now = latest.current.watches;
    const exists = now.some((w) => sameTarget(w, target));
    if (events.length > 0 && !exists && now.length >= MAX_WATCHED) return false;
    const watch: Watch = target.section
      ? { code: target.code, section: target.section, events: [...events] }
      : { code: target.code, events: [...events] };
    const name = target.name ?? now.find((w) => sameTarget(w, target))?.name;
    if (name) watch.name = name;
    setState((prev) => {
      const at = prev.watches.findIndex((w) => sameTarget(w, target));
      if (events.length === 0) return at < 0 ? prev : { ...prev, watches: prev.watches.filter((_, i) => i !== at) };
      // An existing watch keeps its place; a new one goes last.
      const watches = at < 0 ? [...prev.watches, watch] : prev.watches.map((w, i) => (i === at ? watch : w));
      return { ...prev, watches: watches.slice(0, MAX_WATCHED) };
    });
    return true;
  }, []);

  const setWatches = useCallback((watches: readonly Watch[]) => {
    setState((prev) => ({ ...prev, watches: cleanWatches(watches) }));
  }, []);

  const applyStatuses = useCallback((now: Course[]) => {
    setState((prev) => {
      const courses = withStatuses(prev.courses, now);
      return courses === prev.courses ? prev : { ...prev, courses };
    });
  }, []);

  // Settings are preferences, not data: deleting the data keeps them.
  const clearAll = useCallback(() => setState((prev) => ({ ...initialState, settings: prev.settings })), []);

  const groups = useMemo(() => groupCourses(state.courses), [state.courses]);

  const chosen = useMemo(() => {
    const ids = new Set(state.chosenIds);
    return groups.flatMap((g) => g.sections.filter((s) => ids.has(s.id)));
  }, [groups, state.chosenIds]);

  // One color per course in the timetable, in the order they were added (getCourseTheme reads it).
  // Set during render, before the screens below read the colors.
  const codeById = new Map(state.courses.map((c) => [c.id, c.code]));
  setTimetableCourses(state.chosenIds.flatMap((id) => codeById.get(id) ?? []));

  const value: AppDataValue = {
    ...state,
    ready,
    groups,
    chosen,
    importCourses,
    chooseSection,
    removeSection,
    clearTimetable,
    replaceTimetable,
    addManualCourse,
    updateManualCourse,
    removeManualCourse,
    setGpa,
    setGrade,
    setAbsence,
    setAbsent,
    setWeeklyOverride,
    addManualAbsence,
    removeManualAbsence,
    addManualGpa,
    removeManualGpa,
    setSettings,
    setWatch,
    setWatches,
    applyStatuses,
    clearAll,
  };

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside AppDataProvider');
  return ctx;
}
