/**
 * The Arabic noun that goes after a number written in digits ("5 ساعات", "12 ساعة"). The summary
 * page printed one fixed word after every number («5 ساعة أسبوعياً», «1 مقررات»).
 *
 * No app imports, so the Node tests can run it.
 */

/** The forms of a counted noun (or noun and adjective, which agree with it). */
export interface ArabicCountForms {
  /** After 1, and after 0, 100–102, 200… and fractions (singular): "ساعة معتمدة" */
  one: string;
  /** After 2 (dual): "ساعتان معتمدتان" */
  two: string;
  /** After 3–10, 103–110… (plural): "ساعات معتمدة" */
  few: string;
  /** After 11–99, 111–199… (singular, accusative): "مقرراً", "ساعة معتمدة" */
  many: string;
}

/** The form of the noun that follows `count`. */
export const arabicCountForm = (count: number, forms: ArabicCountForms): string => {
  if (!Number.isInteger(count)) return forms.one;
  const n = Math.abs(count);
  if (n === 2) return forms.two;
  const last = n % 100;
  if (last >= 3 && last <= 10) return forms.few;
  if (last >= 11) return forms.many;
  return forms.one;
};

/** Courses: "1 مقرر", "2 مقرران", "5 مقررات", "11 مقرراً". */
export const COURSES: ArabicCountForms = { one: 'مقرر', two: 'مقرران', few: 'مقررات', many: 'مقرراً' };

/** Sections: "1 شعبة", "2 شعبتان", "5 شعب", "11 شعبة". */
export const SECTIONS: ArabicCountForms = { one: 'شعبة', two: 'شعبتان', few: 'شعب', many: 'شعبة' };

/** Credit hours: "1 ساعة معتمدة", "2 ساعتان معتمدتان", "5 ساعات معتمدة", "15 ساعة معتمدة". */
export const CREDIT_HOURS: ArabicCountForms = {
  one: 'ساعة معتمدة',
  two: 'ساعتان معتمدتان',
  few: 'ساعات معتمدة',
  many: 'ساعة معتمدة',
};

/** Hours a week: "5 ساعات أسبوعياً", "17 ساعة أسبوعياً". */
export const WEEKLY_HOURS: ArabicCountForms = {
  one: 'ساعة أسبوعياً',
  two: 'ساعتان أسبوعياً',
  few: 'ساعات أسبوعياً',
  many: 'ساعة أسبوعياً',
};

/** Clashes: "0 تعارض", "1 تعارض", "2 تعارضان", "5 تعارضات", "11 تعارضاً". */
export const CLASHES: ArabicCountForms = { one: 'تعارض', two: 'تعارضان', few: 'تعارضات', many: 'تعارضاً' };

/**
 * "وتعارض آخر", "وتعارضان آخران", "و 5 تعارضات أخرى", "و 12 تعارضاً آخر": the clashes left out of
 * the summary's note. 1 and 2 are said without the number, as Arabic does.
 */
export const moreClashesArabic = (count: number): string => {
  if (count === 1) return 'وتعارض آخر';
  if (count === 2) return 'وتعارضان آخران';
  return `و ${count} ${arabicCountForm(count, { one: 'تعارض آخر', two: 'تعارضان آخران', few: 'تعارضات أخرى', many: 'تعارضاً آخر' })}`;
};
