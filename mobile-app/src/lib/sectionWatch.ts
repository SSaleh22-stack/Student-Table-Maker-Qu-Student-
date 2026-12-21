/**
 * "مراقبة الشعب": the student rings the bell on a course or on one section and picks what to hear
 * about (a section opened, closed, was added or removed, or its time or instructor changed). The app
 * re-reads the offered courses page every few minutes (components/SectionWatcher.tsx), and so does
 * the server while the app is closed (section-watch-worker/). These are the plain functions behind
 * both, with no app imports, so the Node tests and the server can run them.
 */
import { displayCode } from './courseCode.ts';
import { activityKey } from './sectionTimes.ts';
import type { Course } from './types.ts';

/** How often the offered courses page is read again while the app is open. */
export const WATCH_INTERVAL_MS = 5 * 60 * 1000;

/** A check that hasn't answered by then (slow page, no network) counts as failed. */
export const CHECK_TIMEOUT_MS = 60 * 1000;

/** Courses and sections a student may watch at once (together). */
export const MAX_WATCHED = 20;

/** What can happen to a section between two reads of the page. */
export type WatchEvent = 'opened' | 'closed' | 'added' | 'removed' | 'changed';

/** The choices on a course's bell, in the order shown. */
export const COURSE_EVENTS: readonly WatchEvent[] = ['opened', 'closed', 'added', 'removed', 'changed'];
/** The choices on one section's bell, in the order shown (a single section can't be "added"). */
export const SECTION_EVENTS: readonly WatchEvent[] = ['opened', 'closed', 'removed', 'changed'];
/** What a new watch starts with. */
export const DEFAULT_EVENTS: readonly WatchEvent[] = ['opened'];

/**
 * One bell: a whole course (`section` unset) or one of its sections (`section` = its watchKey),
 * with the changes the student wants to hear about.
 */
export interface Watch {
  code: string;
  section?: string;
  events: WatchEvent[];
  /** The course's name, for the watch page (app/watch.tsx) */
  name?: string;
}

/**
 * The page the watch reads: QU's public «المقررات المطروحة» for one campus, degree and major
 * (lib/portal/guest.ts), for a term (empty: the latest one). No sign-in: the same page the
 * no-sign-in import reads. Set by that import (its pick and term), or picked once on the watch's own
 * screen (app/watch-major.tsx) after a sign-in import, which watches the latest term. The labels are
 * for the screens only.
 */
export interface WatchSource {
  campus: string;
  degree: string;
  collegeId: string;
  major: string;
  term: string;
  campusLabel?: string;
  degreeLabel?: string;
  /** The college's name alone, to find the major's study plan */
  collegeName?: string;
  /** "الحاسب · علوم الحاسب" */
  majorLabel?: string;
  termLabel?: string;
}

/**
 * One read of the page: which major and which term. Section numbers repeat from one term to the
 * next with a different open / closed state, so reads with different keys are never compared.
 */
export const sourceKey = (s: Pick<WatchSource, 'campus' | 'degree' | 'collegeId' | 'major' | 'term'>): string =>
  [s.campus, s.degree, s.collegeId, s.major, s.term].join('|');

const field = (v: unknown, max: number, allowEmpty = false): string | null =>
  typeof v === 'string' && v.length <= max && (allowEmpty || v.trim() !== '') ? v : null;

/** A source as saved or sent, checked (null when it isn't one). */
export function cleanSource(raw: unknown): WatchSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const campus = field(r.campus, 20);
  const degree = field(r.degree, 20);
  const collegeId = field(r.collegeId, 20, true);
  const major = field(r.major, 200);
  const term = field(r.term, 20, true);
  if (campus === null || degree === null || collegeId === null || major === null || term === null) return null;
  const out: WatchSource = { campus, degree, collegeId, major, term };
  for (const k of ['campusLabel', 'degreeLabel', 'collegeName', 'majorLabel', 'termLabel'] as const) {
    const v = field(r[k], 200);
    if (v) out[k] = v;
  }
  return out;
}

/** One change found, with the section as the page shows it now (as it was, for a removed one). */
export interface Change {
  event: WatchEvent;
  section: Course;
  /** The section before the change (for "changed": what was different) */
  before?: Course;
}

/**
 * A section's identity across reads of the page. Its id includes its row on the page, which moves
 * when the portal adds or removes a row, so sections are matched by course, number and activity.
 */
export const watchKey = (c: Course): string =>
  `${displayCode(c.code)}|${(c.section ?? '').trim()}|${activityKey(c)}`;

/** The same watch, whatever its events: a course, or one section. */
export const sameTarget = (a: { code: string; section?: string }, b: { code: string; section?: string }): boolean =>
  displayCode(a.code) === displayCode(b.code) && (a.section ?? '') === (b.section ?? '');

/** Codes of the courses something is watched in (whole, or one section of), once each. */
export const watchedCodes = (watches: readonly Watch[]): string[] => [...new Set(watches.map((w) => w.code))];

/** A section's meetings and instructor, to notice a change of time or teacher. */
const signature = (c: Course): string => {
  const slots = c.timeSlots?.length ? c.timeSlots : [{ days: c.days ?? [], startTime: c.startTime, endTime: c.endTime }];
  const times = slots.map((s) => `${[...(s.days ?? [])].sort().join(',')} ${s.startTime ?? ''}-${s.endTime ?? ''}`).sort();
  return `${times.join(';')}|${(c.instructor ?? '').replace(/\s+/g, ' ').trim()}`;
};

/** What the page shows happened to one section, most telling first. */
function happened(prev: Course | undefined, now: Course, courseKnown: boolean): WatchEvent[] {
  if (!prev) {
    // A section the page didn't have before: only news for a course the earlier read had (a course
    // that appears for the first time is not announced). One that comes in open is an opening too.
    if (!courseKnown) return [];
    return now.status === 'open' ? ['added', 'opened'] : ['added'];
  }
  const out: WatchEvent[] = [];
  if (prev.status === 'closed' && now.status === 'open') out.push('opened');
  if (prev.status === 'open' && now.status === 'closed') out.push('closed');
  if (signature(prev) !== signature(now)) out.push('changed');
  return out;
}

/**
 * The changes between two reads that a watch asks for: at most one per section (the first of what
 * happened that the student chose). A section counts for its course's bell and for its own.
 * A section is "removed" only while its course is still on the page, so a page that came back
 * short, or a course the portal dropped, doesn't announce every section gone.
 * `partial`: courses (displayCode) whose `before` holds only some of their sections (the student's
 * own, from the import), so a section missing from it is not new: only those sections are compared.
 */
export function findChanges(
  before: readonly Course[],
  now: readonly Course[],
  watches: readonly Watch[],
  partial: Iterable<string> = [],
): Change[] {
  const courseEvents = new Map<string, Set<WatchEvent>>();
  const sectionEvents = new Map<string, Set<WatchEvent>>();
  for (const w of watches) {
    const into = w.section ? sectionEvents : courseEvents;
    const key = w.section ?? displayCode(w.code);
    const set = into.get(key) ?? new Set<WatchEvent>();
    for (const e of w.events) set.add(e);
    into.set(key, set);
  }
  const codes = new Set(watches.map((w) => displayCode(w.code)));
  const wanted = (c: Course): Set<WatchEvent> | null => {
    const a = courseEvents.get(displayCode(c.code));
    const b = sectionEvents.get(watchKey(c));
    if (!a && !b) return null;
    return new Set([...(a ?? []), ...(b ?? [])]);
  };

  const old = new Map<string, Course>();
  const knownCourses = new Set<string>();
  const someOnly = new Set(partial);
  for (const c of before) {
    const code = displayCode(c.code);
    if (!codes.has(code)) continue;
    if (!old.has(watchKey(c))) old.set(watchKey(c), c);
    if (!someOnly.has(code)) knownCourses.add(code);
  }

  const changes: Change[] = [];
  const seen = new Set<string>();
  const nowCourses = new Set<string>();
  for (const c of now) {
    const code = displayCode(c.code);
    if (!codes.has(code)) continue;
    nowCourses.add(code);
    const key = watchKey(c);
    if (seen.has(key)) continue;
    seen.add(key);
    const want = wanted(c);
    if (!want) continue;
    const prev = old.get(key);
    const event = happened(prev, c, knownCourses.has(code)).find((e) => want.has(e));
    if (event) changes.push(event === 'changed' ? { event, section: c, before: prev } : { event, section: c });
  }
  for (const [key, c] of old) {
    if (seen.has(key) || !nowCourses.has(displayCode(c.code))) continue;
    if (wanted(c)?.has('removed')) changes.push({ event: 'removed', section: c });
  }
  return changes;
}

/**
 * A change's identity, the same on the phone and on the server: the section, what happened, and its
 * meetings and instructor after it (as it was, for a removed one). Each side leaves out what the other
 * already told the student (toldSince).
 */
export const changeKey = (c: Change): string => `${watchKey(c.section)}|${c.event}|${signature(c.section)}`;

/** A change one side (the phone or the server) told the student about, and when. */
export interface Told {
  key: string;
  at: number;
}

/** How long a told change is remembered, and at most how many. */
export const TOLD_FOR_MS = 14 * 24 * 3600 * 1000;
export const MAX_TOLD = 60;

/** A told list as saved or sent, checked: the forgotten ones (too old, too many) dropped. */
export function cleanTold(raw: unknown, now: number): Told[] {
  if (!Array.isArray(raw)) return [];
  const out: Told[] = [];
  for (const t of raw) {
    if (!t || typeof t !== 'object') continue;
    const { key, at } = t as { key?: unknown; at?: unknown };
    if (typeof key !== 'string' || !key || key.length > 400 || typeof at !== 'number' || !Number.isFinite(at)) continue;
    if (now - at > TOLD_FOR_MS) continue;
    out.push({ key, at });
  }
  return out.slice(-MAX_TOLD);
}

/** The list with these keys told at `at` (newest last). */
export const addTold = (list: unknown, keys: readonly string[], at: number): Told[] =>
  cleanTold([...cleanTold(list, at).filter((t) => !keys.includes(t.key)), ...keys.map((key) => ({ key, at }))], at);

/**
 * Whether the other side told this change since `since`: the time of the read this side compares
 * with. A change found between two reads happened after the first, so what was told before it was
 * an earlier, separate time the same thing happened.
 */
export const toldSince = (told: readonly Told[], key: string, since: number): boolean =>
  told.some((t) => t.key === key && t.at >= since);

/** What changed in a "changed" section: its time, its instructor, or both. */
export const changedParts = (before: Course | undefined, now: Course): { time: boolean; instructor: boolean } => {
  if (!before) return { time: false, instructor: false };
  const [bt, bi] = signature(before).split('|');
  const [nt, ni] = signature(now).split('|');
  return { time: bt !== nt, instructor: bi !== ni };
};

type T = (ar: string, en: string) => string;

/** A change's notification title, e.g. "فُتحت شعبة في CS 101". */
export function changeTitle(change: Change, t: T): string {
  const code = displayCode(change.section.code);
  switch (change.event) {
    case 'opened':
      return t(`فُتحت شعبة في ${code}`, `A section opened in ${code}`);
    case 'closed':
      return t(`أُغلقت شعبة في ${code}`, `A section closed in ${code}`);
    case 'added':
      return t(`شعبة جديدة في ${code}`, `New section in ${code}`);
    case 'removed':
      return t(`حُذفت شعبة من ${code}`, `A section was removed from ${code}`);
    case 'changed':
      return t(`تغيّرت شعبة في ${code}`, `A section changed in ${code}`);
  }
}

/** For "changed": "تغيّر الموعد والمدرّس"; null for the other events. */
export function changeNote(change: Change, t: T): string | null {
  if (change.event !== 'changed') return null;
  const { time, instructor } = changedParts(change.before, change.section);
  if (time && instructor) return t('تغيّر الموعد والمدرّس', 'New time and instructor');
  if (time) return t('تغيّر الموعد', 'New time');
  if (instructor) return t('تغيّر المدرّس', 'New instructor');
  return null;
}

/** The title of the last notification when there are more changes than notifications. */
export const moreTitle = (count: number, t: T): string =>
  t(`${count} تغييرات أخرى في الشعب`, `${count} more section changes`);

/** At most this many notifications for one check; the rest are counted in the last one. */
export const MAX_SHOWN = 3;

/** The changes that get their own notification, and the ones counted in a last one. */
export const splitShown = <C>(changes: readonly C[]): { shown: C[]; rest: C[] } => {
  const shown = changes.length > MAX_SHOWN ? changes.slice(0, MAX_SHOWN - 1) : [...changes];
  return { shown, rest: changes.slice(shown.length) };
};

/**
 * The saved sections with the status the page shows now (matched by watchKey). Returns the same
 * array when nothing changed, so the app doesn't save or redraw for nothing. Sections the page no
 * longer has, and new ones, are left to the next import.
 */
export function withStatuses(saved: Course[], now: readonly Course[]): Course[] {
  const status = new Map(now.map((c) => [watchKey(c), c.status]));
  let changed = false;
  const next = saved.map((c) => {
    const s = status.get(watchKey(c));
    if (!s || s === c.status) return c;
    changed = true;
    return { ...c, status: s };
  });
  return changed ? next : saved;
}

const EVENTS = new Set<WatchEvent>(COURSE_EVENTS);

/**
 * Watches as saved or sent, checked: known events only (the ones a section's bell offers, for a
 * section), one watch per course or section, none without events, at most MAX_WATCHED. Older saves
 * kept a list of course codes, each meaning "tell me when a section opens".
 */
export function cleanWatches(raw: unknown): Watch[] {
  if (!Array.isArray(raw)) return [];
  const out: Watch[] = [];
  for (const item of raw) {
    const w: unknown = typeof item === 'string' ? { code: item, events: DEFAULT_EVENTS } : item;
    if (!w || typeof w !== 'object') continue;
    const { code, section, events, name } = w as { code?: unknown; section?: unknown; events?: unknown; name?: unknown };
    if (typeof code !== 'string' || !code.trim() || code.length > 30) continue;
    if (section !== undefined && (typeof section !== 'string' || !section || section.length > 80)) continue;
    const allowed = section ? SECTION_EVENTS : COURSE_EVENTS;
    const picked = Array.isArray(events)
      ? allowed.filter((e) => events.includes(e) && EVENTS.has(e))
      : [];
    if (picked.length === 0) continue;
    const watch: Watch = section ? { code: code.trim(), section, events: picked } : { code: code.trim(), events: picked };
    if (typeof name === 'string' && name.trim() && name.length <= 120) watch.name = name.trim();
    if (out.some((o) => sameTarget(o, watch))) continue;
    out.push(watch);
    if (out.length >= MAX_WATCHED) break;
  }
  return out;
}

/** Watches whose course is still offered (a section watch stays while its course does). */
export const keepWatches = (raw: unknown, courses: readonly Course[]): Watch[] => {
  const offered = new Set(courses.map((c) => displayCode(c.code)));
  return cleanWatches(raw).filter((w) => offered.has(displayCode(w.code)));
};
