/**
 * Course search (offered courses, the phone's course dock, the timetable builder).
 *
 * Course codes come from the portal in several shapes ("MATH.204", "CS 214", "MATH218"), and a
 * student types them however they like ("math204", "cs214", "Math 218"). Spaces and punctuation
 * are ignored on both sides, letters are compared without case, Arabic letters without their
 * hamza / taa marbuta / alef maqsura variants and without diacritics, and Arabic digits as 0-9.
 * Kept free of React Native imports so the tests can run it under plain Node.
 */

/** Text folded for matching (see the header). */
export const searchKey = (text: string): string =>
  text
    .toLowerCase()
    // Diacritics (tashkeel), superscript alef and tatweel
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    // Arabic-Indic and Persian digits
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    // Spaces and punctuation: "MATH.204", "CS 214", "CS-214" all become "math204" / "cs214"
    .replace(/[\s.\-_/\\,،:;()[\]'"`]+/g, '');

/**
 * A test for one search: true when any of the given texts contains what was typed. An empty
 * search (or one with only spaces and punctuation) matches everything.
 */
export const searchMatcher = (query: string): ((...texts: (string | undefined | null)[]) => boolean) => {
  const q = searchKey(query);
  if (!q) return () => true;
  return (...texts) => texts.some((t) => !!t && searchKey(t).includes(q));
};
