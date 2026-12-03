/**
 * Blackboard's emails (in the student's Outlook) → FoundItems.
 *
 * QU's Blackboard notification emails all start the same way:
 *
 *   1_1_481_CS211_5960                      course id: term, code, section
 *   مفاهيم الخوارزميات_CS 211_5960           course name
 *   Assignment due soon                      what happened (the header)
 *   New Assignment 11/26/26                  the item's name
 *   Due Tuesday, December 15, 2026 11:59:00 PM AST
 *
 * Headers read here: "New Assignment" / "New Test" … (an item without a due date yet: added
 * without one, the merge fills it in later), "Assignment due soon" … (with its due date), and
 * "New announcement from <instructor>", whose first line is the instructor's own subject. An
 * announcement becomes a task only when it is about a test or an assignment and gives a date
 * ("Online Quiz-Wednesday, December 2 at 6:00 PM", "يوم الخميس الموافق ل 03-12-2026 الساعة 5:30 مساء").
 * Dates in the emails are Saudi time (AST, UTC+3, no daylight saving); a date without a year
 * is the one closest to when the email arrived.
 *
 * The item key is the course, title and due day, not the email: the "new assignment" email and
 * the "due soon" email about the same homework meet in the merge by title and course.
 *
 * No app imports, so the tests can run it in Node.
 */
import { kindOf, matchCourse, type CourseRef } from './items.ts';
import { normalizeTitle, type FoundItem, type ItemKind } from './merge.ts';

export interface MailMessage {
  id: string;
  subject: string;
  /** Sender address. */
  from: string;
  fromName: string;
  /** ms */
  received: number;
  /** Plain text. */
  body: string;
}

/** '1_1_481_CS211_5960': Blackboard's course id (letters and number of the code, then the section). */
const COURSE_ID = /(?:^|[^\w])\d+_\d+_\d+_([A-Za-z]{2,6})\s?(\d{2,4}[A-Za-z]?)_(\d+)(?![\w])/;
/** 'مفاهيم الخوارزميات_CS 211_5960': the name before Blackboard's code and section. */
const COURSE_NAME = /^(.*?)_\s*[A-Za-z]{2,6}\s?\d{2,4}[A-Za-z]?_\d+\s*$/;

/** Sent by Blackboard: its own address or name, the university's LMS, or a body with a Blackboard course id. */
export const isBlackboardMail = (m: Pick<MailMessage, 'from' | 'fromName' | 'body'>): boolean => {
  const sender = `${m.from} ${m.fromName}`;
  if (/blackboard|lms\.qu\.edu\.sa|anthology/i.test(sender)) return true;
  if (COURSE_ID.test(m.body.slice(0, 2000))) return true;
  return /no-?reply|do-?not-?reply/i.test(m.from) && /blackboard/i.test(m.body);
};

/** Blackboard's code for the course in an email's text ('CS211'), when it has a course id. */
export const blackboardCourse = (body: string): string | undefined => {
  const id = COURSE_ID.exec(body.slice(0, 2000));
  return id ? `${id[1].toUpperCase()}${id[2].toUpperCase()}` : undefined;
};

const SAUDI_OFFSET_MIN = 180;

const EN_MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
const AR_MONTHS: Record<string, number> = {
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, إبريل: 4, مايو: 5, يونيو: 6, يونيه: 6, يوليو: 7, يوليه: 7,
  أغسطس: 8, اغسطس: 8, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
  // Levantine month names, which some Arabic locales use.
  'كانون الثاني': 1, شباط: 2, آذار: 3, نيسان: 4, أيار: 5, حزيران: 6, تموز: 7, آب: 8, أيلول: 9,
  'تشرين الأول': 10, 'تشرين الثاني': 11, 'كانون الأول': 12,
};

/** Arabic-Indic digits → Western, direction marks removed, so one set of patterns reads everything. */
const plain = (s: string) =>
  s
    .replace(/[‎‏‪-‮⁦-⁩]/g, '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));

const monthOf = (word: string): number | undefined => {
  const w = word.trim();
  const en = /^[A-Za-z]+\.?$/.test(w) ? EN_MONTHS[w.toLowerCase().slice(0, 3)] : undefined;
  // English only as a whole month name or its usual short form ('Dec', 'Sept'), not any word starting so.
  if (en && !/^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\.?$/i.test(w)) return undefined;
  return en ?? AR_MONTHS[w];
};

/** '11:59 PM', '11:59:00 PM', '23:59', '11:59 م', '5:30 مساء'. Null when there is no time. */
const timeIn = (s: string): { h: number; m: number } | null => {
  const t = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.|صباحاً|صباحا|مساءً|مساء|ص|م)?/i.exec(s);
  if (!t) return null;
  let h = Number(t[1]);
  const m = Number(t[2]);
  const mer = (t[3] ?? '').toLowerCase();
  if (h > 23 || m > 59) return null;
  const pm = /^p|^م|^مساء/.test(mer);
  const am = /^a|^ص/.test(mer);
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  return { h, m };
};

export interface FoundDate {
  /** ms */
  at: number;
  allDay: boolean;
}

const valid = (y: number, mo: number, d: number) => y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31;

const saudi = (y: number, mo: number, d: number, time: { h: number; m: number } | null): FoundDate => {
  if (!time) return { at: new Date(y, mo - 1, d).getTime(), allDay: true };
  return { at: Date.UTC(y, mo - 1, d, time.h, time.m) - SAUDI_OFFSET_MIN * 60000, allDay: false };
};

/** A date without a year: the year that puts it closest to `ref`. */
const yearNear = (mo: number, d: number, ref: number): number => {
  const y = new Date(ref + SAUDI_OFFSET_MIN * 60000).getUTCFullYear();
  const best = [y - 1, y, y + 1].map((yy) => ({ yy, gap: Math.abs(Date.UTC(yy, mo - 1, d) - ref) })).sort((a, b) => a.gap - b.gap);
  return best[0].yy;
};

const MONTH_WORD = `([A-Za-z]{3,9}\\.?|${Object.keys(AR_MONTHS).join('|')})`;

interface Candidate {
  index: number;
  length: number;
  y: number;
  mo: number;
  d: number;
}

/** Every date in the text, in order (with the text it covers, for cutting it out of a title). */
const dateCandidates = (s: string, ref: number): Candidate[] => {
  const out: Candidate[] = [];
  const add = (m: RegExpMatchArray, y: number, mo: number, d: number, skip = 0) => {
    if (valid(y, mo, d)) out.push({ index: (m.index ?? 0) + skip, length: m[0].length - skip, y, mo, d });
  };
  // Month name first: 'December 15, 2026', 'Dec 5 2026', 'December 2' (year from the email's date)
  for (const m of s.matchAll(new RegExp(`${MONTH_WORD}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:])(?:,?\\s+(\\d{4}))?`, 'g'))) {
    const mo = monthOf(m[1]);
    // Without a year, only a capitalised English month ('December 2', not 'may 5').
    if (!mo || (!m[3] && /^[a-z]/.test(m[1]))) continue;
    const d = Number(m[2]);
    add(m, m[3] ? Number(m[3]) : yearNear(mo, d, ref), mo, d);
  }
  // Day first: '5 December 2026', '5 ديسمبر، 2026'
  for (const m of s.matchAll(new RegExp(`(\\d{1,2})\\s+${MONTH_WORD}[,،]?\\s+(\\d{4})`, 'g'))) {
    const mo = monthOf(m[2]);
    if (mo) add(m, Number(m[3]), mo, Number(m[1]));
  }
  // ISO: '2026-12-03'
  for (const m of s.matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})/g)) add(m, Number(m[1]), Number(m[2]), Number(m[3]));
  // Numeric, day first as written in Saudi Arabia unless that cannot be: '03-12-2026', '05/12/2026', '2/3/2026'
  for (const m of s.matchAll(/(^|[^\d/-])(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?![\d/-])/g)) {
    let [d, mo] = [Number(m[2]), Number(m[3])];
    const y = m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4]);
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    add(m, y, mo, d, m[1].length);
  }
  // In text order; where two readings overlap, the longer one (sorted first at that place) stays.
  out.sort((a, b) => a.index - b.index || b.length - a.length);
  const kept: Candidate[] = [];
  for (const c of out) {
    const last = kept[kept.length - 1];
    if (!last || c.index >= last.index + last.length) kept.push(c);
  }
  return kept;
};

/** The time written right after a date: ' 11:59 PM', ', at 6:00 PM', ' الساعة 5:30 مساء'. */
const timeAfter = (rest: string): { time: { h: number; m: number } | null; length: number } => {
  const lead = /^[\s,،]*(?:(?:at|في|الساعة|ساعة)\s*)?/i.exec(rest)?.[0] ?? '';
  const t = timeIn(rest.slice(lead.length));
  if (!t) return { time: null, length: 0 };
  const m = /^\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.|صباحاً|صباحا|مساءً|مساء|ص|م)?(?:\s*(?:AST|KSA|GMT\+3))?/i.exec(rest.slice(lead.length));
  return { time: t, length: lead.length + (m?.[0].length ?? 0) };
};

/**
 * The first date (with its time, if one follows it) in a piece of text. `ref` (ms, the email's
 * arrival) picks the year of a date written without one.
 */
export const findDate = (raw: string, ref = Date.now()): FoundDate | null => {
  const s = plain(raw);
  for (const c of dateCandidates(s, ref)) {
    const { time } = timeAfter(s.slice(c.index + c.length));
    return saudi(c.y, c.mo, c.d, time);
  }
  return null;
};

/** The text with its first date and time cut out ('Online Quiz-Wednesday, December 2 at 6:00 PM' → 'Online Quiz-Wednesday,'). */
const withoutDate = (raw: string, ref: number): string => {
  const s = plain(raw);
  const c = dateCandidates(s, ref)[0];
  if (!c) return s;
  const { length } = timeAfter(s.slice(c.index + c.length));
  return `${s.slice(0, c.index)} ${s.slice(c.index + c.length + length)}`;
};

const WEEKDAYS_EN = /\b(sun|mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?)(day)?\b/gi;
/** Whole words only: 'الخميس', 'يوم الأحد', but not the 'احد' inside 'واحد'. */
const WEEKDAYS_AR = /(^|\s)(?:يوم\s+)?(?:ال)?(?:أحد|احد|إثنين|اثنين|ثلاثاء|أربعاء|اربعاء|خميس|جمعة|سبت)(?=\s|$|[,،])/g;

/**
 * An announcement's subject as a task title: the date, the weekday and filler words cut out.
 * 'Online Quiz-Wednesday, December 2 at 6:00 PM' → 'Online Quiz'; 'موعد QUIZ2' → 'QUIZ2'.
 */
export const announcementTitle = (subject: string, ref: number): string => {
  const t = withoutDate(subject, ref)
    .replace(WEEKDAYS_EN, ' ')
    .replace(WEEKDAYS_AR, ' ')
    .replace(/^\s*(?:موعد|تذكير|تنبيه|reminder|important|هام)\s*[:：\-–—]?\s*/i, '')
    .replace(/\s+(?:on|at|في|يوم)\s*$/i, '')
    .replace(/[\s,،:：\-–—|]+$/g, '')
    .replace(/^[\s,،:：\-–—|]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return t;
};

type Header = { kind: 'new' | 'due' | 'announcement'; item?: ItemKind };

const ITEM_WORD = '(assignment|test|quiz|exam|assessment|survey|project|discussion|journal|blog)';

/** The line saying what happened, in Blackboard's own words. */
const readHeader = (line: string): Header | null => {
  const l = line.trim();
  if (/^new announcement from\b/i.test(l) || /^إعلان جديد من/.test(l)) return { kind: 'announcement' };
  let m = new RegExp(`^(?:${ITEM_WORD}\\s+)?(?:is\\s+)?due soon$`, 'i').exec(l);
  if (m) return { kind: 'due', item: itemKindOf(m[1]) };
  m = new RegExp(`^new ${ITEM_WORD}$`, 'i').exec(l);
  if (m) return { kind: 'new', item: itemKindOf(m[1]) };
  if (/^(واجب|اختبار|تقييم|مشروع) جديد$/.test(l)) return { kind: 'new', item: /اختبار|تقييم/.test(l) ? 'test' : 'assignment' };
  if (/(?:موعد الاستحقاق|موعد التسليم) (?:قريب|يقترب)/.test(l)) return { kind: 'due' };
  return null;
};

const itemKindOf = (word?: string): ItemKind | undefined => {
  if (!word) return undefined;
  return /test|quiz|exam|assessment/i.test(word) ? 'test' : /survey|discussion|journal|blog/i.test(word) ? 'other' : 'assignment';
};

/** The body as trimmed lines: links, image placeholders and the "View" button text dropped. */
const linesOf = (body: string): string[] =>
  body
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/<(?:https?|mailto):[^>]*>/gi, ' ')
        .replace(/https?:\/\/\S+/gi, ' ')
        .replace(/\[(?:image|cid)[^\]]*\]/gi, ' ')
        .replace(/[ \t ]+/g, ' ')
        .trim(),
    )
    .filter((l) => l && !/^(view|عرض|open|فتح)$/i.test(l));

const DUE_LINE = /^(?:due|due date|deadline|تاريخ الاستحقاق|موعد الاستحقاق|موعد التسليم|آخر موعد)\b\s*[:：]?/i;

export interface ParsedEmail {
  /** Blackboard's code ('CS211') and section ('5960'), and the course name it shows. */
  code?: string;
  courseName?: string;
  header: Header;
  title: string;
  due: FoundDate | null;
}

/** Reads one Blackboard email. Null for emails that are not one of the notifications above. */
export const parseBlackboardEmail = (m: Pick<MailMessage, 'subject' | 'body' | 'received'>): ParsedEmail | null => {
  const lines = linesOf(plain(m.body));
  const idAt = lines.findIndex((l) => COURSE_ID.test(l));
  const id = idAt >= 0 ? COURSE_ID.exec(lines[idAt]) : null;
  const code = id ? `${id[1].toUpperCase()}${id[2].toUpperCase()}` : undefined;
  const nameLine = idAt >= 0 ? lines[idAt + 1] : undefined;
  const courseName = nameLine ? COURSE_NAME.exec(nameLine)?.[1]?.trim() || undefined : undefined;

  const from = idAt >= 0 ? idAt + 1 : 0;
  let at = -1;
  let header: Header | null = null;
  for (let i = from; i < lines.length && i < from + 6; i++) {
    header = readHeader(lines[i]);
    if (header) {
      at = i;
      break;
    }
  }
  if (!header) return null;
  const title = lines[at + 1]?.trim() ?? '';
  if (!title) return null;

  if (header.kind === 'announcement') {
    const due = findDate(title, m.received) ?? findDate(lines.slice(at + 2).join('\n'), m.received);
    return { code, courseName, header, title: announcementTitle(title, m.received), due };
  }

  let due: FoundDate | null = null;
  for (const l of lines.slice(at + 2, at + 6)) {
    if (DUE_LINE.test(l)) {
      due = findDate(l.replace(DUE_LINE, ''), m.received);
      break;
    }
  }
  return { code, courseName, header, title, due };
};

/** Items in Blackboard's emails; other emails give none. */
export const itemsFromMail = (messages: readonly MailMessage[], courses: readonly CourseRef[]): FoundItem[] => {
  const out = new Map<string, FoundItem>();
  // Newest first: when two emails say different things about one item, the newest wins.
  for (const m of [...messages].sort((a, b) => b.received - a.received)) {
    if (!isBlackboardMail(m)) continue;
    const p = parseBlackboardEmail(m);
    if (!p) continue;
    let kind: ItemKind;
    if (p.header.kind === 'announcement') {
      // Only announcements about a test or an assignment, with a date.
      kind = kindOf(`${p.title}\n${m.body}`);
      if (kind === 'other' || !p.due) continue;
    } else {
      if (p.header.kind === 'due' && !p.due) continue;
      kind = p.header.item ?? kindOf(p.title);
    }
    const title = p.title || (kind === 'test' ? 'Quiz' : 'Assignment');
    const course = matchCourse([p.code, p.courseName].filter(Boolean).join(' '), courses);
    const courseCode = course?.code ?? p.code;
    const day = p.due ? new Date(p.due.at + SAUDI_OFFSET_MIN * 60000).toISOString().slice(0, 10) : 'nodate';
    const key = `mail:${courseCode ?? '-'}:${normalizeTitle(title)}:${day}`;
    if (out.has(key)) continue;
    out.set(key, {
      key,
      title,
      courseCode,
      courseName: p.courseName,
      due: p.due ? p.due.at : null,
      allDay: p.due ? p.due.allDay : false,
      kind,
      received: m.received,
      loose: p.header.kind === 'announcement' || undefined,
    });
  }
  return [...out.values()];
};
