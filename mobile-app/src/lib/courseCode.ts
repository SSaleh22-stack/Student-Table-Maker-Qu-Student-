/**
 * How a course code is shown. The portal's data writes codes three ways ("CHEM101", "IC 102",
 * "MATH.204") but the portal itself always shows letters, a space, then the number ("MATH 204").
 * Display only: saved data keeps the code as imported, because GPA grades, absences, Suggest picks,
 * tasks and notebooks (and their backups) are keyed by it.
 *
 * No imports, so the tests can run it in Node.
 */

/** What a course added by hand stores when the student leaves the section empty (manualCourses NO_SECTION). */
const SECTION_NOT_SET = '—';

/** "MATH.204", "MATH204", "math 204" → "MATH 204". Anything else comes back trimmed, as it was. */
export function displayCode(code: string): string {
  const t = (code ?? '').trim();
  const m = /^([A-Za-z\u0621-\u064A]+)[\s._-]*(\d+[A-Za-z]?)$/.exec(t);
  return m ? `${m[1].toUpperCase()} ${m[2]}` : t;
}

/** true when the section has a real number (not empty, not the "—" of a course added by hand). */
export function hasSectionNumber(section: string | undefined): boolean {
  const s = (section ?? '').trim();
  return s !== '' && s !== SECTION_NOT_SET;
}

/**
 * "MATH 204 · 03", or with a word "MATH 204 · الشعبة 03". Just "ART 101" when a course added by
 * hand has no section number, instead of "ART101 · —".
 */
export function codeAndSection(c: { code: string; section?: string }, word?: string): string {
  const code = displayCode(c.code);
  if (!hasSectionNumber(c.section)) return code;
  const section = (c.section as string).trim();
  return word ? `${code} · ${word} ${section}` : `${code} · ${section}`;
}
