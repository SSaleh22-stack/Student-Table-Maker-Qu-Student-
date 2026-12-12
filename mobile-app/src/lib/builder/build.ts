/**
 * The timetable builder: from the courses a student picks and what they prefer, the clash-free
 * timetables, best first.
 *
 * HARD RULES (a timetable that breaks one is never offered)
 * - No two classes at the same time.
 * - Each course is taken one way: a lecture with one of each lab or tutorial listed under it
 *   (linked.ts).
 * - No two finals in the same exam period (registration blocks it).
 * - Open sections only, unless the student allows closed ones (they can't be registered online
 *   unless they open).
 * - Locked sections are always used, and the times the student is busy stay free.
 * - A course with an instructor marked "only" is taken with one of their sections (its labs and
 *   tutorials may have someone else).
 * - At most `maxHours` credit hours.
 *
 * WHICH COURSES GO IN
 * When the picked courses fit within `maxHours` (or there is no max), every timetable has all of
 * them. Otherwise the builder chooses: must-have courses (and courses with a locked section) are
 * always in, and every credit hour short of the max counts against a timetable, so a clearly
 * nicer timetable can come first with an hour or three fewer, but not by dropping half the
 * courses. When the courses that must go in can't all fit together, the builder says why
 * (`problems`) and offers the closest timetables, each naming the courses it leaves out
 * (`relaxed`).
 *
 * BEST FIRST
 * Each timetable gets a score (lower is better) from its days on campus, the waiting between
 * classes, and the student's preferences: start and finish times, a break around noon, the most
 * class time in a day, instructors to prefer or avoid in a course. With no preference set, fewer days and
 * shorter waits still come first.
 *
 * SAME TIMES
 * Sections that meet at exactly the same times (another instructor or room) make the same
 * timetable: it is offered once, with the best of them (a preferred instructor, an open section)
 * and the others listed as alternatives.
 *
 * Plain functions with no app imports, so the Node tests can run them.
 */
import { creditHours, examKeyOf, slotsOf, toMinutes } from '../sectionTimes.ts';
import type { Course } from '../types.ts';
import { courseOptions } from './linked.ts';

/** A time the student can't attend: a whole day is 0–1440. Minutes after midnight. */
export interface BusyTime {
  day: string;
  start: number;
  end: number;
}

export interface BuilderPrefs {
  /** Rather no class before this time (minutes after midnight) */
  startAfter: number | null;
  /** Rather no class after this time */
  endBefore: number | null;
  /** Fewer days on campus */
  fewerDays: boolean;
  /** Short waits between classes */
  shortGaps: boolean;
  /** A free half hour between 11:30 and 1:30 (prayer, lunch) */
  noonBreak: boolean;
  /** Rather no more than this many hours of class in one day */
  maxDailyHours: number | null;
  /** Instructors the student chose for certain courses */
  instructors: InstructorChoice[];
}

/** For one course: take only this instructor's sections, prefer them, or avoid them. */
export type InstructorPick = 'only' | 'prefer' | 'avoid';

export interface InstructorChoice {
  /** The course code */
  code: string;
  /** The instructor's name, spaces tidied (`instructorName`) */
  name: string;
  pick: InstructorPick;
}

export interface BuilderInput {
  /** Every section in the app, in the portal's order (AppData `courses`) */
  sections: Course[];
  /** The course codes the student picked */
  codes: string[];
  /** Picked courses that are always in, when not every picked course goes in */
  must: string[];
  /** Section ids that must be used */
  locked: string[];
  maxHours: number | null;
  allowClosed: boolean;
  busy: BusyTime[];
  prefs: BuilderPrefs;
}

export interface TimetableStats {
  /** Days with at least one class */
  days: number;
  /** Teaching days (Sunday to Thursday) with no class */
  freeDays: string[];
  /** The earliest class of the week and the latest end, in minutes; null without timed classes */
  firstStart: number | null;
  lastEnd: number | null;
  /** Waiting between classes, in minutes (only waits of GAP_FREE minutes or more count) */
  gapMinutes: number;
  hours: number;
  /** Days that start before `startAfter` / end after `endBefore` */
  earlyDays: number;
  lateDays: number;
  /** Days with classes and no free half hour around noon (only counted when asked for) */
  noNoonBreak: number;
  /** Days with more class than `maxDailyHours` */
  heavyDays: number;
  /** Sections with a preferred / avoided instructor, and closed sections */
  liked: number;
  avoided: number;
  closed: number;
}

export interface Suggestion {
  /** Stable id: the section ids */
  key: string;
  /** The sections to put in the timetable */
  sections: Course[];
  /** For courses with other sections at exactly the same times: those sections */
  alternatives: { code: string; options: Course[][] }[];
  /** Picked courses in this timetable, and those left out, in the portal's order */
  included: string[];
  left: string[];
  stats: TimetableStats;
  /** Lower is better */
  score: number;
}

/** A choice of the student's that narrows a course's options: a busy time, a locked section, an
 * instructor marked "only", or leaving closed sections out. */
export type Narrowing = 'busy' | 'locked' | 'lecturer' | 'closed';

/** Why a course has no way to take it. */
export type NoOptionReason = 'closed' | 'locked' | 'lecturer' | 'busy' | 'none';

export type Problem =
  /** A course with no way to take it: every section closed, locked sections that don't go
   * together, no section of the "only" instructor that fits, every option at a busy time, or no
   * sections at all */
  | { kind: 'noOption'; code: string; reason: NoOptionReason }
  /** Two courses that never fit together: their classes always clash, or their finals share a
   * period. `unless`: the student's own choices that keep them apart; changing any one of them lets
   * them fit (all of them together when `all` is true). Empty when nothing the student chose would help. */
  | { kind: 'pair'; a: string; b: string; reason: 'time' | 'exam'; unless: Narrowing[]; all: boolean }
  /** The must-have courses alone are over the max hours */
  | { kind: 'mustHours'; hours: number; max: number }
  /** None of the above, but the courses still can't all fit together */
  | { kind: 'together' };

export interface BuildResult {
  /** Best first (score), at most KEEP */
  suggestions: Suggestion[];
  /** Not every picked course goes in (they are over the max hours) */
  poolMode: boolean;
  /** Nothing fits the courses that must go in: the suggestions leave some of them out */
  relaxed: boolean;
  /** Why nothing fits (only when `relaxed` or there are no suggestions) */
  problems: Problem[];
  /** The search stopped early (too many combinations): the best found so far */
  partial: boolean;
}

/** Teaching days, in week order. */
export const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'] as const;
const ALL_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_INDEX = new Map(ALL_DAYS.map((d, i) => [d, i]));

/** Shorter waits between classes are just the walk to the next room. */
export const GAP_FREE = 20;
/** "A break around noon": a free stretch of `need` minutes between `from` and `to`. */
export const NOON = { from: 11 * 60 + 30, to: 13 * 60 + 30, need: 30 };

/** Score weights, in points (about one point per minute of waiting when short gaps are asked for). */
const W = {
  day: 40,
  dayPreferred: 150,
  gap: 0.5,
  gapPreferred: 2,
  /** Per minute a day starts before `startAfter` or ends after `endBefore` (two hours early on
   * one day is a bit more than a day on campus, and less than a 3-hour course) */
  early: 1.5,
  late: 1.5,
  /** Per day without a noon break */
  noon: 90,
  /** Per minute of class over `maxDailyHours` in a day */
  overload: 1,
  avoided: 300,
  liked: -100,
  /** Per closed section (when allowed): open ones first */
  closed: 30,
  /** Per credit hour short of the max (when not every picked course goes in): a 3-hour course is
   * worth more than a day on campus, so a course is only left out to save more than that */
  missingHour: 80,
  /** Per course left out that had to go in (relaxed suggestions) */
  dropped: 1000,
};

/** How many timetables are kept, and when the search gives up looking for better ones. */
export const KEEP = 300;
const MAX_NODES = 400_000;
const TIME_BUDGET_MS = 2_000;

export interface SearchLimits {
  maxNodes?: number;
  timeBudgetMs?: number;
  now?: () => number;
}

interface Block {
  day: number;
  start: number;
  end: number;
}

/** One way to take a course, standing for every option that meets at the same times. */
interface Choice {
  code: string;
  hours: number;
  blocks: Block[];
  periods: string[];
  /** The best of the same-time options */
  sections: Course[];
  others: Course[][];
  liked: number;
  avoided: number;
  closed: number;
}

interface Slot {
  code: string;
  required: boolean;
  /** Points when the course is left out */
  dropPenalty: number;
  choices: Choice[];
  maxHours: number;
  maxLiked: number;
}

/** Instructor names compared without extra spaces. */
export const instructorName = (name?: string) => (name ?? '').trim().replace(/\s+/g, ' ');
const norm = instructorName;

/** A course's instructors, each once in the portal's order, with the sections they teach. */
export function instructorsOf(sections: Course[]): { name: string; sections: Course[] }[] {
  const map = new Map<string, Course[]>();
  for (const s of sections) {
    const name = norm(s.instructor);
    if (!name) continue;
    const list = map.get(name);
    if (list) list.push(s);
    else map.set(name, [s]);
  }
  return [...map].map(([name, list]) => ({ name, sections: list }));
}

/** The instructor names chosen with `pick` for one course. */
const chosenNames = (input: BuilderInput, code: string, pick: InstructorPick) =>
  new Set(input.prefs.instructors.filter((c) => c.code === code && c.pick === pick).map((c) => norm(c.name)));

const overlap = (a: Block, b: Block) => a.day === b.day && a.start < b.end && b.start < a.end;

const blocksOf = (sections: Course[]): Block[] =>
  sections
    .flatMap((s) =>
      slotsOf(s).flatMap((slot) =>
        slot.days.flatMap((d) => {
          const day = DAY_INDEX.get(d);
          const start = toMinutes(slot.startTime);
          const end = toMinutes(slot.endTime);
          return day === undefined || end <= start ? [] : [{ day, start, end }];
        }),
      ),
    )
    .sort((a, b) => a.day - b.day || a.start - b.start || a.end - b.end);

const selfClash = (blocks: Block[]) => blocks.some((b, i) => blocks.some((c, j) => j > i && overlap(b, c)));

/** A section's exam slot: QU's period, or another university's date and start time. */
const periodOf = (s: Course): string | null => examKeyOf(s);

/** The exam periods of an option's sections, each once, sorted. */
const periodsOf = (opt: Course[]): string[] => [...new Set(opt.map(periodOf).filter((p): p is string => !!p))].sort();

/** Sections of each course code, in the portal's order, and the codes in that order. */
const byCode = (sections: Course[]) => {
  const map = new Map<string, Course[]>();
  for (const s of sections) {
    const list = map.get(s.code);
    if (list) list.push(s);
    else map.set(s.code, [s]);
  }
  return map;
};

/** A course's credit hours: the lecture carries them (labs show 0). */
const hoursOf = (sections: Course[]) => Math.max(0, ...sections.map(creditHours));

/** Credit hours of the picked courses together. */
export const pickedHours = (sections: Course[], codes: string[]): number => {
  const map = byCode(sections);
  return [...new Set(codes)].reduce((n, code) => n + hoursOf(map.get(code) ?? []), 0);
};

/** Picked codes that still exist, once each, in the portal's order. */
const pickedInOrder = (map: Map<string, Course[]>, codes: string[]) => {
  const picked = new Set(codes);
  return [...map.keys()].filter((code) => picked.has(code));
};

interface Prepared {
  code: string;
  /** The course's sections and every way to take them, before any rule */
  sections: Course[];
  all: Course[][];
  choices: Choice[];
  /** Why there are no choices */
  reason?: NoOptionReason;
  locked: boolean;
  /** An instructor of this course is marked "only" */
  lecturer: boolean;
}

const NONE: ReadonlySet<Narrowing> = new Set();

/** A course's options through the hard rules, stage by stage. `skip` sets some of the student's own
 * choices aside, to tell whether they are what stands in the way. */
function filterOptions(
  sections: Course[],
  all: Course[][],
  input: BuilderInput,
  busy: Block[],
  skip: ReadonlySet<Narrowing> = NONE,
) {
  const lockedIds = new Set(input.locked);
  const lockedHere = sections.filter((s) => lockedIds.has(s.id));
  const withLocks =
    lockedHere.length && !skip.has('locked') ? all.filter((opt) => lockedHere.every((l) => opt.includes(l))) : all;
  // "Only" instructors who still teach this course (a name no longer on the portal is ignored).
  const teaching = new Set(sections.map((s) => norm(s.instructor)));
  const only = [...chosenNames(input, sections[0]?.code ?? '', 'only')].filter((n) => teaching.has(n));
  const withLecturer =
    only.length && !skip.has('lecturer') ? withLocks.filter((opt) => opt.some((s) => only.includes(norm(s.instructor)))) : withLocks;
  const open =
    input.allowClosed || skip.has('closed')
      ? withLecturer
      : withLecturer.filter((opt) => opt.every((s) => s.status !== 'closed' || lockedIds.has(s.id)));
  const fitting = open
    .map((opt) => ({ opt, blocks: blocksOf(opt) }))
    .filter(
      ({ blocks }) => !selfClash(blocks) && (skip.has('busy') || !blocks.some((b) => busy.some((x) => overlap(b, x)))),
    );
  return { lockedHere, only, withLocks, open, fitting };
}

/** Every way to take one course under the hard rules, same-time options merged. */
function prepareCourse(sections: Course[], input: BuilderInput, busy: Block[]): Prepared {
  const code = sections[0]?.code ?? '';
  const liked = chosenNames(input, code, 'prefer');
  const avoided = chosenNames(input, code, 'avoid');

  const all = courseOptions(sections);
  const { lockedHere, only, withLocks, open, fitting } = filterOptions(sections, all, input, busy);
  // Without the "only" instructor: when that is enough for the course to fit, it is the reason.
  const others = only.length ? filterOptions(sections, all, input, busy, new Set<Narrowing>(['lecturer'])) : null;

  const reason: NoOptionReason | undefined =
    fitting.length > 0
      ? undefined
      : all.length === 0
        ? 'none'
        : withLocks.length === 0
          ? 'locked'
          : others && others.fitting.length > 0
            ? 'lecturer'
            : (others ? others.open : open).length === 0
              ? 'closed'
              : 'busy';

  const count = (opt: Course[], names: Set<string>) => opt.filter((s) => names.has(norm(s.instructor))).length;
  const closedCount = (opt: Course[]) => opt.filter((s) => s.status === 'closed').length;

  // Same times, same exam periods and same hours: one choice, with the best option first.
  const groups = new Map<string, { blocks: Block[]; periods: string[]; hours: number; options: Course[][] }>();
  for (const { opt, blocks } of fitting) {
    const periods = periodsOf(opt);
    const hours = hoursOf(opt);
    const sig = `${blocks.map((b) => `${b.day}:${b.start}-${b.end}`).join(',')}|${periods.join(',')}|${hours}`;
    const group = groups.get(sig);
    if (group) group.options.push(opt);
    else groups.set(sig, { blocks, periods, hours, options: [opt] });
  }

  const choices = [...groups.values()].map(({ blocks, periods, hours, options }) => {
    const ranked = options
      .map((opt, i) => ({ opt, i, liked: count(opt, liked), avoided: count(opt, avoided), closed: closedCount(opt) }))
      .sort((a, b) => a.avoided - b.avoided || b.liked - a.liked || a.closed - b.closed || a.i - b.i);
    const best = ranked[0];
    return {
      code,
      hours,
      blocks,
      periods,
      sections: best.opt,
      others: ranked.slice(1).map((r) => r.opt),
      liked: best.liked,
      avoided: best.avoided,
      closed: best.closed,
    };
  });

  return { code, sections, all, choices, reason, locked: lockedHere.length > 0, lecturer: only.length > 0 };
}

/** Day-by-day facts about a set of blocks, and its score. */
function evaluate(dayBlocks: Block[][], picks: Choice[], prefs: BuilderPrefs, missingPoints: number) {
  let days = 0;
  let gap = 0;
  let early = 0;
  let late = 0;
  let earlyDays = 0;
  let lateDays = 0;
  let noNoon = 0;
  let overload = 0;
  let heavyDays = 0;
  let firstStart: number | null = null;
  let lastEnd: number | null = null;
  const freeDays: string[] = [];

  for (let d = 0; d < 7; d++) {
    const list = dayBlocks[d];
    if (list.length === 0) {
      if (d < WEEK.length) freeDays.push(ALL_DAYS[d]);
      continue;
    }
    days++;
    const sorted = [...list].sort((a, b) => a.start - b.start);
    const first = sorted[0].start;
    let last = sorted[0].end;
    let minutes = 0;
    for (let i = 0; i < sorted.length; i++) {
      const b = sorted[i];
      minutes += b.end - b.start;
      if (i > 0) {
        const wait = b.start - last;
        if (wait >= GAP_FREE) gap += wait;
      }
      last = Math.max(last, b.end);
    }
    firstStart = firstStart === null ? first : Math.min(firstStart, first);
    lastEnd = lastEnd === null ? last : Math.max(lastEnd, last);
    if (prefs.startAfter !== null && first < prefs.startAfter) {
      early += prefs.startAfter - first;
      earlyDays++;
    }
    if (prefs.endBefore !== null && last > prefs.endBefore) {
      late += last - prefs.endBefore;
      lateDays++;
    }
    if (prefs.noonBreak) {
      let free = 0;
      let at = NOON.from;
      for (const b of sorted) {
        if (b.end <= at) continue;
        if (b.start >= NOON.to) break;
        free = Math.max(free, Math.min(b.start, NOON.to) - at);
        at = Math.max(at, b.end);
      }
      free = Math.max(free, NOON.to - at);
      if (free < NOON.need) noNoon++;
    }
    if (prefs.maxDailyHours !== null && minutes > prefs.maxDailyHours * 60) {
      overload += minutes - prefs.maxDailyHours * 60;
      heavyDays++;
    }
  }

  const liked = picks.reduce((n, c) => n + c.liked, 0);
  const avoided = picks.reduce((n, c) => n + c.avoided, 0);
  const closed = picks.reduce((n, c) => n + c.closed, 0);
  const hours = picks.reduce((n, c) => n + c.hours, 0);

  const score =
    days * (prefs.fewerDays ? W.dayPreferred : W.day) +
    gap * (prefs.shortGaps ? W.gapPreferred : W.gap) +
    early * W.early +
    late * W.late +
    noNoon * W.noon +
    overload * W.overload +
    avoided * W.avoided +
    liked * W.liked +
    closed * W.closed +
    missingPoints;

  const stats: TimetableStats = {
    days,
    freeDays,
    firstStart,
    lastEnd,
    gapMinutes: gap,
    hours,
    earlyDays,
    lateDays,
    noNoonBreak: noNoon,
    heavyDays,
    liked,
    avoided,
    closed,
  };
  return { score, stats };
}

interface Leaf {
  picks: (Choice | null)[];
  score: number;
  stats: TimetableStats;
}

/**
 * Depth-first search over the courses, keeping the KEEP best timetables. A branch is cut when
 * even its best possible finish can't beat the worst one kept (days, early and late minutes,
 * avoided instructors and left-out courses only ever grow).
 */
function search(
  slots: Slot[],
  opts: { cap: number | null; target: number; prefs: BuilderPrefs },
  limits: SearchLimits,
): { leaves: Leaf[]; partial: boolean } {
  const { cap, target, prefs } = opts;
  const now = limits.now ?? Date.now;
  const maxNodes = limits.maxNodes ?? MAX_NODES;
  const deadline = now() + (limits.timeBudgetMs ?? TIME_BUDGET_MS);
  const dayWeight = prefs.fewerDays ? W.dayPreferred : W.day;

  // What the courses still to place can add at most.
  const restHours: number[] = [];
  const restLiked: number[] = [];
  for (let i = slots.length, h = 0, l = 0; i >= 0; i--) {
    restHours[i] = h;
    restLiked[i] = l;
    if (i > 0) {
      h += slots[i - 1].maxHours;
      l += slots[i - 1].maxLiked;
    }
  }

  const dayBlocks: Block[][] = Array.from({ length: 7 }, () => []);
  const dayFirst: number[] = Array(7).fill(Infinity);
  const dayLast: number[] = Array(7).fill(-Infinity);
  const periodOwner = new Map<string, string>();
  const picks: (Choice | null)[] = slots.map(() => null);
  let hours = 0;
  let liked = 0;
  let avoided = 0;
  let closed = 0;
  let dropped = 0;

  const kept: Leaf[] = [];
  let nodes = 0;
  let stopped = false;

  const worst = () => (kept.length >= KEEP ? kept[kept.length - 1].score : Infinity);

  const missingPoints = (reach: number) => Math.max(0, target - reach) * W.missingHour;

  const bound = (i: number) => {
    let days = 0;
    let early = 0;
    let late = 0;
    for (let d = 0; d < 7; d++) {
      if (dayBlocks[d].length === 0) continue;
      days++;
      if (prefs.startAfter !== null) early += Math.max(0, prefs.startAfter - dayFirst[d]);
      if (prefs.endBefore !== null) late += Math.max(0, dayLast[d] - prefs.endBefore);
    }
    const reach = cap === null ? hours + restHours[i] : Math.min(cap, hours + restHours[i]);
    return (
      days * dayWeight +
      early * W.early +
      late * W.late +
      avoided * W.avoided +
      closed * W.closed +
      (liked + restLiked[i]) * W.liked +
      dropped +
      missingPoints(reach)
    );
  };

  const fits = (c: Choice) => {
    if (cap !== null && hours + c.hours > cap) return false;
    for (const p of c.periods) {
      const owner = periodOwner.get(p);
      if (owner !== undefined && owner !== c.code) return false;
    }
    for (const b of c.blocks) {
      for (const x of dayBlocks[b.day]) if (b.start < x.end && x.start < b.end) return false;
    }
    return true;
  };

  const refreshDay = (d: number) => {
    let first = Infinity;
    let last = -Infinity;
    for (const b of dayBlocks[d]) {
      first = Math.min(first, b.start);
      last = Math.max(last, b.end);
    }
    dayFirst[d] = first;
    dayLast[d] = last;
  };

  const push = (c: Choice) => {
    for (const b of c.blocks) dayBlocks[b.day].push(b);
    for (const b of c.blocks) refreshDay(b.day);
    for (const p of c.periods) periodOwner.set(p, c.code);
    hours += c.hours;
    liked += c.liked;
    avoided += c.avoided;
    closed += c.closed;
  };

  const pop = (c: Choice) => {
    for (const b of c.blocks) dayBlocks[b.day].pop();
    for (const b of c.blocks) refreshDay(b.day);
    for (const p of c.periods) periodOwner.delete(p);
    hours -= c.hours;
    liked -= c.liked;
    avoided -= c.avoided;
    closed -= c.closed;
  };

  const leaf = () => {
    const chosen = picks.filter((c): c is Choice => !!c);
    if (chosen.length === 0) return;
    const { score, stats } = evaluate(dayBlocks, chosen, prefs, dropped + missingPoints(hours));
    if (score >= worst()) return;
    let at = kept.length;
    while (at > 0 && kept[at - 1].score > score) at--;
    kept.splice(at, 0, { picks: [...picks], score, stats });
    if (kept.length > KEEP) kept.pop();
  };

  const dfs = (i: number) => {
    nodes++;
    if (nodes > maxNodes || ((nodes & 1023) === 0 && now() > deadline)) stopped = true;
    if (stopped) return;
    if (bound(i) >= worst()) return;
    if (i === slots.length) {
      leaf();
      return;
    }
    const slot = slots[i];
    for (const c of slot.choices) {
      if (!fits(c)) continue;
      push(c);
      picks[i] = c;
      dfs(i + 1);
      picks[i] = null;
      pop(c);
      if (stopped) return;
    }
    if (!slot.required) {
      dropped += slot.dropPenalty;
      dfs(i + 1);
      dropped -= slot.dropPenalty;
    }
  };

  dfs(0);
  return { leaves: kept, partial: stopped };
}

/** A choice's own cost, used to try the likely-best choices first. */
const roughCost = (c: Choice, prefs: BuilderPrefs) => {
  let cost = c.avoided * W.avoided + c.liked * W.liked + c.closed * W.closed;
  const days = new Set(c.blocks.map((b) => b.day));
  cost += days.size * (prefs.fewerDays ? W.dayPreferred : W.day);
  for (const b of c.blocks) {
    if (prefs.startAfter !== null) cost += Math.max(0, prefs.startAfter - b.start) * W.early;
    if (prefs.endBefore !== null) cost += Math.max(0, b.end - prefs.endBefore) * W.late;
  }
  return cost;
};

/** Required courses first, each with the fewest choices first; optional courses after them. */
const searchOrder = (slots: Slot[]) =>
  [...slots].sort((a, b) => Number(b.required) - Number(a.required) || a.choices.length - b.choices.length);

interface Shape {
  blocks: Block[];
  periods: string[];
}

/** Whether two courses fit together: some option of each with no clash and no shared final. If
 * not, what always stands in the way. */
function pairFit(a: Shape[], b: Shape[]): 'ok' | 'time' | 'exam' {
  let timeOk = false;
  for (const x of a) {
    for (const y of b) {
      if (x.blocks.some((p) => y.blocks.some((q) => overlap(p, q)))) continue;
      timeOk = true;
      if (!x.periods.some((p) => y.periods.includes(p))) return 'ok';
    }
  }
  return timeOk ? 'exam' : 'time';
}

const NARROWINGS: Narrowing[] = ['busy', 'locked', 'lecturer', 'closed'];

/** Why the courses that must go in can't all fit together. */
function diagnose(
  prepared: Prepared[],
  required: Set<string>,
  mustHours: number,
  cap: number | null,
  input: BuilderInput,
  busy: Block[],
): Problem[] {
  const problems: Problem[] = [];
  if (cap !== null && mustHours > cap) problems.push({ kind: 'mustHours', hours: mustHours, max: cap });
  for (const p of prepared) {
    if (required.has(p.code) && p.choices.length === 0) {
      problems.push({ kind: 'noOption', code: p.code, reason: p.reason ?? 'none' });
    }
  }

  // The student's choices that narrow this course.
  const narrows = (n: Narrowing, p: Prepared) =>
    n === 'busy'
      ? busy.length > 0
      : n === 'locked'
        ? p.locked
        : n === 'lecturer'
          ? p.lecturer
          : !input.allowClosed && p.sections.some((s) => s.status === 'closed');
  const shapes = (p: Prepared, skip: ReadonlySet<Narrowing>): Shape[] =>
    filterOptions(p.sections, p.all, input, busy, skip).fitting.map(({ opt, blocks }) => ({ blocks, periods: periodsOf(opt) }));

  const placeable = prepared.filter((p) => required.has(p.code) && p.choices.length > 0);
  for (let i = 0; i < placeable.length; i++) {
    for (let j = i + 1; j < placeable.length; j++) {
      const a = placeable[i];
      const b = placeable[j];
      const reason = pairFit(a.choices, b.choices);
      if (reason === 'ok') continue;
      // Would they fit without one of the student's own choices? Without all of them?
      const active = NARROWINGS.filter((n) => narrows(n, a) || narrows(n, b));
      const fitsWithout = (skip: Narrowing[]) => {
        const set = new Set(skip);
        return pairFit(shapes(a, set), shapes(b, set)) === 'ok';
      };
      const alone = active.filter((n) => fitsWithout([n]));
      const all = alone.length === 0 && active.length > 1 && fitsWithout(active);
      problems.push({ kind: 'pair', a: a.code, b: b.code, reason, unless: all ? active : alone, all });
    }
  }
  if (problems.length === 0) problems.push({ kind: 'together' });
  return problems;
}

/** Leaves to suggestions, sections and courses in the portal's order. */
function toSuggestions(leaves: Leaf[], order: string[], sectionIndex: Map<string, number>): Suggestion[] {
  const rank = new Map(order.map((code, i) => [code, i]));
  const byRank = (a: string, b: string) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0);
  return leaves.map((leaf) => {
    const chosen = leaf.picks.filter((c): c is Choice => !!c);
    const sections = chosen
      .flatMap((c) => c.sections)
      .sort((a, b) => (sectionIndex.get(a.id) ?? 0) - (sectionIndex.get(b.id) ?? 0));
    const included = chosen.map((c) => c.code).sort(byRank);
    const inSet = new Set(included);
    return {
      key: sections.map((s) => s.id).join('|'),
      sections,
      alternatives: chosen
        .filter((c) => c.others.length > 0)
        .sort((a, b) => byRank(a.code, b.code))
        .map((c) => ({ code: c.code, options: c.others })),
      included,
      left: order.filter((code) => !inSet.has(code)),
      stats: leaf.stats,
      score: leaf.score,
    };
  });
}

/** Every clash-free timetable for the picked courses, best first. */
export function buildTimetables(input: BuilderInput, limits: SearchLimits = {}): BuildResult {
  const map = byCode(input.sections);
  const order = pickedInOrder(map, input.codes);
  const sectionIndex = new Map(input.sections.map((s, i) => [s.id, i]));
  const busy: Block[] = input.busy.flatMap((b) => {
    const day = DAY_INDEX.get(b.day);
    return day === undefined || b.end <= b.start ? [] : [{ day, start: b.start, end: b.end }];
  });

  const cap = input.maxHours !== null && input.maxHours > 0 ? input.maxHours : null;
  const totalHours = order.reduce((n, code) => n + hoursOf(map.get(code) ?? []), 0);
  const poolMode = cap !== null && totalHours > cap;

  const prepared = order.map((code) => prepareCourse(map.get(code) ?? [], input, busy));
  const must = new Set(input.must);
  const required = new Set(
    prepared.filter((p) => !poolMode || must.has(p.code) || p.locked).map((p) => p.code),
  );
  const mustHours = order.filter((code) => required.has(code)).reduce((n, code) => n + hoursOf(map.get(code) ?? []), 0);

  const toSlot = (p: Prepared, strict: boolean): Slot => ({
    code: p.code,
    required: strict && required.has(p.code),
    // Relaxed: leaving out a course that had to go in costs much more than any preference.
    dropPenalty: !strict && required.has(p.code) ? W.dropped : 0,
    choices: [...p.choices].sort((a, b) => roughCost(a, input.prefs) - roughCost(b, input.prefs)),
    maxHours: Math.max(0, ...p.choices.map((c) => c.hours)),
    maxLiked: Math.max(0, ...p.choices.map((c) => c.liked)),
  });

  // Courses with no way to take them can only be left out.
  const blocked = prepared.some((p) => required.has(p.code) && p.choices.length === 0);
  const overHours = cap !== null && mustHours > cap;
  const target = poolMode && cap !== null ? cap : totalHours;

  if (!blocked && !overHours) {
    const slots = searchOrder(prepared.map((p) => toSlot(p, true)));
    const { leaves, partial } = search(slots, { cap, target, prefs: input.prefs }, limits);
    if (leaves.length > 0) {
      return {
        suggestions: toSuggestions(leaves, order, sectionIndex),
        poolMode,
        relaxed: false,
        problems: [],
        partial,
      };
    }
  }

  const problems = diagnose(prepared, required, mustHours, cap, input, busy);
  const slots = searchOrder(prepared.filter((p) => p.choices.length > 0).map((p) => toSlot(p, false)));
  const { leaves, partial } = search(slots, { cap, target, prefs: input.prefs }, limits);
  // Only the closest: those leaving out the fewest courses that had to go in.
  const leftOut = (leaf: Leaf) => [...required].filter((code) => !leaf.picks.some((c) => c?.code === code)).length;
  const fewest = Math.min(...leaves.map(leftOut));
  return {
    suggestions: toSuggestions(
      leaves.filter((leaf) => leftOut(leaf) === fewest),
      order,
      sectionIndex,
    ),
    poolMode,
    relaxed: true,
    problems,
    partial,
  };
}

export type SortKey = 'best' | 'days' | 'gaps' | 'start' | 'end' | 'hours';

/** The suggestions in another order; ties keep the best score first. */
export function sortSuggestions(list: Suggestion[], by: SortKey): Suggestion[] {
  const byKey: Record<SortKey, (a: Suggestion, b: Suggestion) => number> = {
    best: () => 0,
    days: (a, b) => a.stats.days - b.stats.days,
    gaps: (a, b) => a.stats.gapMinutes - b.stats.gapMinutes,
    // Latest first class of the week first
    start: (a, b) => (b.stats.firstStart ?? 0) - (a.stats.firstStart ?? 0),
    end: (a, b) => (a.stats.lastEnd ?? 0) - (b.stats.lastEnd ?? 0),
    hours: (a, b) => b.stats.hours - a.stats.hours,
  };
  const cmp = byKey[by];
  return [...list].sort((a, b) => cmp(a, b) || a.score - b.score);
}
