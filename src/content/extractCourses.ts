/**
 * Course extraction logic for the student portal's offered courses page (QU's, and the other
 * universities on the same academic system)
 * This file contains the DOM scraping logic with configurable selectors
 */

import type { Course, TimeSlot } from '../types';

/**
 * Configuration for DOM selectors for QU student portal
 * URL: https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces
 * 
 * Actual structure:
 * - Table rows: <tr class="ROW1">, <tr class="ROW2">, etc.
 * - Columns use data-th attributes: "رمز المقرر", "اسم المقرر", "الشعبة", etc.
 * - Section details are in hidden inputs: name="myForm:offeredCoursesTable:0:section"
 * - Format: " 1 @t 08:00 ص - 09:40 ص @r 5132 كلية اللغات"
 *   Where: section number @t time @r location
 */
export const SELECTORS = {
  // Main course table selector
  courseTable: 'table tbody, tbody',
  
  // Course row selector - QU uses ROW1, ROW2, etc.
  courseRow: 'tbody tr.ROW1, tbody tr.ROW2, tbody tr.ROW3, tbody tr.ROW4, tbody tr.ROW5, tbody tr[class^="ROW"]',
  
  // Column indices based on data-th attributes
  // 0: رمز المقرر (course code)
  // 1: اسم المقرر (course name)
  // 2: المقر (campus)
  // 3: الشعبة (section number)
  // 4: النشاط (activity type: نظري/practical/etc)
  // 5: الساعات (hours)
  // 6: الحالة (status: مفتوحة/مغلقة)
  // 7: التفاصيل (details - contains hidden inputs)
};

/**
 * Parse day abbreviations from text
 * Handles various formats: "Sun, Tue", "Sunday Tuesday", "S T", etc.
 * Also handles Arabic day names
 */
function parseDays(dayText: string): string[] {
  if (!dayText) return [];
  
  const dayMap: Record<string, string> = {
    'sun': 'Sun',
    'sunday': 'Sun',
    's': 'Sun',
    'أحد': 'Sun',
    'mon': 'Mon',
    'monday': 'Mon',
    'm': 'Mon',
    'اثنين': 'Mon',
    'tue': 'Tue',
    'tuesday': 'Tue',
    't': 'Tue',
    'ثلاثاء': 'Tue',
    'wed': 'Wed',
    'wednesday': 'Wed',
    'w': 'Wed',
    'أربعاء': 'Wed',
    'thu': 'Thu',
    'thursday': 'Thu',
    'th': 'Thu',
    'خميس': 'Thu',
    'خ': 'Thu',
    'fri': 'Fri',
    'friday': 'Fri',
    'f': 'Fri',
    'جمعة': 'Fri',
    'ج': 'Fri',
    'sat': 'Sat',
    'saturday': 'Sat',
    'سبت': 'Sat',
    'س': 'Sat',
  };

  const normalized = dayText.toLowerCase().trim();
  const days: string[] = [];
  
  // Try to match day abbreviations (both English and Arabic)
  for (const [key, value] of Object.entries(dayMap)) {
    if (normalized.includes(key.toLowerCase()) || dayText.includes(key)) {
      if (!days.includes(value)) {
        days.push(value);
      }
    }
  }
  
  return days;
}

/**
 * Parse time string to HH:MM format (24-hour)
 * Handles formats like "8:00 AM", "08:00", "8:00", "8:00 ص" (AM), "8:00 م" (PM), etc.
 */
function parseTime(timeText: string): string {
  if (!timeText) return '08:00';
  
  const cleaned = timeText.trim();
  
  // Check for Arabic period indicators: ص (AM) or م (PM)
  const hasArabicPeriod = cleaned.includes('ص') || cleaned.includes('م');
  
  // Extract time and period
  let time = cleaned.replace(/[صمAPM]/gi, '').trim();
  const parts = time.split(':');
  
  if (parts.length === 2) {
    let hours = parseInt(parts[0]);
    const minutes = parts[1].padStart(2, '0');
    
    // Handle Arabic periods
    if (hasArabicPeriod) {
      if (cleaned.includes('م')) {
        // PM: add 12 hours (except 12:xx PM stays 12)
        if (hours !== 12) {
          hours += 12;
        }
      } else if (cleaned.includes('ص')) {
        // AM: 12:xx AM becomes 00:xx
        if (hours === 12) {
          hours = 0;
        }
      }
    } else {
      // Handle English AM/PM
      const upperCleaned = cleaned.toUpperCase();
      if (upperCleaned.includes('PM')) {
        if (hours !== 12) {
          hours += 12;
        }
      } else if (upperCleaned.includes('AM')) {
        if (hours === 12) {
          hours = 0;
        }
      }
    }
    
    return `${hours.toString().padStart(2, '0')}:${minutes}`;
  }
  
  return '08:00';
}

/**
 * A day as a portal writes it: a number (1=Sun … 5=Thu; 6=Fri and 7=Sat on portals with weekend
 * classes; Arabic-Indic digits too), an Arabic letter (ح ن ث ر خ, ثن and ثل too), or the day's
 * name in Arabic (الأحد, الاثنين / الإثنين, …) or English (Sun, Sunday, …). The same words as
 * dayOf in mobile-app/src/lib/portal/guest.ts: keep the two in step.
 */
const DAY_WORDS: Record<string, string> = {
  '1': 'Sun', '2': 'Mon', '3': 'Tue', '4': 'Wed', '5': 'Thu', '6': 'Fri', '7': 'Sat',
  'ح': 'Sun', 'ن': 'Mon', 'ثن': 'Mon', 'ث': 'Tue', 'ثل': 'Tue', 'ر': 'Wed', 'خ': 'Thu', 'ج': 'Fri', 'س': 'Sat',
  'احد': 'Sun', 'اثنين': 'Mon', 'اثنان': 'Mon', 'ثلاثاء': 'Tue', 'ثلثاء': 'Tue', 'اربعاء': 'Wed', 'خميس': 'Thu', 'جمعه': 'Fri', 'سبت': 'Sat',
  sun: 'Sun', sunday: 'Sun', mon: 'Mon', monday: 'Mon', tue: 'Tue', tues: 'Tue', tuesday: 'Tue', wed: 'Wed', wednesday: 'Wed',
  thu: 'Thu', thur: 'Thu', thurs: 'Thu', thursday: 'Thu', fri: 'Fri', friday: 'Fri', sat: 'Sat', saturday: 'Sat',
};

/** "3", "٣", "ث", "الثلاثاء", "Tue", "Tuesday" → "Tue"; undefined for anything else. */
export function dayOf(token: string): string | undefined {
  const t = token
    .trim()
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[.,،؛:]+$/, '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة$/, 'ه')
    .replace(/^ال(?=..)/, '');
  return DAY_WORDS[t];
}

/** AM / PM as the Arabic page writes them (ص / م). */
function periodOf(p: string | undefined): string | undefined {
  if (!p) return undefined;
  if (/^[Aa]/.test(p)) return 'ص';
  if (/^[Pp]/.test(p)) return 'م';
  return p;
}

/**
 * Parse a single time slot from section details
 * Format: " 1 @t 08:00 ص - 09:40 ص @r 5132 كلية اللغات" (single day)
 * Format: " 2 4 @t 09:45 ص - 11:00 ص @r COC-303COE" (multiple days, same time)
 * Returns: { days, startTime, endTime, location }
 */
function parseTimeSlot(slotText: string): {
  days: string[];
  startTime: string;
  endTime: string;
  location?: string;
} {
  const result = {
    days: [] as string[],
    startTime: '',
    endTime: '',
    location: undefined as string | undefined,
  };

  if (!slotText) return result;

  // Parse ALL days before @t (e.g., " 2 4 @t" means Monday and Wednesday; other portals write
  // " ح ثل @t" for Sunday and Tuesday)
  const dayTokensMatch = slotText.match(/^\s*([^@]*?)\s*@t/);
  if (dayTokensMatch) {
    const parsedDays: string[] = [];
    dayTokensMatch[1].split(/[\s,،/]+/).forEach(token => {
      const day = dayOf(token);
      if (day && !parsedDays.includes(day)) {
        parsedDays.push(day);
      }
    });
    if (parsedDays.length > 0) {
      result.days = parsedDays;
    }
  }

  // Parse time: "@t 08:00 ص - 09:40 ص" or "@t 08:00 م - 09:40 م" (or AM / PM on an English page)
  // ص = AM (صبح), م = PM (مساء)
  const timeMatch = slotText.match(/@t\s+(\d{1,2}):(\d{2})\s*([صم]|[AaPp]\.?[Mm]\.?)?\s*-\s*(\d{1,2}):(\d{2})\s*([صم]|[AaPp]\.?[Mm]\.?)?/);
  if (timeMatch) {
    let startHour = parseInt(timeMatch[1]);
    const startMinute = timeMatch[2];
    const startPeriod = periodOf(timeMatch[3]); // ص or م
    
    let endHour = parseInt(timeMatch[4]);
    const endMinute = timeMatch[5];
    const endPeriod = periodOf(timeMatch[6]); // ص or م
    
    // Convert PM times to 24-hour format
    // م = PM (مساء), ص = AM (صبح)
    if (startPeriod === 'م') {
      // PM: add 12 hours (except for 12:xx PM which stays 12)
      if (startHour !== 12) {
        startHour += 12;
      }
    } else if (startPeriod === 'ص') {
      // AM: 12:xx AM becomes 00:xx
      if (startHour === 12) {
        startHour = 0;
      }
    }
    
    if (endPeriod === 'م') {
      // PM: add 12 hours (except for 12:xx PM which stays 12)
      if (endHour !== 12) {
        endHour += 12;
      }
    } else if (endPeriod === 'ص') {
      // AM: 12:xx AM becomes 00:xx
      if (endHour === 12) {
        endHour = 0;
      }
    }
    
    result.startTime = `${startHour.toString().padStart(2, '0')}:${startMinute}`;
    result.endTime = `${endHour.toString().padStart(2, '0')}:${endMinute}`;
  }

  // Parse location: "@r 5132 كلية اللغات" or "@r COC-307COE"
  // Stop at @n, @t, or end of string
  const locationMatch = slotText.match(/@r\s+(.+?)(?:\s*$|@n|@t|@)/);
  if (locationMatch) {
    result.location = locationMatch[1].trim();
  }

  return result;
}

/**
 * Parse section details from QU portal format - handles multiple time slots
 * Format: " 1 @t 08:00 ص - 09:40 ص @r 5132 كلية اللغات 3 @t 10:00 ص - 11:40 ص @r 5132 كلية اللغات"
 * Format: " 2 4 @t 09:45 ص - 11:00 ص @r COC-303COE" (multiple days, same time)
 * Returns: Array of time slots with days, times, and locations
 */
function parseSectionDetails(sectionDetails: string): Array<{
  days: string[];
  startTime: string;
  endTime: string;
  location?: string;
}> {
  const slots: Array<{ days: string[]; startTime: string; endTime: string; location?: string }> = [];

  if (!sectionDetails) return slots;

  // Check if there's an @n separator (indicates multiple distinct time slots)
  // Format: "3 @t 12:50 م - 02:05 م @r COC-307COE @n 1 @t 01:15 م - 02:30 م @r COC-307COE"
  if (sectionDetails.includes('@n')) {
    // Split by @n and parse each part separately
    const parts = sectionDetails.split(/@n\s*/).filter(p => p.trim());
    for (const part of parts) {
      const slot = parseTimeSlot(part.trim());
      if (slot.days.length > 0 && slot.startTime && slot.endTime) {
        slots.push(slot);
      }
    }
    return slots;
  }

  // No @n separator - use pattern matching for slots that share the same format
  // Pattern matches "1 @t", "2 4 @t", "3 @t", etc.
  const slotPattern = /((?:\d+\s*)+)@t[\s\S]*?(?=(?:\d+\s*)+@t|$)/g;
  const matches = Array.from(sectionDetails.matchAll(slotPattern));

  for (const match of matches) {
    const slotText = match[0];
    const slot = parseTimeSlot(slotText);
    if (slot.days.length > 0 && slot.startTime && slot.endTime) {
      slots.push(slot);
    }
  }

  // If no slots found with pattern matching, try to parse as single slot
  if (slots.length === 0) {
    const singleSlot = parseTimeSlot(sectionDetails);
    if (singleSlot.days.length > 0 && singleSlot.startTime && singleSlot.endTime) {
      slots.push(singleSlot);
    }
  }

  return slots;
}

/**
 * Parse Arabic day text to English day abbreviation
 */
function parseArabicDay(dayText: string): string[] {
  const arabicDayMap: Record<string, string> = {
    'أحد': 'Sun',
    'اثنين': 'Mon',
    'ثلاثاء': 'Tue',
    'أربعاء': 'Wed',
    'خميس': 'Thu', 'خ': 'Thu',
    'جمعة': 'Fri', 'ج': 'Fri',
    'سبت': 'Sat', 'س': 'Sat',
  };

  const days: string[] = [];
  for (const [key, value] of Object.entries(arabicDayMap)) {
    if (dayText.includes(key) && !days.includes(value)) {
      days.push(value);
    }
  }
  return days;
}

/** One section's fields as the portal shows them, before they become a Course. */
interface SectionFields {
  index: number; // the section's index in the portal's form names (myForm:offeredCoursesTable:<index>:…)
  code: string;
  name: string;
  campus: string;
  section: string;
  activity: string; // النشاط: نظري, عملي, تدريب…
  hours: string;
  statusText: string;
  instructor: string;
  examPeriod: string;
  sectionDetails: string; // the hidden "section" input: " 1 @t 08:00 ص - 09:40 ص @r 5132 …"
}

function classTypeOf(activity: string): Course['classType'] {
  const a = activity.toLowerCase();
  if (activity.includes('نظري') || a.includes('theoretical')) return 'theoretical';
  if (activity.includes('عملي') || a.includes('practical')) return 'practical';
  if (activity.includes('تدريب') || activity.includes('تمرين') || a.includes('exercise') || a.includes('tutorial')) {
    return 'exercise';
  }
  // Other portals' words (محاضرة / Lecture, مختبر / Lab)
  if (activity.includes('محاضر') || a.includes('lecture')) return 'theoretical';
  if (activity.includes('مختبر') || activity.includes('معمل') || /\blab/.test(a)) return 'practical';
  return undefined;
}

function statusOf(statusText: string): Course['status'] {
  if (statusText.includes('مغلق') || statusText.toLowerCase().includes('closed')) return 'closed';
  if (statusText.includes('مفتوح') || statusText.toLowerCase().includes('open')) return 'open';
  return undefined;
}

const oneSpace = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The same Course for a section whichever portal layout it came from. */
function buildCourse(f: SectionFields): Course & { __originalIndex?: number } {
  // Names and instructors with the page's doubled spaces collapsed (not the code: it is part of the id).
  f = { ...f, name: oneSpace(f.name), instructor: oneSpace(f.instructor) };
  const timeSlots = f.sectionDetails ? parseSectionDetails(f.sectionDetails) : [];
  const base = {
    id: `${f.code}-${f.section}-${f.index}`,
    code: f.code,
    name: f.name,
    section: f.section,
    campus: f.campus,
    hours: f.hours,
  };
  const rest = {
    instructor: f.instructor || undefined,
    status: statusOf(f.statusText),
    classType: classTypeOf(f.activity),
    activity: f.activity || undefined, // النشاط exactly as the portal shows it
    // QU gives the exam period number (no day or time); some portals the exam's date and time
    finalExam: f.examPeriod ? { day: '', startTime: '', endTime: '', date: f.examPeriod } : undefined,
    __originalIndex: f.index, // Preserve the portal's order
  };

  if (timeSlots.length === 0) {
    // No lecture time (e.g. an online course): listed in the summary only, its hours still count
    return { ...base, days: [], startTime: '', endTime: '', ...rest };
  }

  // Combine all time slots into one course entry for the section
  const allDays = new Set<string>();
  timeSlots.forEach(slot => slot.days.forEach(day => allDays.add(day)));
  const courseTimeSlots: TimeSlot[] = timeSlots.map(slot => ({
    days: slot.days,
    startTime: slot.startTime,
    endTime: slot.endTime,
    location: slot.location || undefined,
  }));
  const firstSlot = timeSlots[0]; // first slot kept on the course for backwards compatibility
  return {
    ...base,
    days: Array.from(allDays),
    startTime: firstSlot.startTime,
    endTime: firstSlot.endTime,
    location: firstSlot.location || undefined,
    timeSlots: courseTimeSlots.length > 1 ? courseTimeSlots : undefined, // Only store if multiple time slots
    ...rest,
  };
}

const text = (el: Element | null | undefined): string => el?.textContent?.trim() || '';
const inputValue = (el: Element | null | undefined): string => ((el as HTMLInputElement | null | undefined)?.value || '').trim();

/** A column of the old layout's table. */
type Column = 'code' | 'name' | 'campus' | 'section' | 'activity' | 'hours' | 'status' | 'instructor' | 'details' | 'exam';

/**
 * Header words for each column, tried in this order: a header takes the first that matches, and a
 * column its first header. «رمز المقرر» and «اسم المقرر» both contain «المقر», so the campus comes
 * last; «Activity(Section)» names the activity, so it comes before the section. English pages head
 * the section «Seq.», and its sequence (التسلسل) «Seq.» too: the second one is left out.
 */
const COLUMN_HEADERS: Array<[Column, RegExp]> = [
  ['code', /رمز|code/i],
  ['instructor', /مدرس|محاضر|أستاذ|instructor|lecturer|teacher/i],
  ['name', /اسم|name|title/i],
  ['activity', /نشاط|activity/i],
  ['section', /شعبة|section|^seq/i],
  ['hours', /ساعات|hours|credit/i],
  ['status', /حالة|status/i],
  ['details', /تفاصيل|details/i],
  ['exam', /اختبار|امتحان|exam/i],
  ['campus', /مقر|campus|فرع|branch/i],
];

type Columns = Partial<Record<Column, number>>;

/** QU's order, for a table whose headers don't name its columns. */
const QU_COLUMNS: Columns = { code: 0, name: 1, campus: 2, section: 3, activity: 4, hours: 5, status: 6, details: 7 };

/**
 * The order of the same system's public timetable at the other universities (some leave its headers
 * blank): code, name, section, [sequence], activity, hours, gender, status, details. No campus.
 */
const PUBLIC_COLUMNS: Columns = { code: 0, name: 1, section: 2, activity: 3, hours: 4, status: 6, details: 7 };
const PUBLIC_COLUMNS_WITH_SEQ: Columns = { code: 0, name: 1, section: 2, activity: 4, hours: 5, status: 7, details: 8 };

/** The public timetable's gender column (QU's table has none). */
const GENDER = /^(ذكر|أنثى|انثى|طلاب|طالبات|كلاهما|male|female|both|mixed)$/i;

/** The page writes "---" for a field it has no value for; a major without sections shows one such row. */
const isDashes = (s: string): boolean => /^-+$/.test(s);

/** Columns for a table whose headers name nothing: the public timetable's order when it looks like it, else QU's. */
function unnamedColumns(row: Element): Columns {
  const cells = cellsOf(row);
  const isPublic =
    !!row.querySelector('[name*=":timetable:"], [id*=":timetable:"]') || cells.some(c => GENDER.test(text(c)));
  if (!isPublic) return QU_COLUMNS;
  return cells[3]?.querySelector('[id$=":sectionTxt"]') ? PUBLIC_COLUMNS_WITH_SEQ : PUBLIC_COLUMNS;
}

/** A row's own cells (not those of a table inside a cell). */
const cellsOf = (row: Element): Element[] => Array.from(row.children).filter(c => c.tagName === 'TD');

/**
 * The header of each column: QU puts it on every cell (data-th); other portals have a header row.
 * A header cell spanning several columns counts for each.
 */
function headersOf(row: Element): string[] {
  const cells = cellsOf(row);
  if (cells.some(c => c.getAttribute('data-th'))) return cells.map(c => (c.getAttribute('data-th') || '').trim());
  const table = row.closest('table');
  if (!table) return [];
  const headRow = Array.from(table.querySelectorAll('tr')).find(tr => tr.closest('table') === table && tr.querySelector('th'));
  if (!headRow) return [];
  const out: string[] = [];
  Array.from(headRow.children).forEach(th => {
    const span = Math.max(1, Math.min(10, parseInt(th.getAttribute('colspan') || '1', 10) || 1));
    for (let i = 0; i < span; i++) out.push(text(th));
  });
  return out;
}

/** Which column holds what, read from the headers; null unless they name the code, name and section. */
function columnsOf(headers: string[]): Columns | null {
  const out: Columns = {};
  headers.forEach((h, i) => {
    const t = h.replace(/\s+/g, ' ').trim();
    if (!t) return;
    for (const [column, words] of COLUMN_HEADERS) {
      if (!words.test(t)) continue;
      if (out[column] === undefined) out[column] = i;
      break;
    }
  });
  return out.code !== undefined && out.name !== undefined && out.section !== undefined ? out : null;
}

/** The section's index in the portal's form names (myForm:offeredCoursesTable:<index>:…), or null. */
function formIndexOf(row: Element): number | null {
  const named = row.querySelectorAll('[name], [id]');
  for (let i = 0; i < named.length; i++) {
    const name = named[i].getAttribute('name') || named[i].getAttribute('id') || '';
    const match = name.match(/^[\w-]+:[\w-]+:(\d+):\w+$/);
    if (match) return parseInt(match[1], 10);
  }
  return null;
}

/** A hidden field of the row by the end of its form name (…:instructor, …:section, …:examPeriod). */
const hiddenOf = (row: Element, field: string): string =>
  inputValue(row.querySelector(`input[name$=":${field}"], input[id$=":${field}"]`));

/**
 * The exam, under whatever name the portal gives it: examPeriod (QU), finalExamDate, examDate, or
 * another field whose name says "exam"; else a column headed «فترة الاختبار». Those last two only
 * count with a number in them (a period or a date). Empty for "---".
 */
function examOfRow(row: Element, detailsCell: Element | undefined, column: string): string {
  const other = Array.from(row.querySelectorAll('input')).find(
    input => /exam/i.test((input.getAttribute('name') || input.getAttribute('id') || '').split(':').pop() || '') && /\d/.test(inputValue(input)),
  );
  const value =
    hiddenOf(row, 'examPeriod') ||
    inputValue(detailsCell?.querySelector('input[name*="examPeriod"]')) ||
    hiddenOf(row, 'finalExamDate') ||
    hiddenOf(row, 'examDate') ||
    inputValue(other) ||
    (/\d/.test(column) ? column : '');
  return isDashes(value) ? '' : value;
}

/**
 * Old portal layout: a table with one row per section.
 * - Rows: <tr class="ROW1">, <tr class="ROW2">, …
 * - Columns at QU: رمز المقرر, اسم المقرر, المقر, الشعبة, النشاط, الساعات, الحالة, التفاصيل. Other
 *   universities on the same system may order them differently, so the headers say which is which.
 * - Hidden inputs: myForm:offeredCoursesTable:0:instructor / :section / :examPeriod (some portals
 *   give the exam's date instead: finalExamDate)
 */
function extractFromSectionTable(rows: Element[]): Course[] {
  const courses: SectionCourse[] = [];
  let skippedRows = 0;
  let errorRows = 0;
  const named = rows.length > 0 ? columnsOf(headersOf(rows[0])) : null;
  // A row with a value (not the "---" row of a major without sections) tells which order it is.
  const sample = rows.find(r => !cellsOf(r).every(c => isDashes(text(c)) || !text(c))) ?? rows[0];
  const columns = named || (sample ? unnamedColumns(sample) : QU_COLUMNS);
  // Without headers that name the columns the order is a guess: only a row with all of its cells
  // counts (8 at QU, as before: shorter tables elsewhere on a portal page are not sections).
  const needed = named
    ? Math.max(named.code ?? 0, named.name ?? 0, named.section ?? 0) + 1
    : Math.max(...Object.values(columns).map(i => i ?? 0)) + 1;

  rows.forEach((row, arrayIndex) => {
    try {
      const cells = cellsOf(row);
      if (cells.length < Math.max(4, needed)) {
        // Silently skip rows with insufficient cells (likely header/empty rows)
        skippedRows++;
        return;
      }
      const cell = (column: Column): string => {
        const i = columns[column];
        return i === undefined ? '' : text(cells[i]);
      };
      if (isDashes(cell('code')) || isDashes(cell('section'))) {
        // The "---" row of a major without sections
        skippedRows++;
        return;
      }
      const detailsCell = columns.details !== undefined ? cells[columns.details] : cells[cells.length - 1];

      // The index in the form names keeps the exact website order, not the array index
      let domIndex = formIndexOf(row);
      if (domIndex === null) {
        domIndex = arrayIndex; // Fallback: use array index if extraction failed
        if (arrayIndex < 3) {
          console.warn(`⚠️ Could not extract DOM index for row ${arrayIndex}, using array index as fallback`);
        }
      }

      const sectionDetails = hiddenOf(row, 'section') || inputValue(detailsCell?.querySelector('input[name*="section"]'));
      // King Saud's portal leaves the times out of the row: the page asks its server for them (fillSectionTimes).
      const campusDet = row.querySelector('input[name$=":campusDet"], input[id$=":campusDet"]');
      const course: SectionCourse = buildCourse({
          index: domIndex,
          code: cell('code') || `COURSE-${domIndex}`,
          name: cell('name') || 'Unknown Course',
          campus: cell('campus'),
          section: cell('section') || '01',
          activity: cell('activity'),
          hours: cell('hours'),
          statusText: cell('status'),
          instructor:
            hiddenOf(row, 'instructor') || inputValue(detailsCell?.querySelector('input[name*="instructor"]')) || cell('instructor'),
          examPeriod: examOfRow(row, detailsCell, cell('exam')),
          sectionDetails,
        });
      if (campusDet && !sectionDetails) course.__details = { row: domIndex, campus: inputValue(campusDet) };
      courses.push(course);
    } catch (error) {
      console.error(`Error parsing course row ${arrayIndex}:`, error, row);
      errorRows++;
    }
  });

  console.log(`Old layout: extracted ${courses.length} sections from ${rows.length} rows (${skippedRows} skipped, ${errorRows} errors)`);
  return courses;
}

/**
 * New portal layout (2026): a card per course (article.tcCrs) with one row per section
 * (div.ocSRow). The sections are in the page even while a card is collapsed. Every field
 * has a stable id myForm:offeredCoursesTable:<index>:<field>, where field is code, name,
 * camp, sec, act, hrs (only on the section that carries the hours), st / stT (status),
 * and the same hidden inputs as before: instructor, section, examPeriod.
 */
function extractFromSectionCards(doc: Document): Course[] {
  const fields = new Map<number, Map<string, Element>>();
  doc.querySelectorAll('[id*="offeredCoursesTable:"]').forEach(el => {
    const match = el.id.match(/offeredCoursesTable:(\d+):(\w+)$/);
    if (!match) return;
    const index = parseInt(match[1], 10);
    if (!fields.has(index)) fields.set(index, new Map());
    fields.get(index)!.set(match[2], el);
  });

  const courses: Course[] = [];
  Array.from(fields.keys())
    .sort((a, b) => a - b)
    .forEach(index => {
      const f = fields.get(index)!;
      const row = (f.get('sec') || f.get('section'))?.closest('.ocSRow, article');
      const code = text(f.get('code')) || row?.getAttribute('data-code')?.trim() || '';
      // Only sections count: skip indexes without a section number and course code
      if (!code || !(f.has('sec') || f.has('section'))) return;
      try {
        courses.push(
          buildCourse({
            index,
            code,
            name: text(f.get('name')) || 'Unknown Course',
            campus: text(f.get('camp')),
            section: text(f.get('sec')) || '01',
            activity: text(f.get('act')) || row?.getAttribute('data-act')?.trim() || '',
            hours: text(f.get('hrs')),
            statusText: text(f.get('stT')) || text(f.get('st')) || f.get('st')?.className || '',
            instructor: inputValue(f.get('instructor')),
            examPeriod: inputValue(f.get('examPeriod') ?? Array.from(f.entries()).find(([name]) => /exam/i.test(name))?.[1]),
            sectionDetails: inputValue(f.get('section')) || shownSectionDetails(row),
          })
        );
      } catch (error) {
        console.error(`Error parsing section ${index}:`, error);
      }
    });

  console.log(`New layout: extracted ${courses.length} sections`);
  return courses;
}

/** One class time as a section card shows it: its day numbers ("4", "3 5"), "08:00 ص - 09:40 ص", its room. */
export interface ShownSlot {
  days: string;
  time: string;
  room?: string;
}

/**
 * The shown class times in the hidden field's own format: "4 @t 08:00 ص - 09:40 ص @r 1076 @n 2 @t …".
 * A slot without days or a time is left out.
 */
export function detailsOfShownSlots(slots: ShownSlot[]): string {
  return slots
    .map(s => ({ days: oneSpace(s.days), time: oneSpace(s.time), room: oneSpace(s.room || '') }))
    .filter(s => s.days && /\d{1,2}:\d{2}\s*\S*\s*-\s*\d{1,2}:\d{2}/.test(s.time))
    .map(s => `${s.days} @t ${s.time}${s.room ? ` @r ${s.room}` : ''}`)
    .join(' @n ');
}

/**
 * A section's times from its card: .c-times > .ocSlot, each <b>days</b><span>08:00 ص - 09:40 ص</span>
 * <span class="rm">· <bdi>1076</bdi></span>. The portal fills them from the hidden "section" input,
 * which a page saved in Chrome (⋮ → Download) leaves out with every other hidden input, so a saved
 * page's times come from here.
 */
function shownSectionDetails(row: Element | null | undefined): string {
  if (!row) return '';
  const slots = Array.from(row.querySelectorAll('.c-times .ocSlot')).map(slot => {
    const room = slot.querySelector('.rm');
    return {
      days: text(slot.querySelector('b')),
      time: text(slot.querySelector('span:not(.rm)')),
      room: text(room?.querySelector('bdi')) || text(room).replace(/^[·\s]+/, ''),
    };
  });
  return detailsOfShownSlots(slots);
}

/** Where a section's details come from when its row leaves them out: its row in the page's list and its campus. */
interface DetailsRef {
  row: number;
  campus: string;
}

/** A section as the reader gives it; __details until fillSectionTimes asked for its times. */
type SectionCourse = Course & { __originalIndex?: number; __details?: DetailsRef };

/** "لم يحدد من الكلية", "---": no instructor. */
const NO_INSTRUCTOR = /^(لم ي?حدد|غير محدد|TBA$|Not assigned|-+$)/i;

/** "01:00 م - 03:00 م" → 24-hour start and end ("10:00 - 11:50 ص": the end's period applies to the start too). */
function rangeOf(text: string): { startTime: string; endTime: string } | null {
  const t = text.match(/(\d{1,2}):(\d{2})\s*([صم]|[AaPp]\.?[Mm]\.?)?\s*-\s*(\d{1,2}):(\d{2})\s*([صم]|[AaPp]\.?[Mm]\.?)?/);
  if (!t) return null;
  const to24 = (h: string, m: string, p: string | undefined): string => {
    let hour = parseInt(h, 10);
    const period = periodOf(p);
    if (period === 'م' && hour !== 12) hour += 12;
    if (period === 'ص' && hour === 12) hour = 0;
    return `${String(hour).padStart(2, '0')}:${m}`;
  };
  return { startTime: to24(t[1], t[2], t[3] ?? t[6]), endTime: to24(t[4], t[5], t[6] ?? t[3]) };
}

/** The text of an HTML fragment (parsed, never run: no scripts, no image loads). */
const plain = (html: string): string =>
  (new DOMParser().parseFromString(html, 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim();

/**
 * One section's details as the portal's server answers them ("#__#" between the fields): the
 * instructor, the exam's day number, time and date, and the class times (" 1 3 @t … @r … @n …").
 * null when the answer isn't one (an ended session).
 */
export function readDetailsAnswer(text: string): { instructor: string; slots: TimeSlot[]; exam?: Course['finalExam'] } | null {
  const parts = text.split('#__#');
  if (parts.length < 6) return null;
  const instructor = plain(parts[1]);
  const examDate = plain(parts[4]);
  const range = rangeOf(plain(parts[3]));
  return {
    instructor: instructor && !NO_INSTRUCTOR.test(instructor) ? instructor : '',
    slots: parseSectionDetails(plain(parts[5])).map(slot => ({ ...slot, location: slot.location || undefined })),
    exam: /\d/.test(examDate)
      ? { day: dayOf(plain(parts[2])) || '', date: examDate, startTime: range?.startTime ?? '', endTime: range?.endTime ?? '' }
      : undefined,
  };
}

/** A section with the details its server gave (days and the first slot on the course, as buildCourse does). */
function withDetails(course: SectionCourse, d: NonNullable<ReturnType<typeof readDetailsAnswer>>): SectionCourse {
  const out: SectionCourse = { ...course, instructor: d.instructor || course.instructor, finalExam: d.exam ?? course.finalExam };
  if (d.slots.length > 0) {
    const days = new Set<string>();
    d.slots.forEach(slot => slot.days.forEach(day => days.add(day)));
    out.days = Array.from(days);
    out.startTime = d.slots[0].startTime;
    out.endTime = d.slots[0].endTime;
    out.location = d.slots[0].location;
    out.timeSlots = d.slots.length > 1 ? d.slots : undefined;
  }
  return out;
}

const withoutRef = ({ __details: _ref, ...course }: SectionCourse): SectionCourse => course;

/** Sections asked for at once, as the no-sign-in import does. */
const PARALLEL = 6;

/**
 * King Saud's portal (and any on the same system that does the same) leaves a section's times,
 * instructor and exam out of its row: the page asks its server for them when the student opens the
 * section's details, at <context>/ajaxGetSectionAllocationsServlet (answered in windows-1256). This
 * asks for each such section the reader marked, in the page's own session, a few at a time, and
 * once more for those whose answer didn't come. Those stay without times (`missing`).
 * Runs inside the portal page only (the app's sign-in frame, the Safari extension), never on a saved copy.
 */
export async function fillSectionTimes(
  courses: SectionCourse[],
  onProgress?: (done: number, total: number) => void
): Promise<{ courses: SectionCourse[]; missing: number }> {
  const todo = courses.filter(c => c.__details);
  if (todo.length === 0) return { courses: courses.map(withoutRef), missing: 0 };
  const context = (location.pathname.split('/')[1] || '').split(';')[0];
  const base = `${location.origin}/${context}`;
  const ask = async (ref: DetailsRef) => {
    const url = `${base}/ajaxGetSectionAllocationsServlet?courseIndex=${encodeURIComponent(String(ref.row))}&campusCode=${encodeURIComponent(ref.campus)}`;
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Accept: '*/*' },
      body: '',
    });
    if (!res.ok) return null;
    const charset = (res.headers.get('content-type') || '').match(/charset=([\w-]+)/i)?.[1] || 'utf-8';
    const bytes = await res.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder(charset).decode(bytes);
    } catch {
      text = new TextDecoder().decode(bytes);
    }
    return readDetailsAnswer(text);
  };

  const filled = new Map<SectionCourse, SectionCourse>();
  let done = 0;
  for (let round = 0; round < 2 && filled.size < todo.length; round++) {
    const queue = todo.filter(c => !filled.has(c));
    const worker = async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const details = await ask(c.__details!).catch(() => null);
        if (!details) continue;
        filled.set(c, withDetails(c, details));
        onProgress?.(++done, todo.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
  }
  return { courses: courses.map(c => withoutRef(filled.get(c) ?? c)), missing: todo.length - filled.size };
}

/**
 * Extract every offered section on the portal's "المقررات المطروحة وفق الخطة" page.
 * Works on both the old table layout and the new card layout (2026).
 */
export function extractCoursesFromDom(doc: Document): Course[] {
  try {
    console.log('Extracting courses from the portal:', window.location.href);
    const legacyRows = Array.from(doc.querySelectorAll('tbody tr[class^="ROW"]'));
    const courses = legacyRows.length > 0 ? extractFromSectionTable(legacyRows) : extractFromSectionCards(doc);
    if (courses.length > 0) {
      console.log(
        'First 5 extracted courses with __originalIndex:',
        courses.slice(0, 5).map((c: any) => ({ code: c.code, section: c.section, __originalIndex: c.__originalIndex, id: c.id }))
      );
    }
    return courses;
  } catch (error) {
    console.error('Error extracting courses:', error);
    return [];
  }
}
