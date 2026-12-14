/**
 * Display helpers shared by the timetable and the course list:
 * soft course colors, translated day names and section counts.
 */
import type { Language } from '../types';

export interface CourseTheme {
  bg: string;
  text: string;
  border: string;
}

// Soft backgrounds with dark text (all pairs pass 4.5:1 contrast)
const palette: CourseTheme[] = [
  { bg: '#DCEBFF', text: '#1E3A8A', border: '#BBD3FB' },
  { bg: '#D8F3E8', text: '#065F46', border: '#A9E2C8' },
  { bg: '#FFE7CC', text: '#9A3412', border: '#F7C99A' },
  { bg: '#F6DDF0', text: '#86198F', border: '#EBB8DF' },
  { bg: '#E9E3FF', text: '#4C1D95', border: '#CFC3FB' },
  { bg: '#D5F1F6', text: '#155E75', border: '#A5DCE8' },
  { bg: '#FDE2E4', text: '#9F1239', border: '#F7B9BF' },
  { bg: '#FEF3C7', text: '#854D0E', border: '#F2D888' },
  { bg: '#E2F0D9', text: '#3F6212', border: '#C3DFAE' },
  { bg: '#E5E9F2', text: '#334155', border: '#C9D1E0' },
];

/** Same course code always gets the same color. */
export const getCourseTheme = (courseCode: string): CourseTheme => {
  let hash = 0;
  for (let i = 0; i < courseCode.length; i++) {
    hash = courseCode.charCodeAt(i) + ((hash << 5) - hash);
  }
  return palette[Math.abs(hash) % palette.length];
};

interface DayNames {
  sunday: string;
  monday: string;
  tuesday: string;
  wednesday: string;
  thursday: string;
  friday: string;
  saturday: string;
}

/** Turns ["Sun", "Tue"] into "الأحد، الثلاثاء" (or "Sunday, Tuesday"). */
export const formatDays = (days: string[], t: DayNames, language: Language): string => {
  const names: Record<string, string> = {
    Sun: t.sunday,
    Mon: t.monday,
    Tue: t.tuesday,
    Wed: t.wednesday,
    Thu: t.thursday,
    Fri: t.friday,
    Sat: t.saturday,
  };
  return days.map((day) => names[day] ?? day).join(language === 'ar' ? '، ' : ', ');
};

/**
 * True when a section has real lecture days and times.
 * Sections without a time (e.g. projects or online courses) are kept out of
 * the weekly grid and only listed in the summary.
 */
export const hasSchedule = (course: { days: string[]; startTime: string; endTime: string }): boolean =>
  course.days.length > 0 && !!course.startTime && !!course.endTime;

/** "بدون وقت محدد" / "No set time" */
export const noTimeLabel = (language: Language): string =>
  language === 'ar' ? 'بدون وقت محدد' : 'No set time';

const HIJRI_MONTHS = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
const HIJRI_MONTHS_EN = ['Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani', 'Jumada al-Ula', 'Jumada al-Akhirah', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhu al-Qadah', 'Dhu al-Hijjah'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type ExamLike = { date?: string; day?: string; startTime?: string; endTime?: string };

/**
 * QU's portal gives an exam period number ("2"); other universities' pages give the exam's date,
 * yyyy-mm-dd, Hijri when the year is below 1600 ("1449-01-09"), as the app reads them.
 */
export const isDatedExam = (exam?: ExamLike): boolean => /^\d{4}-\d{2}-\d{2}$/.test(exam?.date?.trim() ?? '');

/** "1449-01-09" → "9 محرم 1449هـ", "2027-04-29" → "29 أبريل 2027" */
export const formatExamDate = (date: string, language: Language): string => {
  const [y, m, d] = date.trim().split('-').map(Number);
  if (!y || !m || !d) return date;
  const en = language === 'en';
  if (y < 1600) return en ? `${d} ${HIJRI_MONTHS_EN[m - 1] ?? m} ${y} AH` : `${d} ${HIJRI_MONTHS[m - 1] ?? m} ${y}هـ`;
  return en ? `${d} ${MONTHS_EN[m - 1] ?? m} ${y}` : `${d} ${MONTHS[m - 1] ?? m} ${y}`;
};

/** "14:00" → "2:00 م" / "2:00 PM" */
const clock12 = (time: string, language: Language): string => {
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  const pm = h >= 12;
  const hour = h % 12 || 12;
  const mark = language === 'en' ? (pm ? 'PM' : 'AM') : pm ? 'م' : 'ص';
  return `${hour}:${String(m).padStart(2, '0')} ${mark}`;
};

/** A final exam as words: QU's period ("الفترة 2"), or a date with its time ("9 محرم 1449هـ، 2:00 م"). */
export const examText = (exam: ExamLike | undefined, language: Language): string | null => {
  const date = exam?.date?.trim();
  if (!date) return null;
  if (!isDatedExam(exam)) return language === 'en' ? `Period ${date}` : `الفترة ${date}`;
  const time = exam?.startTime
    ? exam.endTime
      ? `${clock12(exam.startTime, language)} – ${clock12(exam.endTime, language)}`
      : clock12(exam.startTime, language)
    : '';
  return `${formatExamDate(date, language)}${time ? (language === 'en' ? ', ' : '، ') + time : ''}`;
};

/** What makes two final exams fall at the same time: QU's period, or a date with its start time. */
export const examKey = (exam?: ExamLike): string | null => {
  const date = exam?.date?.trim();
  if (!date) return null;
  return isDatedExam(exam) ? `${date} ${exam?.startTime ?? ''}`.trim() : date;
};

/**
 * Final exam text. QU's portal only gives an exam period number, so when a period exists we show
 * just that (never a guessed time); other universities give a date.
 */
export const formatExam = (exam: ExamLike | undefined, t: DayNames, language: Language): string | null => {
  if (!exam) return null;
  if (exam.date) {
    const text = examText(exam, language);
    return isDatedExam(exam) && exam.day ? `${formatDays([exam.day], t, language)} ${text}` : text;
  }
  if (exam.day && exam.startTime && exam.endTime) {
    return `${formatDays([exam.day], t, language)} · ${exam.startTime} – ${exam.endTime}`;
  }
  return null;
};

/** "3 شعب", "شعبتان", "1 section", ... */
export const sectionsLabel = (count: number, language: Language): string => {
  if (language === 'en') {
    return `${count} ${count === 1 ? 'section' : 'sections'}`;
  }
  if (count === 1) return 'شعبة واحدة';
  if (count === 2) return 'شعبتان';
  if (count >= 3 && count <= 10) return `${count} شعب`;
  return `${count} شعبة`;
};

/** "5 مقررات", "1 course", ... */
export const coursesLabel = (count: number, language: Language): string => {
  if (language === 'en') {
    return `${count} ${count === 1 ? 'course' : 'courses'}`;
  }
  if (count === 1) return 'مقرر واحد';
  if (count === 2) return 'مقرران';
  if (count >= 3 && count <= 10) return `${count} مقررات`;
  return `${count} مقرراً`;
};
