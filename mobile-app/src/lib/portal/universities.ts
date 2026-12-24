/**
 * The universities and colleges whose offered courses the no-sign-in import can read. They all run
 * the same academic system (ATS-Ware's «البوابة الإلكترونية للنظام الأكاديمي»), with a public
 * «المقررات المطروحة» page for guests:
 *
 *   <base>/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces
 *
 * QU's portal has the system's newer layout (./guest.ts, with the college website's study plans and
 * the QU Student server's backup copy); the others the older one (./edugate.ts).
 *
 * Each was checked from an Android phone (Expo Go) on 12 December 2026. Left out: University of
 * Hafr Al Batin (mygate.uhb.edu.sa/uhb_erp), whose page didn't answer the phone within the import's
 * 25 seconds and, read from a computer, lists no campuses.
 *
 * No imports, so the tests can run it in Node.
 */

/**
 * qu / classic: the ATS-Ware system above. banner: Ellucian Banner 8 (Al Baha), where the sign-in
 * import reads the student's registered timetable instead of the offered courses
 * (./registeredTimetable.ts); it has no guest import here (signInOnly).
 */
export type Layout = 'qu' | 'classic' | 'banner';

export interface University {
  /** Short and stable: saved picks are keyed by it */
  id: string;
  name: string;
  nameEn: string;
  /** The portal's address with its context path, no trailing slash */
  base: string;
  layout: Layout;
  /**
   * Other names students look for it by: the colleges and institutes on its portal (the Royal
   * Commission's portal is Jubail and Yanbu Industrial College's too). The picker's search finds them.
   */
  aliases?: { name: string; nameEn: string }[];
  /**
   * Its guest page lists no sections at all, though signed-in students see them (Prince Sattam: 16
   * majors over 4 campuses, 13 December 2026). Only the two sign-in ways are offered there.
   */
  signInOnly?: boolean;
}

export const QU_ID = 'qu';

/** QU first, then the universities, then the colleges (each in Arabic alphabetical order). */
export const UNIVERSITIES: University[] = [
  { id: QU_ID, name: 'جامعة القصيم', nameEn: 'Qassim University', base: 'https://stu-gate.qu.edu.sa/qu', layout: 'qu' },
  { id: 'iu', name: 'الجامعة الإسلامية بالمدينة المنورة', nameEn: 'Islamic University of Madinah', base: 'https://eduportal.iu.edu.sa/iu', layout: 'classic' },
  { id: 'psau', name: 'جامعة الأمير سطام بن عبدالعزيز', nameEn: 'Prince Sattam bin Abdulaziz University', base: 'https://eserve.psau.edu.sa/ku', layout: 'classic', signInOnly: true },
  { id: 'psu', name: 'جامعة الأمير سلطان', nameEn: 'Prince Sultan University', base: 'https://edugate.psu.edu.sa/psu', layout: 'classic' },
  // Banner 8 in Arabic (PROD_ar). Its public «الجدول الديناميكي» is open, but not read yet: only the
  // signed-in student's timetable is (17 December 2026).
  { id: 'bu', name: 'جامعة الباحة', nameEn: 'Al Baha University', base: 'https://banner.bu.edu.sa/PROD_ar', layout: 'banner', signInOnly: true },
  { id: 'ub', name: 'جامعة بيشة', nameEn: 'University of Bisha', base: 'https://registration.ub.edu.sa/bisha', layout: 'classic' },
  { id: 'ut', name: 'جامعة تبوك', nameEn: 'University of Tabuk', base: 'https://myut.ut.edu.sa/ut', layout: 'classic' },
  { id: 'mu', name: 'جامعة المجمعة', nameEn: 'Majmaah University', base: 'https://edugate.mu.edu.sa/mu', layout: 'classic' },
  { id: 'uom', name: 'جامعة المستقبل', nameEn: 'Al-Mustaqbal University', base: 'https://gate.uom.edu.sa/qpc', layout: 'classic' },
  { id: 'um', name: 'جامعة المعرفة', nameEn: 'AlMaarefa University', base: 'https://portal.um.edu.sa/mcst', layout: 'classic' },
  { id: 'kku', name: 'جامعة الملك خالد', nameEn: 'King Khalid University', base: 'https://registration.kku.edu.sa/kku', layout: 'classic' },
  { id: 'ksu', name: 'جامعة الملك سعود', nameEn: 'King Saud University', base: 'https://edugate.ksu.edu.sa/ksu', layout: 'classic' },
  { id: 'vision', name: 'كليات الرؤية', nameEn: 'Vision Colleges', base: 'https://gate.vision.edu.sa/fc', layout: 'classic' },
  { id: 'amc', name: 'كليات الريان', nameEn: 'Al-Rayan Colleges', base: 'https://sis.amc.edu.sa/amc', layout: 'classic' },
  { id: 'aec', name: 'كليات الشرق العربي', nameEn: 'Arab East Colleges', base: 'https://portal.arabeast.edu.sa/aec', layout: 'classic' },
  { id: 'gc', name: 'كليات الغد للعلوم الطبية التطبيقية', nameEn: 'Alghad Colleges', base: 'https://mygate.gc.edu.sa/alghad', layout: 'classic' },
  { id: 'inaya', name: 'كلية العناية الطبية', nameEn: 'Inaya Medical College', base: 'https://medgate.inaya.edu.sa/imc', layout: 'classic' },
  { id: 'fayha', name: 'كلية الفيحاء', nameEn: 'Al Fayha College', base: 'https://edugate.fayha.edu.sa/fpc', layout: 'classic' },
  { id: 'jic', name: 'كلية جدة العالمية', nameEn: 'Jeddah International College', base: 'https://egate.jicollege.edu.sa/jic', layout: 'classic' },
  {
    id: 'rcjy',
    name: 'كليات الهيئة الملكية بالجبيل وينبع',
    nameEn: 'Royal Commission Colleges, Jubail and Yanbu',
    base: 'https://edugate.rcjy.edu.sa/jyup',
    layout: 'classic',
    // The portal's campuses (checked 12 December 2026)
    aliases: [
      { name: 'كلية الجبيل الصناعية', nameEn: 'Jubail Industrial College' },
      { name: 'كلية ينبع الصناعية', nameEn: 'Yanbu Industrial College' },
      { name: 'معهد الجبيل التقني', nameEn: 'Jubail Technical Institute' },
      { name: 'معهد ينبع التقني', nameEn: 'Yanbu Technical Institute' },
    ],
  },
];

/**
 * Left out of the picker for now: their portals answer, but publish no sections yet (checked on a
 * phone, 13 December 2026; Prince Sattam shows its sections to signed-in students only: signInOnly), so every major would come back empty. They usually publish when
 * registration opens: take an id out of this list to show it again (an over-the-air update is
 * enough). The rest of the app still knows them (the Safari extension, a page shared from them).
 */
export const HIDDEN_UNIVERSITIES = new Set([
  'ub',
  'ut',
  'mu',
  'uom',
  'um',
  'kku',
  'vision',
  'amc',
  'aec',
  'gc',
  'inaya',
  'jic',
  'rcjy',
]);

/** The universities the import's picker offers. */
export const PICKER_UNIVERSITIES: University[] = UNIVERSITIES.filter((u) => !HIDDEN_UNIVERSITIES.has(u.id));

/**
 * The universities whose study plans the app shows («الخطة الدراسية», app/study-plan.tsx): those of
 * the picker whose public plans page guests can read (checked 24 December 2026). Left out: King Saud
 * (its plans page is closed to guests), Prince Sattam (open, but almost every major is empty) and
 * Al Baha (Banner, not looked at).
 */
const WITH_PLANS = new Set([QU_ID, 'iu', 'psu', 'fayha']);
export const PLAN_UNIVERSITIES: University[] = PICKER_UNIVERSITIES.filter((u) => WITH_PLANS.has(u.id));

export const universityById = (id: string): University | undefined => UNIVERSITIES.find((u) => u.id === id);

/**
 * The signed-in student's «المقررات المطروحة» page: the same path on every portal of the system (QU's
 * is the one the sign-in import and the Safari extension were built on; on the others it is
 * «تجريبي», untested with a student account).
 */
export const OFFERED_PATH = '/ui/student/offeredCourses/index/offeredCoursesIndex.faces';

export const offeredCoursesUrl = (u: University): string => `${u.base}${OFFERED_PATH}`;

/**
 * The sign-in import reads the student's registered timetable here (Banner), not the offered
 * courses: its sections go straight into the timetable.
 */
export const importsTimetable = (u: University): boolean => u.layout === 'banner';

/** Banner's sign-in page and its main menu (the timetable page's own address isn't known). */
export const bannerLoginUrl = (u: University): string => `${u.base}/twbkwbis.P_WWWLogin`;
export const bannerMenuUrl = (u: University): string => `${u.base}/twbkwbis.P_GenMenu?name=bmenu.P_MainMnu`;

/** The portal's host name (edugate.ksu.edu.sa). */
export const portalHostOf = (u: University): string => u.base.replace(/^https?:\/\//, '').split('/')[0];

/**
 * The university's own domain (ksu.edu.sa): its sign-in pages may sit on another of its sites
 * (login.psau.edu.sa, sso.ub.edu.sa). Every portal here is under .edu.sa.
 */
export const universityDomainOf = (u: University): string => portalHostOf(u).split('.').slice(-3).join('.');

/** The university whose portal is at this host, if any. */
export const universityAtHost = (host: string): University | undefined =>
  UNIVERSITIES.find((u) => portalHostOf(u) === host.toLowerCase());
