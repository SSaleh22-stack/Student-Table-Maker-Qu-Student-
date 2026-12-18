/**
 * Readers for the other universities' academic calendar pages (lib/calendar/sources.ts), each turned
 * into the same CalendarSection shape as Qassim University's (parse.ts). Every page is someone
 * else's site: what is read is treated as untrusted text and size-limited, and a page that changes
 * shape reads as empty (the app then keeps its copy).
 *
 * One undergraduate section per university, holding every term of the current academic year, each
 * event's term added in brackets when its title doesn't say it.
 *
 * Plain functions with no React Native imports, so they run in the Node tests.
 */
import { decode, textOf, type CalendarDate, type CalendarEvent, type CalendarSection } from './parse.ts';

const MAX_TABLES = 24;
const MAX_EVENTS = 200;

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const pad = (n: number | string) => String(n).padStart(2, '0');

/** "٢٣" → "23" */
const westernDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** "2026-08-23", or null for a day that doesn't exist. */
function isoOf(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** The Arabic weekday of a date. */
export const weekdayOf = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
};

const dateOf = (iso: string, hijri = ''): CalendarDate => ({ weekday: weekdayOf(iso), hijri, iso });

/** "1/02/1448" or "1448/2/1" → "1448/02/01" */
const hijriOf = (text: string): string => {
  const t = westernDigits(text);
  const a = t.match(/(14\d\d)\/(\d{1,2})\/(\d{1,2})/);
  if (a) return `${a[1]}/${pad(a[2])}/${pad(a[3])}`;
  const b = t.match(/(\d{1,2})\/(\d{1,2})\/(14\d\d)/);
  return b ? `${b[3]}/${pad(b[2])}/${pad(b[1])}` : '';
};

/**
 * A holiday by its title. A request, a grades deadline or the return to class after one
 * («استئناف الدراسة بعد إجازة عيد الفطر») isn't one.
 */
const isHoliday = (title: string) => /إجازة|عطلة/.test(title) && !/طلب|تقديم|رصد|تسليم|تأجيل|استئناف|العودة|بعد إجازة|بداية الدراسة/.test(title);

/** "الفصل الدراسي الثاني" from text around a table; '' when none. */
function termNameIn(text: string): string {
  const all = [...text.matchAll(/الفصل\s*(?:الدراسي\s*)?(الأول|الثاني|الصيفي)/g)];
  const last = all[all.length - 1];
  return last ? `الفصل الدراسي ${last[1]}` : '';
}

/** The event's title with its term in brackets, unless it names its term already or is a holiday. */
const withTerm = (title: string, term: string) =>
  term && !isHoliday(title) && !title.startsWith('بداية') && !/(ال|لل)فصل\s+(الدراسي\s+)?(الأول|الثاني|الصيفي)|الصيفي/.test(title) ? `${title} (${term.replace('الدراسي ', '')})` : title;

/**
 * A start event of a term ("بداية الفصل الدراسي الأول") listed with the term's last day as its end
 * is a start, not a window that closes.
 */
const event = (title: string, start: CalendarDate, end: CalendarDate | null): CalendarEvent => ({
  title,
  start,
  end: end && end.iso > start.iso && !/^بداية (الفصل|الدراسة)/.test(title) ? end : undefined,
  holiday: isHoliday(title),
});

/**
 * An event typed into the app from a university's official file (sources.ts copies): Gregorian
 * dates only, weekdays worked out, holidays by title.
 */
export const copiedEvent = (title: string, start: string, end?: string): CalendarEvent => event(title, dateOf(start), end ? dateOf(end) : null);

/** The year's one section; an event listed under two terms (the next year's start) once. */
export function yearSection(title: string, events: CalendarEvent[]): CalendarSection[] {
  const seen = new Set<string>();
  const once = events.filter((e) => {
    const key = `${e.start.iso}|${e.title.replace(/\s+/g, '')}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return once.length ? [{ title, kind: 'undergrad', events: once.slice(0, MAX_EVENTS) }] : [];
}

/** Visible text before a position (the last 400 characters), for a table's heading. */
const textBefore = (html: string, index: number, chars = 2000) =>
  decode(
    html
      .slice(Math.max(0, index - chars), index)
      .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(-400);

/** A title without the page's footnote marks ("أسبوع التعزيز الأكاديمي *"). */
const cleanTitle = (title: string) => title.replace(/[\s*📌]+$/u, '').replace(/^[\s📌]+/u, '').trim();

const cellsOf = (rowHtml: string) => rowHtml.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) ?? [];

/**
 * King Saud University: «الجدول الزمني للحركات الأكاديمية» (https://dar.ksu.edu.sa/ar/academictable),
 * one table per term (title, start, end), dates as "الأحد<br>26 /07 /2026 م".
 */
export function parseKsuCalendar(html: string): CalendarSection[] {
  const dateIn = (cell: string): CalendarDate | null => {
    const t = westernDigits(textOf(cell));
    const g = t.match(/(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/);
    const iso = g ? isoOf(Number(g[3]), Number(g[2]), Number(g[1])) : null;
    return iso ? dateOf(iso) : null;
  };
  const events: CalendarEvent[] = [];
  let year = '';
  for (const m of [...html.matchAll(/<table\b[\s\S]*?<\/table>/gi)].slice(0, MAX_TABLES)) {
    const before = textBefore(html, m.index ?? 0);
    const term = termNameIn(before);
    year ||= before.match(/للعام الدراسي\s*(\d{4}\s*\/\s*\d{4})/)?.[1]?.replace(/\s+/g, '') ?? '';
    for (const row of m[0].match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
      const [titleCell, startCell, endCell] = cellsOf(row);
      if (!titleCell) continue;
      // The term's start is one merged row: «بداية الفصل الدراسي الأول - الأحد 23 /08 /2026م».
      if (!startCell) {
        const start = dateIn(titleCell);
        const title = cleanTitle(textOf(titleCell).split(/\s+-\s+/)[0] ?? '');
        if (start && title.startsWith('بداية')) events.push(event(title, start, null));
        continue;
      }
      const title = cleanTitle(textOf(titleCell));
      const start = dateIn(startCell);
      if (!title || !start) continue;
      events.push(event(withTerm(title, term), start, endCell ? dateIn(endCell) : null));
    }
  }
  return yearSection(`التقويم الأكاديمي للعام الدراسي ${year ? `${year}م` : ''} — المرحلة الجامعية`.replace('  ', ' '), events);
}

/**
 * Prince Sattam bin Abdulaziz University: https://www.psau.edu.sa/dar/ar/academic-calendar, one
 * table per term: the step, then the start's weekday, Hijri and Gregorian date ("2026/08/23"), then
 * the end's. A start written "الخميس (نهاية الدوام)" begins after that day's classes.
 */
export function parsePsauCalendar(html: string): CalendarSection[] {
  const dateIn = (weekdayCell: string, hijriCell: string, gregCell: string): CalendarDate | null => {
    const g = westernDigits(textOf(gregCell)).match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
    const iso = g ? isoOf(Number(g[1]), Number(g[2]), Number(g[3])) : null;
    return iso ? dateOf(iso, hijriOf(textOf(hijriCell))) : null;
  };
  const events: CalendarEvent[] = [];
  let year = '';
  for (const m of [...html.matchAll(/<table\b[\s\S]*?<\/table>/gi)].slice(0, MAX_TABLES)) {
    const term = termNameIn(textBefore(html, m.index ?? 0));
    for (const row of m[0].match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
      const c = cellsOf(row);
      if (c.length < 9) continue;
      const [step = '', , startDay = '', startH = '', startG = '', , endDay = '', endH = '', endG = ''] = c;
      if (/<th\b/i.test(step)) continue;
      let title = cleanTitle(textOf(step));
      const start = dateIn(startDay, startH, startG);
      if (!title || !start) continue;
      if (/نهاية (ال)?دوام/.test(textOf(startDay)) && !title.includes('بنهاية دوام')) title += ` بنهاية دوام يوم ${start.weekday}`;
      year ||= start.hijri.slice(0, 4);
      events.push(event(withTerm(title, term), start, dateIn(endDay, endH, endG)));
    }
  }
  return yearSection(`التقويم الأكاديمي للعام الجامعي ${year ? `${year}هـ` : ''} — المرحلة الجامعية`.replace('  ', ' '), events);
}

const GREG_MONTHS: Record<string, number> = {
  يناير: 1,
  فبراير: 2,
  مارس: 3,
  أبريل: 4,
  ابريل: 4,
  إبريل: 4,
  مايو: 5,
  يونيو: 6,
  يوليو: 7,
  أغسطس: 8,
  اغسطس: 8,
  سبتمبر: 9,
  أكتوبر: 10,
  اكتوبر: 10,
  نوفمبر: 11,
  ديسمبر: 12,
};

const HIJRI_MONTHS: [RegExp, number][] = [
  [/محرم/, 1],
  [/صفر/, 2],
  [/ربيع (الأول|الاول)/, 3],
  [/ربيع (الآخر|الاخر|الثاني)/, 4],
  [/جمادى (الأولى|الاولى|الأول)/, 5],
  [/جمادى (الآخرة|الاخرة|الثانية|الآخر)/, 6],
  [/رجب/, 7],
  [/شعبان/, 8],
  [/رمضان/, 9],
  [/شوال/, 10],
  [/ذو القعدة|ذي القعدة/, 11],
  [/ذو الحجة|ذي الحجة/, 12],
];

const MONTH = '([؀-ۿ]+)';

/** "13 ديسمبر 2026", "23 - 24 سبتمبر 2026" or "30 نوفمبر - 2 ديسمبر 2026" → the first and last day. */
function gregorianSpan(text: string): { start: string; end?: string } | null {
  const t = westernDigits(text).replace(/[–—]/g, '-');
  const cross = t.match(new RegExp(`(\\d{1,2})\\s+${MONTH}\\s*-\\s*(\\d{1,2})\\s+${MONTH}\\s+(\\d{4})`));
  if (cross && GREG_MONTHS[cross[2]] && GREG_MONTHS[cross[4]]) {
    const y = Number(cross[5]);
    const m1 = GREG_MONTHS[cross[2]];
    const start = isoOf(m1 === 12 && GREG_MONTHS[cross[4]] === 1 ? y - 1 : y, m1, Number(cross[1]));
    const end = isoOf(y, GREG_MONTHS[cross[4]], Number(cross[3]));
    return start && end ? { start, end } : null;
  }
  const span = t.match(new RegExp(`(\\d{1,2})(?:\\s*-\\s*(\\d{1,2}))?\\s+${MONTH}\\s+(\\d{4})`));
  if (!span || !GREG_MONTHS[span[3]]) return null;
  const start = isoOf(Number(span[4]), GREG_MONTHS[span[3]], Number(span[1]));
  const end = span[2] ? isoOf(Number(span[4]), GREG_MONTHS[span[3]], Number(span[2])) : null;
  return start ? { start, end: end ?? undefined } : null;
}

/** "4 رجب 1448" → "1448/07/04" (the first day of a span). */
function hijriWords(text: string): string {
  const t = westernDigits(text).replace(/[–—]/g, '-');
  const m = t.match(/(\d{1,2})(?:\s*-\s*\d{1,2})?\s+([؀-ۿ]+(?:\s+[؀-ۿ]+)?)\s+(14\d\d)/);
  if (!m) return '';
  const month = HIJRI_MONTHS.find(([re]) => re.test(m[2]))?.[1];
  return month ? `${m[3]}/${pad(month)}/${pad(m[1])}` : '';
}

/**
 * Prince Sultan University: https://psu.edu.sa/ar/academiccalendar, one tab per term (id "term262":
 * 26 = the year 1448, 2 = the second term), the current term's under "acad-current". Every term of
 * the current term's year is read: rows of weekday, «هجري: 4 رجب 1448 ميلادي: 13 ديسمبر 2026», event.
 */
export function parsePsuCalendar(html: string): CalendarSection[] {
  const currentAt = html.search(/id="acad-current"/);
  if (currentAt < 0) return [];
  const current = html.slice(currentAt).match(/id="term(\d)(\d)(\d)"/);
  if (!current) return [];
  const yearCode = `${current[1]}${current[2]}`;
  const terms: Record<string, string> = { '1': 'الفصل الدراسي الأول', '2': 'الفصل الدراسي الثاني', '3': 'الفصل الدراسي الصيفي' };
  const events: CalendarEvent[] = [];
  const seen = new Set<string>();
  let hijriYear = '';
  for (const pane of html.matchAll(/id="term(\d{2})(\d)"/g)) {
    if (pane[1] !== yearCode) continue;
    const key = `${pane[1]}${pane[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const table = html.slice(pane.index ?? 0).match(/<table\b[\s\S]*?<\/table>/i)?.[0];
    if (!table) continue;
    for (const row of table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
      const c = row.match(/<td\b[^>]*>[\s\S]*?<\/td>/gi);
      if (!c || c.length < 3) continue;
      // «هجري: 4 رجب 1448 ميلادي: 13 ديسمبر 2026»
      const [hijriText, gregText = ''] = textOf(c[1]).replace(/هجري:/, '').split('ميلادي:');
      const span = gregorianSpan(gregText);
      const title = cleanTitle(textOf(c[2]).replace(/📌/gu, ''));
      if (!span || !title) continue;
      const hijri = hijriWords(hijriText);
      hijriYear ||= hijri.slice(0, 4);
      const start = dateOf(span.start, hijri);
      events.push(event(withTerm(title, terms[pane[2]] ?? ''), start, span.end ? dateOf(span.end) : null));
    }
  }
  return yearSection(`التقويم الأكاديمي للعام الجامعي ${hijriYear ? `${hijriYear}هـ` : ''} — المرحلة الجامعية`.replace('  ', ' '), events);
}

/**
 * Islamic University of Madinah: its portal's public «التقويم الجامعي»
 * (https://eduportal.iu.edu.sa/iu/ui/guest/academic_calendar/index/academicCalendarIndex.faces),
 * which opens on the bachelor's current term. Each column is its own list of spans, matched by row
 * number: itemDesc, startGDate ("10/08/2026"), startHDate ("27/02/1448"), endGDate, endHDate.
 * It lists registration windows and the term's span only (no holidays or exams).
 */
export function parseIuCalendar(html: string): CalendarSection[] {
  const column = (name: string): Map<number, string> => {
    const out = new Map<number, string>();
    for (const m of html.matchAll(new RegExp(`id="[^"]*:(\\d{1,3}):${name}"[^>]*>([\\s\\S]*?)</span>`, 'g'))) out.set(Number(m[1]), textOf(m[2]));
    return out;
  };
  const titles = column('itemDesc');
  const startG = column('startGDate');
  const startH = column('startHDate');
  const endG = column('endGDate');
  const endH = column('endHDate');
  const gIso = (t: string | undefined) => {
    const g = t ? westernDigits(t).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) : null;
    return g ? isoOf(Number(g[3]), Number(g[2]), Number(g[1])) : null;
  };
  const termLabel = textOf(decode(html.match(/<select[^>]*select2[^>]*>[\s\S]*?<option[^>]*selected[^>]*>([^<]*)/i)?.[1] ?? ''));
  const events: CalendarEvent[] = [];
  for (const [i, raw] of [...titles].sort((a, b) => a[0] - b[0]).slice(0, MAX_EVENTS)) {
    const title = cleanTitle(raw);
    const s = gIso(startG.get(i));
    if (!title || !s) continue;
    const e = gIso(endG.get(i));
    const start = dateOf(s, hijriOf(startH.get(i) ?? ''));
    const end = e ? dateOf(e, hijriOf(endH.get(i) ?? '')) : null;
    // «الفصل الدراسي» from its first day to its last: the term's start and end, not a window.
    if (title === 'الفصل الدراسي') {
      events.push(event('بداية الفصل الدراسي', start, null));
      if (end) events.push(event('نهاية الفصل الدراسي', end, null));
      continue;
    }
    events.push(event(title, start, end));
  }
  const term = termLabel.replace(/^الفصل/, 'للفصل').replace(/\s*هـ?$/, '');
  return yearSection(`التقويم الأكاديمي ${term ? `${term}هـ` : ''} — المرحلة الجامعية`.replace('  ', ' '), events);
}
