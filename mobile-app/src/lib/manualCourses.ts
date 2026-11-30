/**
 * Courses the student types in by hand (the "add a course by hand" screen), as plain functions
 * with no app imports so the tests can run them in Node.
 *
 * A hand-added course is an ordinary section whose id starts with "manual-": the timetable,
 * summary, exports and GPA treat it like an imported one, and an import keeps it.
 */
import type { Course, TimeSlot } from './types';

export const MANUAL_PREFIX = 'manual-';

/** Teaching days the form offers, in week order (the timetable shows these five). */
export const FORM_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'] as const;

/** Activities the form offers, as the portal names them (النشاط). */
export const FORM_ACTIVITIES = ['نظري', 'عملي', 'تدريب'] as const;

/** Stored when the student leaves the section empty, so "Section —" reads as "not set". */
export const NO_SECTION = '—';

/** Longest values kept, like the import's limits. */
const MAX = { code: 20, name: 120, section: 20, room: 80, instructor: 80, exam: 10 };

export const isManualCourse = (c: { id: string }): boolean => c.id.startsWith(MANUAL_PREFIX);

export const newManualId = (now: number = Date.now(), random: () => number = Math.random): string =>
  `${MANUAL_PREFIX}${now.toString(36)}-${random().toString(36).slice(2, 6)}`;

/** One weekly meeting as the form edits it; times are "HH:mm" (24h) or empty. */
export interface SlotDraft {
  days: string[];
  startTime: string;
  endTime: string;
  location: string;
}

/** The form's fields, all as text. Only the code and the name are required. */
export interface ManualDraft {
  code: string;
  name: string;
  section: string;
  /** Credit hours */
  hours: string;
  /** One of FORM_ACTIVITIES, or empty */
  activity: string;
  instructor: string;
  /** Final exam period number, as the portal gives it */
  examPeriod: string;
  slots: SlotDraft[];
}

export const emptySlot = (): SlotDraft => ({ days: [], startTime: '', endTime: '', location: '' });

export const emptyDraft = (): ManualDraft => ({
  code: '',
  name: '',
  section: '',
  hours: '',
  activity: '',
  instructor: '',
  examPeriod: '',
  slots: [emptySlot()],
});

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const minutes = (t: string): number => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** A slot the student hasn't touched: no day, no time, no room. Ignored when saving. */
export const isBlankSlot = (s: SlotDraft): boolean =>
  s.days.length === 0 && !s.startTime && !s.endTime && !s.location.trim();

export type SlotError = 'noDays' | 'noStart' | 'noEnd' | 'endBeforeStart';

export interface DraftErrors {
  code?: 'missing';
  name?: 'missing';
  hours?: 'invalid';
  exam?: 'invalid';
  /** One entry per slot, null when that slot is fine (or blank). */
  slots: (SlotError | null)[];
}

export const slotError = (s: SlotDraft): SlotError | null => {
  if (isBlankSlot(s)) return null;
  // A room alone, or days without times (or the other way round), is a half-filled slot.
  if (s.days.length === 0) return 'noDays';
  if (!TIME.test(s.startTime)) return 'noStart';
  if (!TIME.test(s.endTime)) return 'noEnd';
  if (minutes(s.endTime) <= minutes(s.startTime)) return 'endBeforeStart';
  return null;
};

export const validateDraft = (d: ManualDraft): DraftErrors => {
  const errors: DraftErrors = { slots: d.slots.map(slotError) };
  if (!d.code.trim()) errors.code = 'missing';
  if (!d.name.trim()) errors.name = 'missing';
  const hours = d.hours.trim();
  if (hours && !(/^\d{1,2}$/.test(hours) && Number(hours) <= 12)) errors.hours = 'invalid';
  if (d.examPeriod.trim() && !/^\d{1,2}$/.test(d.examPeriod.trim())) errors.exam = 'invalid';
  return errors;
};

export const hasErrors = (e: DraftErrors): boolean =>
  !!(e.code || e.name || e.hours || e.exam || e.slots.some(Boolean));

/** Trimmed, inner spaces collapsed, cut to `max`. */
const clean = (text: string, max: number): string => text.trim().replace(/\s+/g, ' ').slice(0, max);

const ACTIVITY_TYPE: Record<string, Course['classType']> = { نظري: 'theoretical', عملي: 'practical', تدريب: 'exercise' };

const sortDays = (days: string[]): string[] => {
  const order: readonly string[] = FORM_DAYS;
  return [...new Set(days)].filter((d) => order.includes(d)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
};

/**
 * The section saved for a valid draft (check validateDraft first). Laid out the way the portal
 * import lays out a section: the days of every slot, the first slot's times and room, and
 * `timeSlots` only when there are several.
 */
export const courseFromDraft = (d: ManualDraft, id: string): Course => {
  const slots: TimeSlot[] = d.slots
    .filter((s) => !isBlankSlot(s) && !slotError(s))
    .map((s) => {
      const room = clean(s.location, MAX.room);
      return { days: sortDays(s.days), startTime: s.startTime, endTime: s.endTime, ...(room ? { location: room } : {}) };
    });
  const first = slots[0];
  const code = clean(d.code, MAX.code).toUpperCase();
  const section = clean(d.section, MAX.section);
  const hours = d.hours.trim();
  const activity = (FORM_ACTIVITIES as readonly string[]).includes(d.activity) ? d.activity : '';
  const instructor = clean(d.instructor, MAX.instructor);
  const exam = clean(d.examPeriod, MAX.exam);
  return {
    id,
    code,
    name: clean(d.name, MAX.name),
    section: section || NO_SECTION,
    ...(hours ? { hours: String(Number(hours)) } : {}),
    days: sortDays(slots.flatMap((s) => s.days)),
    startTime: first?.startTime ?? '',
    endTime: first?.endTime ?? '',
    ...(first?.location ? { location: first.location } : {}),
    ...(slots.length > 1 ? { timeSlots: slots } : {}),
    ...(activity ? { activity, classType: ACTIVITY_TYPE[activity] } : {}),
    ...(instructor ? { instructor } : {}),
    ...(exam ? { finalExam: { day: '', startTime: '', endTime: '', date: exam } } : {}),
  };
};

/** The form's fields for a saved course, to edit it. */
export const draftFromCourse = (c: Course): ManualDraft => {
  const own = c.timeSlots && c.timeSlots.length > 0 ? c.timeSlots : null;
  const slots: SlotDraft[] = own
    ? own.map((s) => ({ days: [...s.days], startTime: s.startTime, endTime: s.endTime, location: s.location ?? '' }))
    : c.days.length > 0 || c.startTime || c.endTime
      ? [{ days: [...c.days], startTime: c.startTime, endTime: c.endTime, location: c.location ?? '' }]
      : [{ ...emptySlot(), location: c.location ?? '' }];
  return {
    code: c.code,
    name: c.name,
    section: c.section === NO_SECTION ? '' : c.section,
    hours: c.hours ?? '',
    activity: c.activity ?? '',
    instructor: c.instructor ?? '',
    examPeriod: c.finalExam?.date ?? '',
    slots,
  };
};

/**
 * The course list after an import: the imported sections, then the hand-added ones (an import
 * never brings those back, so they would otherwise be lost).
 */
export const mergeImport = (previous: Course[], imported: Course[]): Course[] => {
  const ids = new Set(imported.map((c) => c.id));
  return [...imported, ...previous.filter((c) => isManualCourse(c) && !ids.has(c.id))];
};
