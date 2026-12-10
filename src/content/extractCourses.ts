/**
 * Course extraction logic for QU student page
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

  // Day number mapping: 1=Sun, 2=Mon, 3=Tue, 4=Wed, 5=Thu
  const dayMap: Record<number, string> = {
    1: 'Sun', 2: 'Mon', 3: 'Tue', 4: 'Wed', 5: 'Thu',
  };

  // Parse ALL day numbers before @t (e.g., " 2 4 @t" means Monday and Wednesday)
  const dayNumbersMatch = slotText.match(/^\s*((?:\d+\s*)+)@t/);
  if (dayNumbersMatch) {
    const dayNumbersStr = dayNumbersMatch[1].trim();
    const dayNumbers = dayNumbersStr.split(/\s+/).map(num => parseInt(num.trim())).filter(num => !isNaN(num));
    const parsedDays: string[] = [];
    dayNumbers.forEach(dayNum => {
      if (dayMap[dayNum] && !parsedDays.includes(dayMap[dayNum])) {
        parsedDays.push(dayMap[dayNum]);
      }
    });
    if (parsedDays.length > 0) {
      result.days = parsedDays;
    }
  }

  // Parse time: "@t 08:00 ص - 09:40 ص" or "@t 08:00 م - 09:40 م"
  // ص = AM (صبح), م = PM (مساء)
  const timeMatch = slotText.match(/@t\s+(\d{1,2}):(\d{2})\s*([صم])?\s*-\s*(\d{1,2}):(\d{2})\s*([صم])?/i);
  if (timeMatch) {
    let startHour = parseInt(timeMatch[1]);
    const startMinute = timeMatch[2];
    const startPeriod = timeMatch[3]; // ص or م
    
    let endHour = parseInt(timeMatch[4]);
    const endMinute = timeMatch[5];
    const endPeriod = timeMatch[6]; // ص or م
    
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
  if (activity.includes('نظري') || activity.toLowerCase().includes('theoretical')) return 'theoretical';
  if (activity.includes('عملي') || activity.toLowerCase().includes('practical')) return 'practical';
  if (activity.includes('تدريب') || activity.includes('تمرين') || activity.toLowerCase().includes('exercise')) {
    return 'exercise';
  }
  return undefined;
}

function statusOf(statusText: string): Course['status'] {
  if (statusText.includes('مغلقة') || statusText.toLowerCase().includes('closed')) return 'closed';
  if (statusText.includes('مفتوحة') || statusText.toLowerCase().includes('open')) return 'open';
  return undefined;
}

/** The same Course for a section whichever portal layout it came from. */
function buildCourse(f: SectionFields): Course & { __originalIndex?: number } {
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
    // The portal only gives the exam period number (no day or time)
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

/**
 * Old portal layout: a table with one row per section.
 * - Rows: <tr class="ROW1">, <tr class="ROW2">, …
 * - Columns: رمز المقرر, اسم المقرر, المقر, الشعبة, النشاط, الساعات, الحالة, التفاصيل
 * - The details cell holds hidden inputs: myForm:offeredCoursesTable:0:instructor / :section / :examPeriod
 */
function extractFromSectionTable(rows: Element[]): Course[] {
  const courses: Course[] = [];
  let skippedRows = 0;
  let errorRows = 0;

  rows.forEach((row, arrayIndex) => {
    try {
      const cells = row.querySelectorAll('td');
      if (cells.length < 8) {
        // Silently skip rows with insufficient cells (likely header/empty rows)
        skippedRows++;
        return;
      }

      // Extract the actual DOM index from the form name (e.g., "myForm:offeredCoursesTable:0:details" -> 0)
      // This keeps the exact website order, not the array index
      let domIndex: number | null = null;
      const detailsCell = cells[7];
      const detailsLink = detailsCell.querySelector<HTMLAnchorElement>('a[name*="details"], a[id*="details"]');
      if (detailsLink) {
        const nameAttr = detailsLink.getAttribute('name') || detailsLink.getAttribute('id') || '';
        const indexMatch = nameAttr.match(/offeredCoursesTable:(\d+):/);
        if (indexMatch) domIndex = parseInt(indexMatch[1], 10);
      }
      if (domIndex === null) {
        const allInputs = detailsCell.querySelectorAll('input[name*="offeredCoursesTable"]');
        for (let i = 0; i < allInputs.length; i++) {
          const inputIndexMatch = (allInputs[i].getAttribute('name') || '').match(/offeredCoursesTable:(\d+):/);
          if (inputIndexMatch) {
            domIndex = parseInt(inputIndexMatch[1], 10);
            break;
          }
        }
      }
      if (domIndex === null) {
        domIndex = arrayIndex; // Fallback: use array index if extraction failed
        if (arrayIndex < 3) {
          console.warn(`⚠️ Could not extract DOM index for row ${arrayIndex}, using array index as fallback`);
        }
      }

      courses.push(
        buildCourse({
          index: domIndex,
          code: text(cells[0]) || `COURSE-${domIndex}`,
          name: text(cells[1]) || 'Unknown Course',
          campus: text(cells[2]),
          section: text(cells[3]) || '01',
          activity: text(cells[4]),
          hours: text(cells[5]),
          statusText: text(cells[6]),
          instructor: inputValue(detailsCell.querySelector('input[name*="instructor"]')),
          examPeriod: inputValue(detailsCell.querySelector('input[name*="examPeriod"]')),
          sectionDetails: inputValue(detailsCell.querySelector('input[name*="section"]')),
        })
      );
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
            examPeriod: inputValue(f.get('examPeriod')),
            sectionDetails: inputValue(f.get('section')),
          })
        );
      } catch (error) {
        console.error(`Error parsing section ${index}:`, error);
      }
    });

  console.log(`New layout: extracted ${courses.length} sections`);
  return courses;
}

/**
 * Extract every offered section on the portal's "المقررات المطروحة وفق الخطة" page.
 * Works on both the old table layout and the new card layout (2026).
 */
export function extractCoursesFromDom(doc: Document): Course[] {
  try {
    console.log('Extracting courses from QU portal:', window.location.href);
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
