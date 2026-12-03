/**
 * Turns homework, quizzes and deadlines found on Blackboard (its calendar feed or its emails in
 * Outlook) into tasks, and keeps them in step with Blackboard, without ever fighting the student:
 *
 * - A new item due in the future becomes a task, with a reminder one day before. A "New
 *   Assignment" email without a due date becomes a task without a date (only from recent emails,
 *   so old, already-submitted homework does not flood in); the date is filled in later.
 * - Each item is linked to its task once (`links`, saved with the tasks). A linked item is never
 *   added again, so a task the student deleted stays deleted.
 * - When Blackboard moves a due date, the task moves too, unless the student already changed the
 *   task's date or time themselves (or ticked it off).
 * - The same homework seen twice (in the calendar and in an email, or a task the student typed
 *   in before) is recognised by its title, course and due day, and linked instead of duplicated.
 *   Two calendar entries are always two things (the calendar lists each item once), so they never
 *   share a task, even with the same title and day (one survey per course).
 * - QU's calendar feed names no course; an email about the same item fills it in, and fills in
 *   the date of a task that had none. Only on tasks the app added itself.
 *
 * Task ids are made from the item's key, so a reminder scheduled by the background check and the
 * task added later by the app use the same id.
 *
 * No app imports (types only), so the tests can run it in Node.
 */
import type { ReminderOffset, Task } from '../tasks';

export type ItemKind = 'assignment' | 'test' | 'other';

export interface FoundItem {
  /** Stable and unique per item: 'ics:<uid>' for the calendar feed, 'mail:<...>' for emails. */
  key: string;
  title: string;
  /** The student's course code (or Blackboard's own code when it matched none of theirs). */
  courseCode?: string;
  /** The course as Blackboard names it (kept in the notes when there is no course code). */
  courseName?: string;
  /** Due instant, ms (for an all-day item: local midnight of the day). Null: no due date yet. */
  due: number | null;
  allDay: boolean;
  kind: ItemKind;
  /** When the email it came from arrived (ms); undated items are only taken from recent emails. */
  received?: number;
  /**
   * Read from an instructor's announcement: its title is the instructor's own words ("Online
   * Quiz"), so it may also match a calendar entry of the same kind at about the same time.
   */
  loose?: boolean;
}

/** What was last written to the linked task, to tell a Blackboard change from the student's own. */
export interface Link {
  taskId: string;
  date?: string;
  time?: string;
}

export type Links = Record<string, Link>;

export interface MergeResult {
  tasks: Task[];
  links: Links;
  /** New tasks (also in `tasks`). */
  added: Task[];
  /** Tasks Blackboard changed: date or time moved, or a missing date or course filled in. */
  updated: Task[];
  /** Whether `tasks` or `links` differ from what was passed in. */
  changed: boolean;
}

export const DEFAULT_REMINDER: ReminderOffset = '1d';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Undated items only come from emails this recent. */
export const UNDATED_MAX_AGE_MS = 7 * DAY_MS;
/** An announcement and a calendar entry this close in time can be the same test. */
const LOOSE_WINDOW_MS = 3 * 60 * 60 * 1000;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** The due instant as the task's local date and time (no time for an all-day item); empty without a due date. */
export const dueParts = (item: Pick<FoundItem, 'due' | 'allDay'>): { date?: string; time?: string } => {
  if (item.due === null || !Number.isFinite(item.due)) return {};
  const d = new Date(item.due);
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return item.allDay ? { date } : { date, time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
};

/** FNV-1a, two seeds, base 36: a short id that is the same for the same key on every run. */
export const stableHash = (s: string): string => {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
};

export const taskIdFor = (key: string): string => `bb-${stableHash(key)}`;

/**
 * A title reduced to what matters for "is this the same homework": lower case, Arabic letter
 * forms folded (أ إ آ → ا, ة → ه, ى → ي), diacritics, tatweel, direction marks and punctuation
 * removed, Arabic-Indic digits made Western.
 */
export const normalizeTitle = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    // Letters and digits stay (Latin, Arabic); everything else, Arabic punctuation too, is a space.
    .replace(/[^a-z0-9À-ɏء-غف-يٮ-ۓ]+/g, ' ')
    .trim();

const TEST_WORDS = /(?:^|[^a-z])(quiz|quizzes|test|tests|exam|exams|midterm|mid term|final exam|assessment)(?![a-z])|اختبار|امتحان|كويز/;
const ASSIGNMENT_WORDS =
  /(?:^|[^a-z])(assignment|assignments|homework|hw|project|report|submission|lab|essay|task|exercise|presentation)(?![a-z])|واجب|تكليف|مشروع|تقرير|بحث|تسليم|نشاط|تمرين/;

/** A test, an assignment, or something else, from the words in the text (English and Arabic). */
export const kindOf = (text: string): ItemKind => {
  const t = normalizeTitle(text);
  if (TEST_WORDS.test(t)) return 'test';
  if (ASSIGNMENT_WORDS.test(t)) return 'assignment';
  return 'other';
};

const dayDistance = (a: string, b: string): number => {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round(Math.abs(Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / DAY_MS);
};

const sameCourse = (t: Task, item: FoundItem) => !t.courseCode || !item.courseCode || t.courseCode === item.courseCode;

/**
 * A task that is clearly this item already.
 * - Same title, same or no course, and due within a day (or, for an item without a date, any
 *   open task; for a dated item, also a Blackboard task still waiting for its date).
 * - An announcement may instead match the one Blackboard task without a course, of the same kind,
 *   due within a few hours of it.
 * Tasks already holding a calendar entry are skipped for another calendar entry (`icsTasks`).
 */
const findSame = (tasks: readonly Task[], item: FoundItem, icsTasks: ReadonlySet<string>): Task | undefined => {
  const usable = (t: Task) => !(item.key.startsWith('ics:') && icsTasks.has(t.id));
  const title = normalizeTitle(item.title);
  const { date } = dueParts(item);
  if (title) {
    const exact = tasks.find((t) => {
      if (!usable(t) || normalizeTitle(t.title) !== title || !sameCourse(t, item)) return false;
      if (!date) return !t.done;
      if (!t.date) return t.source === 'blackboard' && !t.done;
      return dayDistance(t.date, date) <= 1;
    });
    if (exact) return exact;
  }
  if (!item.loose || item.due === null || item.kind === 'other') return undefined;
  const due = item.due;
  const near = tasks.filter((t) => {
    if (!usable(t) || t.source !== 'blackboard' || t.courseCode || t.done || !t.date) return false;
    if (kindOf(t.title) !== item.kind) return false;
    const [y, m, d] = t.date.split('-').map(Number);
    const [h, mi] = (t.time ?? '23:59').split(':').map(Number);
    return Math.abs(new Date(y, m - 1, d, h, mi).getTime() - due) <= LOOSE_WINDOW_MS;
  });
  // Two calendar tests near the same time: no way to tell which one it is.
  return near.length === 1 ? near[0] : undefined;
};

/** The task a new item becomes. */
export const taskFromItem = (item: FoundItem, now: number, reminder: ReminderOffset | null = DEFAULT_REMINDER): Task => {
  const { date, time } = dueParts(item);
  return {
    id: taskIdFor(item.key),
    title: item.title.trim(),
    notes: !item.courseCode && item.courseName ? item.courseName.trim() : undefined,
    date,
    time,
    // A reminder needs a date; an undated task gets one when its date is filled in.
    reminder: date ? reminder : null,
    repeat: 'none',
    courseCode: item.courseCode,
    done: false,
    createdAt: new Date(now).toISOString(),
    source: 'blackboard',
  };
};

/**
 * What the item can fill in on a task the app added: a missing course, and a missing date (with
 * the default reminder). Null when there is nothing to fill.
 */
const fillIn = (task: Task, item: FoundItem, reminder: ReminderOffset | null): Task | null => {
  if (task.source !== 'blackboard') return null;
  let next = task;
  if (!task.courseCode && item.courseCode) next = { ...next, courseCode: item.courseCode, notes: task.notes === item.courseName ? undefined : task.notes };
  const { date, time } = dueParts(item);
  if (!task.date && date && !task.done) next = { ...next, date, time, reminder: task.reminder ?? reminder };
  // An instructor announcing a test gives its start time; the calendar gives when it closes. The
  // student needs the start: the earlier time on the same day wins.
  else if (item.loose && item.kind === 'test' && !task.done && task.date === date && time && task.time && time < task.time) {
    next = { ...next, time };
  }
  return next === task ? null : next;
};

/** Calendar entries first (they give the title and the date), then emails: dated, soonest first, then undated. */
const mergeOrder = (a: FoundItem, b: FoundItem): number => {
  const src = (i: FoundItem) => (i.key.startsWith('ics:') ? 0 : 1);
  return src(a) - src(b) || (a.due ?? Infinity) - (b.due ?? Infinity);
};

/**
 * Applies the items found on Blackboard to the tasks. Pure: returns new arrays and objects, and
 * the inputs are left as they were.
 */
export function mergeFound(
  tasks: readonly Task[],
  links: Readonly<Links>,
  items: readonly FoundItem[],
  now: number,
  reminder: ReminderOffset | null = DEFAULT_REMINDER,
): MergeResult {
  let list = [...tasks];
  const nextLinks: Links = { ...links };
  const added: Task[] = [];
  const updated = new Map<string, Task>();
  let changed = false;
  const icsTasks = new Set(
    Object.entries(links)
      .filter(([key]) => key.startsWith('ics:'))
      .map(([, l]) => l.taskId),
  );
  const seen = new Set<string>();

  const replace = (next: Task) => {
    list = list.map((t) => (t.id === next.id ? next : t));
    // A task added in this run stays in `added` with its latest content.
    const i = added.findIndex((t) => t.id === next.id);
    if (i >= 0) added[i] = next;
    else updated.set(next.id, next);
    changed = true;
  };

  // So an email finds the task its calendar entry (or its dated twin email) made.
  const ordered = [...items].sort(mergeOrder);
  for (const item of ordered) {
    if (!item.key || seen.has(item.key) || !item.title.trim()) continue;
    if (item.due !== null && !Number.isFinite(item.due)) continue;
    seen.add(item.key);
    const { date, time } = dueParts(item);
    const link = nextLinks[item.key];

    if (link) {
      const task = list.find((t) => t.id === link.taskId);
      // Deleted by the student: it stays deleted.
      if (!task) continue;
      let next = fillIn(task, item, reminder) ?? task;
      const untouched = !task.done && task.date === link.date && task.time === link.time;
      if (date && untouched && (task.date !== date || task.time !== time)) next = { ...next, date, time };
      if (next !== task) {
        replace(next);
        nextLinks[item.key] = { taskId: task.id, date: next.date, time: next.time };
      }
      continue;
    }

    if (item.due === null) {
      // Undated: only from a recent email.
      if (item.received === undefined || item.received < now - UNDATED_MAX_AGE_MS) continue;
    } else {
      // Past items are neither added nor linked: nothing to do for them.
      const dueEnd = item.allDay ? item.due + DAY_MS : item.due;
      if (dueEnd <= now) continue;
    }

    const id = taskIdFor(item.key);
    const existing = list.find((t) => t.id === id) ?? findSame(list, item, icsTasks);
    if (existing) {
      const next = fillIn(existing, item, reminder);
      if (next) replace(next);
      const task = next ?? existing;
      nextLinks[item.key] = { taskId: task.id, date: task.date, time: task.time };
      if (item.key.startsWith('ics:')) icsTasks.add(task.id);
      changed = true;
      continue;
    }

    const task = taskFromItem(item, now, reminder);
    list = [...list, task];
    nextLinks[item.key] = { taskId: task.id, date: task.date, time: task.time };
    if (item.key.startsWith('ics:')) icsTasks.add(task.id);
    added.push(task);
    changed = true;
  }

  return { tasks: list, links: nextLinks, added, updated: [...updated.values()], changed };
}

/** Rebuilds saved links field by field, so a damaged save cannot break the merge. */
export const readLinks = (raw: unknown): Links => {
  const out: Links = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object') continue;
    const l = v as Record<string, unknown>;
    if (typeof l.taskId !== 'string' || !l.taskId) continue;
    out[key] = {
      taskId: l.taskId,
      date: typeof l.date === 'string' ? l.date : undefined,
      time: typeof l.time === 'string' ? l.time : undefined,
    };
  }
  return out;
};
