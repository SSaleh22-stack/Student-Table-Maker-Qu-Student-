/** The import's wording helpers (the app's own counts and phrases, mobile-app/src/components/GuestImport.tsx). */
import { useLanguage } from '../../contexts/LanguageContext';
import type { Failure } from '../../lib/guestImport';

export type Tr = (ar: string, en: string) => string;

/** tr('عربي', 'English') in the website's language. */
export function useTr(): Tr {
  const { language } = useLanguage();
  return (ar, en) => (language === 'en' ? en : ar);
}

/** "شعبة واحدة", "شعبتان", "3 شعب", "11 شعبة" */
export const sectionsCount = (tr: Tr, n: number): string => {
  if (n === 1) return tr('شعبة واحدة', '1 section');
  if (n === 2) return tr('شعبتان', '2 sections');
  if (n >= 3 && n <= 10) return tr(`${n} شعب`, `${n} sections`);
  return tr(`${n} شعبة`, `${n} sections`);
};

/** "مقرر واحد", "مقرران", "3 مقررات", "11 مقررًا" */
export const coursesCount = (tr: Tr, n: number): string => {
  if (n === 1) return tr('مقرر واحد', '1 course');
  if (n === 2) return tr('مقرران', '2 courses');
  if (n >= 3 && n <= 10) return tr(`${n} مقررات`, `${n} courses`);
  return tr(`${n} مقررًا`, `${n} courses`);
};

/** «استيراد 3 مقررات», «استيراد مقررين» … */
export const importLabel = (tr: Tr, n: number): string => {
  if (n === 1) return tr('استيراد مقرر واحد', 'Import 1 course');
  if (n === 2) return tr('استيراد مقررين', 'Import 2 courses');
  if (n <= 10) return tr(`استيراد ${n} مقررات`, `Import ${n} courses`);
  return tr(`استيراد ${n} مقررًا`, `Import ${n} courses`);
};

/** "3 ساعات", "ساعتان" … for a plan's hours text. */
export const hoursText = (tr: Tr, hours?: string): string | null => {
  const n = Number(hours);
  if (!hours || !Number.isFinite(n) || n <= 0) return null;
  if (n === 1) return tr('ساعة واحدة', '1 hour');
  if (n === 2) return tr('ساعتان', '2 hours');
  return n <= 10 ? tr(`${n} ساعات`, `${n} hours`) : tr(`${n} ساعة`, `${n} hours`);
};

/** «قبل 3 أيام», «قبل ساعتين», «قبل أقل من ساعة» */
export const savedAgo = (tr: Tr, savedAt: number, now = Date.now()): string => {
  const hours = Math.floor(Math.max(0, now - savedAt) / 3600_000);
  if (hours < 1) return tr('قبل أقل من ساعة', 'less than an hour ago');
  if (hours < 24) {
    if (hours === 1) return tr('قبل ساعة', 'an hour ago');
    if (hours === 2) return tr('قبل ساعتين', '2 hours ago');
    return tr(`قبل ${hours} ${hours <= 10 ? 'ساعات' : 'ساعة'}`, `${hours} hours ago`);
  }
  const days = Math.floor(hours / 24);
  if (days === 1) return tr('قبل يوم', 'a day ago');
  if (days === 2) return tr('قبل يومين', '2 days ago');
  return tr(`قبل ${days} ${days <= 10 ? 'أيام' : 'يومًا'}`, `${days} days ago`);
};

export function failureText(tr: Tr, failure: Failure): string {
  if (failure === 'network') {
    return tr('تعذّر الوصول إلى موقع الجامعة. تحقّق من اتصالك بالإنترنت ثم حاول مرة أخرى.', 'Could not reach the university website. Check your internet connection, then try again.');
  }
  if (failure === 'noMajor') {
    return tr('لم يعد هذا التخصص في قائمة الجامعة. اختر تخصصك مرة أخرى.', 'This major is no longer on the university’s list. Choose your major again.');
  }
  if (failure === 'closed') {
    return tr('الجامعة لا تعرض المقررات المطروحة للزوار الآن.', 'The university isn’t showing its offered courses to visitors right now.');
  }
  if (failure === 'busy') {
    return tr('طلبات كثيرة في وقت قصير. انتظر دقيقة ثم حاول مرة أخرى.', 'Too many requests in a short time. Wait a minute, then try again.');
  }
  return tr('تعذّر قراءة صفحة الجامعة. حاول مرة أخرى بعد قليل.', 'Could not read the university’s page. Try again in a moment.');
}
