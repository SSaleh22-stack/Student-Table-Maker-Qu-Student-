/**
 * Display helpers for courses: colors, day names, labels and grouping (Arabic or English).
 * Ported from the extension's src/lib/courseTheme.ts.
 */
import { isLecture, LECTURE, lectureOf } from './builder/linked';
import { isEnglish, tr } from './i18n';
import { ltr } from './rtl';
import type { SectionLink } from './sectionLinks';
import { activityKey, activityRaw, creditHours, hasSchedule, isDatedExam, slotsOf, toMinutes } from './sectionTimes';
import type { Course, Exam } from './types';

export { activityKey, creditHours, hasSchedule, isDatedExam, slotsOf, toMinutes };

/** Teaching days shown in the weekly grid, in order. */
export const WEEK_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'] as const;

const DAY_NAMES: Record<string, string> = {
  Sun: 'الأحد',
  Mon: 'الاثنين',
  Tue: 'الثلاثاء',
  Wed: 'الأربعاء',
  Thu: 'الخميس',
  Fri: 'الجمعة',
  Sat: 'السبت',
};

const DAY_LETTERS: Record<string, string> = {
  Sun: 'ح',
  Mon: 'ن',
  Tue: 'ث',
  Wed: 'ر',
  Thu: 'خ',
  Fri: 'ج',
  Sat: 'س',
};

const DAY_NAMES_EN: Record<string, string> = {
  Sun: 'Sunday',
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
  Sat: 'Saturday',
};

export const dayName = (day: string) => (isEnglish() ? DAY_NAMES_EN[day] : DAY_NAMES[day]) ?? day;

/** List separator: "،" in Arabic, "," in English. */
export const listSep = () => tr('، ', ', ');

/** "الأحد، الثلاثاء" */
export const formatDays = (days: string[]) => days.map(dayName).join(listSep());

/** "أحد، ثلاثاء": day names without "ال" ("Sun, Tue" in English), for small cards */
export const formatDaysCompact = (days: string[]) =>
  isEnglish() ? days.join(', ') : days.map((d) => dayName(d).replace(/^ال/, '')).join('، ');

/** "ح ث" (the short form used on the portal; "Su Tu" in English) */
export const formatDaysShort = (days: string[]) =>
  days.map((d) => (isEnglish() ? d.slice(0, 2) : (DAY_LETTERS[d] ?? d))).join(' ');

export interface CourseTheme {
  bg: string;
  text: string;
  border: string;
  bar: string;
}

// Soft backgrounds with dark text (all pairs pass 4.5:1 contrast), plus a stronger bar color.
const PALETTE: CourseTheme[] = [
  { bg: '#DCEBFF', text: '#1E3A8A', border: '#BBD3FB', bar: '#3B82F6' },
  { bg: '#D8F3E8', text: '#065F46', border: '#A9E2C8', bar: '#10B981' },
  { bg: '#FFE7CC', text: '#9A3412', border: '#F7C99A', bar: '#F59E0B' },
  { bg: '#F6DDF0', text: '#86198F', border: '#EBB8DF', bar: '#EC4899' },
  { bg: '#E9E3FF', text: '#4C1D95', border: '#CFC3FB', bar: '#8B5CF6' },
  { bg: '#D5F1F6', text: '#155E75', border: '#A5DCE8', bar: '#06B6D4' },
  { bg: '#FDE2E4', text: '#9F1239', border: '#F7B9BF', bar: '#F43F5E' },
  { bg: '#FEF3C7', text: '#854D0E', border: '#F2D888', bar: '#EAB308' },
  { bg: '#E2F0D9', text: '#3F6212', border: '#C3DFAE', bar: '#65A30D' },
  { bg: '#E5E9F2', text: '#334155', border: '#C9D1E0', bar: '#64748B' },
];

/** The color a code gets on its own (the same code always gets the same one). */
const ownThemeIndex = (code: string): number => {
  let hash = 0;
  for (let i = 0; i < code.length; i++) {
    hash = code.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash) % PALETTE.length;
};

/**
 * Colors for the courses in the timetable, in the order they were added: each keeps its own color
 * unless an earlier one has it, then takes the next free one. So two courses in the timetable never
 * share a color while there are enough (10), and adding a course never recolors the others.
 */
export const assignCourseThemes = (codes: readonly string[]): Map<string, CourseTheme> => {
  const out = new Map<string, CourseTheme>();
  const used = new Set<number>();
  for (const code of codes) {
    if (out.has(code)) continue;
    let i = ownThemeIndex(code);
    if (used.size < PALETTE.length) while (used.has(i)) i = (i + 1) % PALETTE.length;
    used.add(i);
    out.set(code, PALETTE[i]);
  }
  return out;
};

let timetableThemes = new Map<string, CourseTheme>();

/** The timetable's courses, in the order they were added (the app store keeps this current). */
export const setTimetableCourses = (codes: readonly string[]): void => {
  timetableThemes = assignCourseThemes(codes);
};

/** A course's color: its timetable color when it is in the timetable, else its own. */
export const getCourseTheme = (code: string): CourseTheme => timetableThemes.get(code) ?? PALETTE[ownThemeIndex(code)];

/** 13 → 1, 0 → 12: hours on a 12-hour clock, the way students read class times. */
export const hour12 = (hour: number): number => (hour % 12 === 0 ? 12 : hour % 12);

/** "13:30" → "1:30", "08:00" → "8:00" */
export const time12 = (time: string): string => {
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  return `${hour12(h)}:${String(m).padStart(2, '0')}`;
};

/** "1:00–2:40", kept left-to-right inside Arabic text */
export const formatTimeRange = (start: string, end: string): string => ltr(`${time12(start)}–${time12(end)}`);

/** 570 → "09:30" */
export const fromMinutes = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** "10–11:30": whole hours without ":00", for tight spaces */
export const formatTimeRangeShort = (start: string, end: string): string => {
  const short = (t: string) => time12(t).replace(/:00$/, '');
  return ltr(`${short(start)}–${short(end)}`);
};

/** "09:00" → "ص", "19:00" → "م" ("AM" / "PM" in English); empty for a time that can't be read. */
export const dayPeriod = (time: string): string => {
  const h = Number(time.split(':')[0]);
  if (!Number.isFinite(h)) return '';
  return h % 24 < 12 ? tr('ص', 'AM') : tr('م', 'PM');
};

/** Keeps ص/م (AM/PM) on the same line as its time. */
const NBSP = '\u00A0';

/**
 * A time range with the time of day. Some classes meet in the evening (7:00–7:50 PM), so a time
 * standing on its own could be morning or evening. The period comes once when both ends share it
 * ("7:00–7:50 م") and after each end when they don't ("11:00 ص–12:15 م"). In Arabic each time is
 * its own left-to-right run with the period after it in reading order (to its left, as it is
 * written in Arabic); a no-break space keeps the period on the time's line.
 */
const rangeWithPeriod = (start: string, end: string, clock: (t: string) => string): string => {
  const a = dayPeriod(start);
  const b = dayPeriod(end);
  if (!a || !b) return ltr(`${clock(start)}–${clock(end)}`);
  if (isEnglish()) return ltr(a === b ? `${clock(start)}–${clock(end)}${NBSP}${b}` : `${clock(start)}${NBSP}${a}–${clock(end)}${NBSP}${b}`);
  return a === b
    ? `${ltr(`${clock(start)}–${clock(end)}`)}${NBSP}${b}`
    : `${ltr(clock(start))}${NBSP}${a}–${ltr(clock(end))}${NBSP}${b}`;
};

/** formatTimeRange with ص/م (AM/PM): "7:00–7:50 م", for text that shows a class time on its own. */
export const formatTimeRangeWithPeriod = (start: string, end: string): string => rangeWithPeriod(start, end, time12);

/** formatTimeRangeShort with ص/م (AM/PM): "7–7:50 م", for small cards that have the room. */
export const formatTimeRangeShortWithPeriod = (start: string, end: string): string =>
  rangeWithPeriod(start, end, (t) => time12(t).replace(/:00$/, ''));

/** "الأحد، الثلاثاء · 8:00–9:30" for each slot, joined. */
export const formatSchedule = (course: Course): string => {
  const slots = slotsOf(course);
  if (slots.length === 0) return tr('بدون وقت محدد', 'No set time');
  return slots.map((s) => `${formatDays(s.days)} · ${formatTimeRange(s.startTime, s.endTime)}`).join(' / ');
};

/**
 * formatSchedule as one line per meeting time, for lists with room for several lines. A time range
 * never breaks across lines ("12:00–" / "12:50"): word joiners hold it together around the dash.
 */
export const formatScheduleLines = (course: Course): string[] => {
  const slots = slotsOf(course);
  if (slots.length === 0) return [tr('بدون وقت محدد', 'No set time')];
  return slots.map((s) => `${formatDays(s.days)} · ${formatTimeRange(s.startTime, s.endTime).replace('–', '⁠–⁠')}`);
};

/**
 * Every room a section meets in, each once. The portal gives one per meeting time when they differ
 * (a lecture in 201 ب, its other meeting in 204 أ); the section's own room covers the rest.
 */
export const sectionRooms = (course: Course): string[] => {
  const rooms = [...new Set(slotsOf(course).map((s) => s.location ?? course.location).filter((r): r is string => !!r))];
  if (rooms.length === 0 && course.location) rooms.push(course.location);
  return rooms;
};

/**
 * One line per meeting with ص/م (AM/PM): "الأحد · 7:00–7:50 م". With `rooms`, each line ends with
 * the room of that meeting, for a section that meets in more than one. Like formatScheduleLines, a
 * time range never breaks across lines.
 */
export const formatMeetingLines = (course: Course, rooms = false): string[] => {
  const slots = slotsOf(course);
  if (slots.length === 0) return [tr('بدون وقت محدد', 'No set time')];
  return slots.map((s) =>
    [formatDays(s.days), formatTimeRangeWithPeriod(s.startTime, s.endTime).replace(/–/g, '⁠–⁠'), rooms ? (s.location ?? course.location) : null]
      .filter(Boolean)
      .join(' · '),
  );
};

/** "ح ث · 8:00" */
export const formatScheduleShort = (course: Course): string => {
  const slots = slotsOf(course);
  if (slots.length === 0) return tr('بدون وقت', 'No time');
  return slots.map((s) => `${formatDaysShort(s.days)} · ${ltr(time12(s.startTime))}`).join(' / ');
};

/** The portal only gives an exam period, so we never show a guessed time. */
const HIJRI_MONTHS = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
const HIJRI_MONTHS_EN = ['Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani', 'Jumada al-Ula', 'Jumada al-Akhirah', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhu al-Qadah', 'Dhu al-Hijjah'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "1449-01-09" → "9 محرم 1449هـ", "2027-04-29" → "29 أبريل 2027" (an exam's date as the page gives it). */
export const formatExamDate = (date: string): string => {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  if (y < 1600) return tr(`${d} ${HIJRI_MONTHS[m - 1] ?? m} ${y}هـ`, `${d} ${HIJRI_MONTHS_EN[m - 1] ?? m} ${y} AH`);
  return tr(`${d} ${MONTHS[m - 1] ?? m} ${y}`, `${d} ${MONTHS_EN[m - 1] ?? m} ${y}`);
};

/** A dated exam's time: "1:00–3:00 م", "2:00 م", or empty. */
const examTimeText = (exam: Exam): string => {
  if (exam.startTime && exam.endTime) return formatTimeRangeWithPeriod(exam.startTime, exam.endTime);
  if (exam.startTime) return `${ltr(time12(exam.startTime))}${NBSP}${dayPeriod(exam.startTime)}`;
  return '';
};

/**
 * A final exam in full: QU's period ("الفترة 2"), or another university's date
 * ("الاثنين 9 محرم 1449هـ، 1:00–3:00 م"). null when there is none.
 */
export const formatExam = (exam?: Exam): string | null => {
  if (!exam?.date) return null;
  if (isDatedExam(exam)) {
    const day = exam.day ? `${dayName(exam.day)} ` : '';
    const time = examTimeText(exam);
    return `${day}${formatExamDate(exam.date.trim())}${time ? `${listSep()}${time}` : ''}`;
  }
  return tr(`الفترة ${exam.date}`, `Period ${exam.date}`);
};

/** A short tag for a section: "فترة الاختبار 2", or "الاختبار 9 محرم 1449هـ". */
export const examTag = (exam?: Exam): string | null => {
  if (!exam?.date) return null;
  if (isDatedExam(exam)) return tr(`الاختبار ${formatExamDate(exam.date.trim())}`, `Exam ${formatExamDate(exam.date.trim())}`);
  return tr(`فترة الاختبار ${exam.date}`, `Exam period ${exam.date}`);
};

/** What a section's exam row is called: «فترة الاختبار» (QU), «الاختبار النهائي» (a date). */
export const examHeading = (exam?: Exam): string => (isDatedExam(exam) ? tr('الاختبار النهائي', 'Final exam') : tr('فترة الاختبار', 'Exam period'));

/** «نفس فترة الاختبار مع» (QU), «نفس موعد الاختبار مع» (a date). */
export const sameExamWords = (exam?: Exam): string =>
  isDatedExam(exam) ? tr('نفس موعد الاختبار مع', 'Same exam time as') : tr('نفس فترة الاختبار مع', 'Same exam period as');

/** A course's credit hours, counted once even when several of its sections are chosen (نظري + عملي). */
export const courseHours = (sections: Course[]): number => Math.max(0, ...sections.map(creditHours));

const ACTIVITY_EN: Record<string, string> = { نظري: 'Lecture', عملي: 'Lab', تدريب: 'Tutorial', تمارين: 'Exercises', مشروع: 'Project' };

/** "نظري", "عملي", "تدريب"… as the portal names the section's activity (النشاط); English names in English. */
export const activityLabel = (course: Course): string | null => {
  const raw = activityRaw(course);
  if (!raw || !isEnglish()) return raw;
  return ACTIVITY_EN[raw] ?? raw;
};

/** An activity key (Arabic, from the portal) as shown in the app language. */
export const activityName = (key: string): string => (isEnglish() ? (ACTIVITY_EN[key] ?? key) : key);

/**
 * What a student needs to take a course (`sections`: the whole course, in the portal's order):
 * "يلزمك نظري + عملي يتبعه" when its labs and tutorials are listed under lectures (each goes with the
 * lecture above it), "يلزمك شعبة من كل نوع: عملي + تدريب" otherwise. null when one section is enough.
 */
export const neededHint = (sections: Course[]): string | null => {
  const under = lectureOf(sections);
  if (sections.some((s) => !isLecture(s) && under.get(s.id))) {
    const others = [...new Set(sections.filter((s) => !isLecture(s)).map(activityKey))];
    const follows = others.length === 1 ? 'يتبعه' : others.length === 2 ? 'يتبعانه' : 'تتبعه';
    return tr(
      `يلزمك ${LECTURE} + ${others.join(' + ')} ${follows}`,
      `You need a lecture + its ${others.map((k) => (ACTIVITY_EN[k] ?? k).toLowerCase()).join(' + ')}`,
    );
  }
  const activities = [...new Set(sections.map(activityKey).filter(Boolean))];
  if (activities.length < 2) return null;
  return `${tr('يلزمك شعبة من كل نوع:', 'You need one section of each type:')} ${activities.map(activityName).join(' + ')}`;
};

/** "للنظري 03" on a lab or tutorial; "للنظري 03، لا 01" when another lecture of its course is in the timetable. */
export const lectureLinkText = (link: SectionLink): string => {
  const lecture = link.lecture.section;
  if (link.state !== 'wrong') return tr(`للنظري ${lecture}`, `For lecture ${lecture}`);
  const chosen = link.chosenLectures.map((l) => l.section);
  return tr(`للنظري ${lecture}، لا ${chosen.join('، ')}`, `For lecture ${lecture}, not ${chosen.join(', ')}`);
};

/** "الشعبة 52 للنظري 03، لا 01": a wrong pair, for the message after adding or removing a section. */
export const wrongPairText = (link: SectionLink): string => {
  const chosen = link.chosenLectures.map((l) => l.section);
  return tr(
    `الشعبة ${link.section.section} للنظري ${link.lecture.section}، لا ${chosen.join('، ')}`,
    `Section ${link.section.section} is for lecture ${link.lecture.section}, not ${chosen.join(', ')}`,
  );
};

/**
 * Minutes in one teaching hour. The university counts class time in 50-minute hours (a 100-minute
 * lecture is 2 hours, a 75-minute one 1.5), which is what absence is measured against.
 */
export const TEACHING_HOUR_MINUTES = 50;

/** Teaching hours per week, from the section's time slots (rounded to the nearest half hour). */
export const weeklyHours = (course: Course): number => {
  const minutes = slotsOf(course).reduce(
    (sum, s) => sum + s.days.length * Math.max(0, toMinutes(s.endTime) - toMinutes(s.startTime)),
    0
  );
  return Math.round((minutes / TEACHING_HOUR_MINUTES) * 2) / 2;
};

/**
 * Weekly hours of one course from its chosen sections: one section per activity counts
 * (نظري + عملي …). Two sections of the same activity count once, at the longer one.
 */
export const courseWeeklyHours = (sections: Course[]): number => {
  const byActivity = new Map<string, number>();
  for (const s of sections) {
    const key = activityKey(s);
    byActivity.set(key, Math.max(byActivity.get(key) ?? 0, weeklyHours(s)));
  }
  return [...byActivity.values()].reduce((n, h) => n + h, 0);
};

/** "3 شعب", "شعبتان", ... */
export const sectionsLabel = (count: number): string => {
  if (isEnglish()) return count === 1 ? '1 section' : `${count} sections`;
  if (count === 1) return 'شعبة واحدة';
  if (count === 2) return 'شعبتان';
  if (count >= 3 && count <= 10) return `${count} شعب`;
  return `${count} شعبة`;
};

/** "5 مقررات", ... */
export const coursesLabel = (count: number): string => {
  if (isEnglish()) return count === 0 ? 'No courses' : count === 1 ? '1 course' : `${count} courses`;
  if (count === 0) return 'لا مقررات';
  if (count === 1) return 'مقرر واحد';
  if (count === 2) return 'مقرران';
  if (count >= 3 && count <= 10) return `${count} مقررات`;
  return `${count} مقرراً`;
};

/** "3 ساعات", "ساعتان", ... */
export const hoursLabel = (count: number): string => {
  if (isEnglish()) return count === 1 ? '1 hour' : `${count} hours`;
  if (count === 0) return '0 ساعة';
  if (count === 1) return 'ساعة واحدة';
  if (count === 2) return 'ساعتان';
  if (count >= 3 && count <= 10) return `${count} ساعات`;
  return `${count} ساعة`;
};

export interface CourseGroup {
  code: string;
  name: string;
  sections: Course[];
}

/** Groups sections by course code, keeping the portal's order. */
export const groupCourses = (courses: Course[]): CourseGroup[] => {
  const map = new Map<string, CourseGroup>();
  for (const c of courses) {
    const g = map.get(c.code);
    if (g) g.sections.push(c);
    else map.set(c.code, { code: c.code, name: c.name, sections: [c] });
  }
  return [...map.values()];
};
