/**
 * A university's academic calendar (lib/calendar/sources.ts), kept on the device.
 *
 * Shows the last saved copy straight away (or the copy that ships with the app), then, for a
 * university with a live page (Qassim University), reads it in the background when the saved one is
 * older than a few hours. Universities whose calendar is a file have only the copy in the app.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

import { isEnglish } from '@/lib/i18n';
import { QU_ID } from '@/lib/portal/universities';

import { backgroundCalendarUniversity, useCalendarUniversity } from './calendarUniversity';
import { isCalendarSections, type CalendarSection } from './parse';
import { calendarSource } from './sources';

/** QU's saved copy keeps the key it had before other universities came in. */
const cacheKey = (id: string) => (id === QU_ID ? 'qu-student:academic-calendar' : `qu-student:academic-calendar:${id}`);
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_MS = 15000;

export interface AcademicCalendar {
  /** Empty: the university hasn't published a calendar the app has */
  sections: CalendarSection[];
  /** When this copy was read from the site (ISO, or YYYY-MM-DD for the app's copy) */
  updatedAt: string;
  /** "live": read now · "saved": from the device · "bundled": the copy that ships with the app */
  source: 'live' | 'saved' | 'bundled';
}

const bundledOf = (id: string): AcademicCalendar => {
  const copy = calendarSource(id)?.copy;
  return { sections: copy?.sections ?? [], updatedAt: copy?.date ?? '', source: 'bundled' };
};

/** The device's copy of a live calendar, if any. */
async function readSaved(id: string): Promise<{ sections: CalendarSection[]; updatedAt: string } | null> {
  if (!calendarSource(id)?.live) return null;
  try {
    const raw = await AsyncStorage.getItem(cacheKey(id));
    const saved = raw ? (JSON.parse(raw) as { sections?: unknown; updatedAt?: unknown }) : null;
    if (saved && isCalendarSections(saved.sections) && typeof saved.updatedAt === 'string') return { sections: saved.sections, updatedAt: saved.updatedAt };
  } catch {
    // Damaged saved copy: the app's copy instead.
  }
  return null;
}

/**
 * The saved copy of the calendar the background follows (calendarUniversity.ts), or the app's copy,
 * without reading the site (for the home-screen widgets and the car screens, which should not cause
 * a download on every app start).
 */
export async function readSavedCalendarSections(): Promise<CalendarSection[]> {
  const id = await backgroundCalendarUniversity();
  return (await readSaved(id))?.sections ?? bundledOf(id).sections;
}

async function readLive(id: string): Promise<CalendarSection[]> {
  const live = calendarSource(id)?.live;
  if (!live) throw new Error('no live page');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(live.url, { signal: controller.signal, headers: { Accept: 'text/html' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = (await res.text()).slice(0, 3_000_000);
    const sections = live.parse(html);
    if (sections.length === 0) throw new Error('no calendar tables');
    return sections;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The university the background readers follow, as a hook: the picked one as soon as it is picked,
 * otherwise the last import's (or QU).
 */
function useBackgroundUniversity(): string | null {
  const picked = useCalendarUniversity();
  const [fallback, setFallback] = useState<string | null>(null);
  useEffect(() => {
    if (picked !== null) return;
    let live = true;
    void backgroundCalendarUniversity().then((id) => live && setFallback(id));
    return () => {
      live = false;
    };
  }, [picked]);
  return picked ?? (picked === null ? fallback : null);
}

/**
 * The calendar of `universityId`; without one, of the university the background follows (lecture
 * alerts and follow-ups).
 */
export function useAcademicCalendar(universityId?: string | null) {
  const background = useBackgroundUniversity();
  const id = universityId === undefined ? background : universityId;
  const [calendar, setCalendar] = useState<{ id: string | null; value: AcademicCalendar }>(() => ({ id, value: id ? bundledOf(id) : bundledOf('') }));
  const [loading, setLoading] = useState(false);
  /** The university whose last attempt to read the site failed (the shown copy may be old) */
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const hasLive = !!id && !!calendarSource(id)?.live;

  const refresh = useCallback(async () => {
    if (!id || !calendarSource(id)?.live) return;
    setLoading(true);
    try {
      const sections = await readLive(id);
      const fresh: AcademicCalendar = { sections, updatedAt: new Date().toISOString(), source: 'live' };
      setCalendar({ id, value: fresh });
      setFailedFor(null);
      AsyncStorage.setItem(cacheKey(id), JSON.stringify({ sections, updatedAt: fresh.updatedAt })).catch(() => {});
    } catch {
      setFailedFor(id);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      const saved = await readSaved(id);
      if (cancelled) return;
      if (saved) setCalendar({ id, value: { ...saved, source: 'saved' } });
      if (calendarSource(id)?.live && Date.now() - (saved ? Date.parse(saved.updatedAt) || 0 : 0) > MAX_AGE_MS) void refresh();
    })();
    return () => {
      cancelled = true;
    };
  }, [id, refresh]);

  // Until the effect above catches up with a new university, its own copy rather than the last one's.
  const value = calendar.id === id ? calendar.value : bundledOf(id ?? '');
  return { calendar: value, universityId: id, loading, failed: !!id && failedFor === id, refresh, hasLive };
}

/** Local midnight of "2026-08-23". */
export const dateOf = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Whole days from today to `iso` (negative when it is past). */
export const daysFromToday = (iso: string, today = new Date()) => {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((dateOf(iso).getTime() - start.getTime()) / 86_400_000);
};

export type EventTiming = 'past' | 'now' | 'upcoming';

export const timingOf = (start: string, end: string | undefined, today = new Date()): EventTiming => {
  const fromStart = daysFromToday(start, today);
  const fromEnd = daysFromToday(end ?? start, today);
  if (fromEnd < 0) return 'past';
  if (fromStart <= 0) return 'now';
  return 'upcoming';
};

/** "اليوم", "غداً", "بعد 3 أيام", "بعد 12 يوماً", "بعد 207 أيام" (the noun follows the last two digits) */
export const inDaysLabel = (days: number) => {
  if (isEnglish()) return days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
  if (days <= 0) return 'اليوم';
  if (days === 1) return 'غداً';
  if (days === 2) return 'بعد يومين';
  const lastTwo = days % 100;
  if (lastTwo >= 3 && lastTwo <= 10) return `بعد ${days} أيام`;
  if (lastTwo >= 11) return `بعد ${days} يوماً`;
  return `بعد ${days} يوم`;
};
