/**
 * The student's registered timetable, as Al Baha University's portal shows it (Ellucian Banner 8,
 * banner.bu.edu.sa, the university's own page after signing in). One table, a row per lecture,
 * sorted by day, the day's cell spanning its rows:
 *
 *   اليوم | بداية الوقت | نهاية الوقت | الرقم المرجعي للشعبة | المقرر | الشعبة | النوع | اسم المادة | الوحدات | المبنى | الغرفة
 *   الأحد | 08:00 | 09:40 | 13928 | PHYS-1826 | CD1 | عملي/ نظري | فيزياء حاسوبية | 3 | مبنى العلوم الإنسانية | EG-09
 *
 * Built from a student's screenshot (17 December 2026); nobody here has seen the page's code. So
 * the reader goes by the headings, not by positions or class names: any table on the page whose
 * heading row names the times and the course is read, the day spans are spread over their rows,
 * and a section's rows (one per lecture) become one section by its CRN («الرقم المرجعي»). It also
 * takes the forms such a page might use instead: a day row above its lectures, a single «الوقت»
 * cell ("08:00 - 09:40", 12-hour with ص / م), one «المكان» cell, an instructor column, tables
 * inside frames of the same site.
 *
 * Bundled into the portal page by scripts/build-extractor.mjs (window.__quTimetable); the tests run
 * readTimetable in Node. Only type imports and ./guest.ts's dayOf (pure), so both work.
 */
import type { ClassType, Course, TimeSlot } from '../types';

import { dayOf } from './guest.ts';

/** A table cell as the reader needs it: its text, with the spans already spread over the grid. */
export interface Cell {
  text: string;
  header?: boolean;
}

/** A table's rows, each with a cell for every column it covers (rowspan and colspan spread). */
export type Grid = Cell[][];

type Column =
  | 'crn'
  | 'start'
  | 'end'
  | 'time'
  | 'day'
  | 'name'
  | 'code'
  | 'section'
  | 'type'
  | 'hours'
  | 'building'
  | 'room'
  | 'place'
  | 'instructor';

/**
 * Heading words for each column, matched on the heading with its spaces removed (a heading may be
 * broken over lines: «الرقم<br>المرجعي<br>للشعبة»). A heading takes the first column that matches,
 * so «الرقم المرجعي للشعبة» is the CRN before «الشعبة» could claim it, and «اسم المادة» the name
 * before «المادة» (the code on some pages).
 */
const HEADINGS: Array<[Column, RegExp]> = [
  ['crn', /المرجعي|^crn$|^رقمالمرجع/i],
  ['start', /^بداية|^منالساعة$|^من$|^start|^begin|^from$/i],
  ['end', /^نهاية|^إلىالساعة$|^الىالساعة$|^إلى$|^الى$|^end|^to$/i],
  ['time', /^الوقت$|^التوقيت$|^الساعة$|^الموعد$|^time$/i],
  ['day', /^اليوم$|^الأيام$|^الايام$|^الأيّام$|^days?$/i],
  ['name', /^اسم(المادة|المقرر)|^عنوانالمقرر|^title$|^course(title|name)$/i],
  ['code', /^المقرر$|^المادة$|^(رمز|رقم)(المقرر|المادة)$|^course$|^subject$|^coursecode$/i],
  ['section', /^الشعبة$|^شعبة$|^رقمالشعبة$|^section$|^sec\.?$/i],
  ['type', /^النوع$|^النشاط$|^نوع(النشاط|المحاضرة|الشعبة)$|^type$|^scheduletype$|^activity$/i],
  ['hours', /^الوحدات$|^الساعات$|^(عدد)?الساعاتالمعتمدة$|^ساعاتمعتمدة$|^credits?$|^(credit)?hours$|^units$/i],
  ['building', /^المبنى$|^المبني$|^building$/i],
  ['room', /^الغرفة$|^القاعة$|^room$|^classroom$/i],
  ['place', /^المكان$|^الموقع$|^where$|^location$/i],
  ['instructor', /^(اسم)?(المحاضر|المدرس|الأستاذ|الاستاذ|عضوهيئةالتدريس)$|^instructors?$/i],
];

const squeeze = (s: string): string => s.replace(/\s+/g, ' ').trim();
const headingOf = (s: string): string => s.replace(/[\s:：]+/g, '');

function columnOf(heading: string): Column | undefined {
  const h = headingOf(heading);
  if (!h) return undefined;
  return HEADINGS.find(([, re]) => re.test(h))?.[0];
}

/**
 * A heading row: its cells name the times (a start and an end, or one «الوقت») and the course (its
 * code or name), and at least four columns in all. Returns where each column is, or null.
 */
function headingRow(row: Cell[]): Map<Column, number> | null {
  const at = new Map<Column, number>();
  row.forEach((cell, i) => {
    const col = cell ? columnOf(cell.text) : undefined;
    if (col && !at.has(col)) at.set(col, i);
  });
  const times = (at.has('start') && at.has('end')) || at.has('time');
  const course = at.has('code') || at.has('name');
  return times && course && at.size >= 4 ? at : null;
}

const toLatinDigits = (s: string): string =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** "08:00", "8:00 ص", "01:40 م", "1:40 PM", "0800" → "HH:MM" (24-hour); "" when it isn't a time. */
export function clockOf(raw: string): string {
  const s = toLatinDigits(raw).trim();
  const m = s.match(/(\d{1,2})\s*[:.]\s*(\d{2})/) ?? s.match(/^(\d{2})(\d{2})\b/);
  if (!m) return '';
  let h = Number(m[1]);
  const min = Number(m[2]);
  const rest = s.slice((m.index ?? 0) + m[0].length);
  if (/^\s*(م|pm|p\.m\.?|مساء)/i.test(rest) && h < 12) h += 12;
  else if (/^\s*(ص|am|a\.m\.?|صباح)/i.test(rest) && h === 12) h = 0;
  if (h > 23 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** One «الوقت» cell: "08:00 - 09:40", "8:00 am-9:40 am", "من 08:00 إلى 09:40". */
function rangeOf(raw: string): { start: string; end: string } {
  const parts = toLatinDigits(raw)
    .replace(/^\s*من\s*/, '')
    .split(/\s*(?:-|–|—|إلى|الى|to)\s*/i)
    .filter((p) => /\d/.test(p));
  return { start: clockOf(parts[0] ?? ''), end: clockOf(parts[1] ?? '') };
}

/** Banner's day letters: U M T W R F S. */
const BANNER_DAYS: Record<string, string> = { U: 'Sun', M: 'Mon', T: 'Tue', W: 'Wed', R: 'Thu', F: 'Fri', S: 'Sat' };

/** "الأحد", "الإثنين الأربعاء", "ح ث", "UTR", "Sun, Tue" → the days, in the order written. */
export function daysOf(raw: string): string[] {
  const out: string[] = [];
  for (const token of squeeze(raw).split(/[\s,،/\-+&]+/)) {
    if (!token) continue;
    const day = dayOf(token);
    if (day) out.push(day);
    else if (/^[UMTWRFS]{1,7}$/.test(token)) for (const ch of token) out.push(BANNER_DAYS[ch]);
    else if (token === 'و' || /^و/.test(token)) {
      // «الأحد والثلاثاء»
      const d = dayOf(token.slice(1));
      if (d) out.push(d);
    }
  }
  return [...new Set(out)];
}

/** «عملي/ نظري» is both: no single type. */
function classTypeOf(type: string): ClassType | undefined {
  const practical = /عملي|مختبر|معمل|practical|lab/i.test(type);
  const theory = /نظري|محاضرة|theor|lecture/i.test(type);
  if (practical && theory) return undefined;
  if (practical) return 'practical';
  if (theory) return 'theoretical';
  if (/تدريب|تمرين|exercise|tutorial/i.test(type)) return 'exercise';
  return undefined;
}

/** "PHYS- 1826" (the cell wraps after the dash) → "PHYS-1826". */
const codeOf = (raw: string): string => squeeze(raw).replace(/\s*-\s*/g, '-');

/** Nothing written: empty, dashes, or «لا يوجد». */
const blank = (s: string): boolean => !s || /^[-–—_.\s]*$/.test(s) || /^(لا يوجد|لايوجد|غير محدد|TBA)$/i.test(s);

interface Lecture {
  days: string[];
  start: string;
  end: string;
  location: string;
}

interface Section {
  crn: string;
  code: string;
  name: string;
  section: string;
  type: string;
  hours: string;
  instructor: string;
  lectures: Lecture[];
  order: number;
}

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Lectures at the same time and place on several days become one slot with those days. */
function slotsOf(lectures: Lecture[]): TimeSlot[] {
  const slots: TimeSlot[] = [];
  for (const l of lectures) {
    const same = slots.find((s) => s.startTime === l.start && s.endTime === l.end && (s.location ?? '') === l.location);
    if (same) {
      for (const d of l.days) if (!same.days.includes(d)) same.days.push(d);
      same.days.sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b));
    } else {
      slots.push({ days: [...l.days], startTime: l.start, endTime: l.end, location: l.location || undefined });
    }
  }
  // The week's order, as the page lists them
  return slots.sort((a, b) => WEEK.indexOf(a.days[0]) - WEEK.indexOf(b.days[0]) || a.startTime.localeCompare(b.startTime));
}

/** Course in the shape the portal import sends (lib/portal/portal.ts parsePortalMessage checks it). */
type SentCourse = Course & { __originalIndex: number };

function courseOf(s: Section): SentCourse {
  const slots = slotsOf(s.lectures.filter((l) => l.days.length > 0 && l.start && l.end));
  const first = slots[0];
  return {
    id: `${s.code}-${s.section}-${s.crn || s.order}`,
    code: s.code,
    name: s.name || s.code,
    section: s.section,
    hours: s.hours || undefined,
    days: [...new Set(slots.flatMap((x) => x.days))].sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b)),
    startTime: first?.startTime ?? '',
    endTime: first?.endTime ?? '',
    location: first?.location,
    // As the other readers: the slots only when there are several
    timeSlots: slots.length > 1 ? slots : undefined,
    instructor: s.instructor || undefined,
    classType: classTypeOf(s.type),
    activity: s.type || undefined,
    __originalIndex: s.order,
  };
}

/**
 * Every section in these tables (a page's tables, in order). A section's lectures may sit in rows
 * far apart (one per day) or in different tables: they are joined by the CRN, or where the page
 * has none, by the code, section and type.
 */
export function readTimetable(grids: Grid[]): SentCourse[] {
  const sections = new Map<string, Section>();
  /** A table that was only the heading row (kept still above the rows' own table), and its width */
  let headingAbove: { cols: Map<Column, number>; width: number } | null = null;
  for (const grid of grids) {
    let cols: Map<Column, number> | null = null;
    let width = 0;
    let read = 0;
    /** A row with only a day in it, above that day's lectures */
    let dayAbove: string[] = [];
    /** The day of the row above, for a day cell left empty under it (merged by looks, not by a span) */
    let lastDay: string[] = [];
    for (const row of grid) {
      const heads = headingRow(row);
      if (heads) {
        cols = heads;
        width = row.length;
        dayAbove = [];
        lastDay = [];
        continue;
      }
      if (!cols && headingAbove && row.length === headingAbove.width) cols = headingAbove.cols;
      if (!cols) continue;
      const texts = [...new Set(row.map((c) => squeeze(c?.text ?? '')).filter(Boolean))];
      if (texts.length === 1 && daysOf(texts[0]).length > 0 && texts[0].length <= 30) {
        dayAbove = daysOf(texts[0]);
        continue;
      }
      const at = (col: Column): string => {
        const i = cols?.get(col);
        const t = i === undefined ? '' : squeeze(row[i]?.text ?? '');
        return blank(t) ? '' : t;
      };
      const code = codeOf(at('code'));
      const name = at('name');
      if (!code && !name) continue;
      let start = clockOf(at('start'));
      let end = clockOf(at('end'));
      if ((!start || !end) && at('time')) ({ start, end } = rangeOf(at('time')));
      let days = cols.has('day') ? daysOf(at('day')) : [];
      if (!days.length && cols.has('day') && !at('day') && start) days = lastDay;
      if (days.length) lastDay = days;
      const building = at('building');
      const room = at('room');
      // Room first, then the building, the way QU's portal writes it ("5132 كلية اللغات")
      const location = at('place') || [room, building].filter(Boolean).join(' ');
      const crn = at('crn').replace(/\s+/g, '');
      const section = squeeze(at('section'));
      const type = at('type');
      const key = crn || `${code}|${section}|${type}`;
      let s = sections.get(key);
      if (!s) {
        s = { crn, code: code || name, name, section, type, hours: at('hours'), instructor: at('instructor'), lectures: [], order: sections.size };
        sections.set(key, s);
      }
      s.name ||= name;
      s.hours ||= at('hours');
      s.instructor ||= at('instructor');
      s.lectures.push({ days: days.length ? days : dayAbove, start, end, location });
      read++;
    }
    headingAbove = cols && width && read === 0 ? { cols, width } : null;
  }
  return [...sections.values()].map(courseOf);
}

// ── The page side: tables to grids ─────────────────────────────────────────────────────────────

const BLOCK = /^(BR|DIV|P|LI|TR|TABLE|UL|OL|H[1-6])$/;

/** A cell's text with a space where a line breaks (textContent would glue «بداية<br>الوقت»). */
function cellText(el: Node): string {
  let out = '';
  el.childNodes.forEach((n) => {
    if (n.nodeType === 3) out += n.nodeValue ?? '';
    else if (n.nodeType === 1) {
      const tag = (n as Element).tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE') return;
      const block = BLOCK.test(tag);
      out += (block ? ' ' : '') + cellText(n) + (block ? ' ' : '');
    }
  });
  return out.replace(/ /g, ' ');
}

/** A table's own rows (not those of tables inside it), with every span spread. */
export function gridOf(table: HTMLTableElement): Grid {
  const rows = Array.from(table.rows);
  const grid: Grid = [];
  /** Per column, the cell still spanning down and for how many more rows */
  const down: Array<{ cell: Cell; left: number } | undefined> = [];
  for (const tr of rows) {
    const out: Cell[] = [];
    let col = 0;
    const carried = () => {
      while (down[col] && down[col]!.left > 0) {
        out[col] = down[col]!.cell;
        down[col]!.left--;
        col++;
      }
    };
    for (const td of Array.from(tr.cells)) {
      carried();
      const cell: Cell = { text: squeeze(cellText(td)), header: td.tagName === 'TH' };
      const across = Math.min(Math.max(td.colSpan || 1, 1), 50);
      const rowSpan = td.rowSpan === 0 ? rows.length : td.rowSpan || 1;
      const below = Math.min(Math.max(rowSpan, 1), 500) - 1;
      for (let k = 0; k < across; k++) {
        out[col] = cell;
        down[col] = below > 0 ? { cell, left: below } : undefined;
        col++;
      }
    }
    // Spans still running past the row's last cell
    while (col < down.length) {
      if (down[col] && down[col]!.left > 0) {
        out[col] = down[col]!.cell;
        down[col]!.left--;
      }
      col++;
    }
    for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = { text: '' };
    grid.push(out);
  }
  return grid;
}

/** The page's documents: itself and its frames on the same site. */
function documentsOf(doc: Document): Document[] {
  const docs = [doc];
  doc.querySelectorAll('iframe, frame').forEach((f) => {
    try {
      const d = (f as HTMLIFrameElement).contentDocument;
      if (d && !docs.includes(d)) docs.push(d);
    } catch {
      // Another site's frame: not ours to read.
    }
  });
  return docs;
}

/** Every section of the registered timetable on this page (none when it isn't the timetable). */
export function extractTimetableFromDom(doc: Document): SentCourse[] {
  try {
    const grids = documentsOf(doc).flatMap((d) => Array.from(d.querySelectorAll('table')).map((t) => gridOf(t as HTMLTableElement)));
    return readTimetable(grids);
  } catch {
    return [];
  }
}
