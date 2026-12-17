/**
 * Student portal import: scripts injected into the portal WebView and the messages they send back.
 *
 * The page is a third-party site, so every message is treated as untrusted input and
 * checked before it reaches the app's data.
 */
import type { ClassStatus, ClassType, Course, Exam, TimeSlot } from '@/lib/types';

import { parseExamDate } from './edugate.ts';
import { EXTRACTOR_BUNDLE } from './extractor.generated.ts';
import { TIMETABLE_BUNDLE } from './timetable.generated.ts';
import {
  bannerLoginUrl,
  bannerMenuUrl,
  importsTimetable,
  offeredCoursesUrl,
  portalHostOf,
  QU_ID,
  universityDomainOf,
  type University,
} from './universities.ts';

export const PORTAL_HOST = 'stu-gate.qu.edu.sa';
export const OFFERED_COURSES_URL =
  'https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces';

/** MyQU, the university's unified login (username + password, or Nafath). */
export const MYQU_LOGIN_URL = 'https://myqu.qu.edu.sa/login';

const hostOf = (url: string): string | null => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.hostname : null;
  } catch {
    return null;
  }
};

const isUnder = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/**
 * Pages allowed inside the import frame: the university's own sites (MyQU, stu-gate) and
 * Nafath (iam.gov.sa), which MyQU can use to sign in. Anything else opens outside the app.
 */
export const allowImportFrame = (url: string): boolean => {
  if (url === 'about:blank') return true;
  const host = hostOf(url);
  return !!host && (isUnder(host, 'qu.edu.sa') || isUnder(host, 'iam.gov.sa'));
};

/** True while the student is still signing in (MyQU login pages or Nafath). */
export const isLoginPage = (url: string): boolean => {
  const host = hostOf(url);
  if (!host) return false;
  if (isUnder(host, 'iam.gov.sa')) return true;
  let path = '';
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {}
  if (host === 'myqu.qu.edu.sa') return path === '/' || /^\/(login|forget-password|auth|otp|nafath)/.test(path);
  return /login|logon|signin|sso/i.test(path);
};

const POST_FN = `function __quPost(m){try{window.ReactNativeWebView.postMessage(JSON.stringify(m));}catch(e){}}`;

/** The course scripts only ever look at the portal's own pages (stu-gate at QU), never at login pages. */
const onPortal = (host: string) => `location.hostname === ${JSON.stringify(host)}`;

const MYQU_HOST = 'myqu.qu.edu.sa';

/** MyQU's "بوابة الطالب" tile: a link to stu-gate, shown only once the student is signed in. */
const PORTAL_TILE = `a[href*=${JSON.stringify(PORTAL_HOST)}]`;

/** A stu-gate address (offered courses open from a signed-in stu-gate page). */
export const isPortalUrl = (url: string): boolean => hostOf(url) === PORTAL_HOST;

/**
 * What reads the sections in the page: the offered courses reader (window.__quExtract, ATS-Ware
 * portals), or the registered timetable reader (window.__quTimetable, Al Baha's Banner).
 */
interface PageReader {
  bundle: string;
  fn: '__quExtract' | '__quTimetable';
}

const OFFERED_READER: PageReader = { bundle: EXTRACTOR_BUNDLE, fn: '__quExtract' };
const TIMETABLE_READER: PageReader = { bundle: TIMETABLE_BUNDLE, fn: '__quTimetable' };

/**
 * Runs after every page load. Reports how many sections the current page has, and keeps
 * reporting while the page changes (the portal loads tables without full reloads), with whether the
 * student is signed in there. MyQU's home and its login page share one address, so on MyQU that is
 * read from the page: its "بوابة الطالب" tile appears (after the page has loaded) once signed in.
 */
export const scanScriptFor = (portalHost: string, reader: PageReader = OFFERED_READER): string => `(function(){
  ${POST_FN}
  if (location.hostname === ${JSON.stringify(MYQU_HOST)}) {
    if (window.__quMyQuInstalled) { return; }
    window.__quMyQuInstalled = true;
    var last = null;
    function report(){
      var on = false;
      try { on = !!document.querySelector(${JSON.stringify(PORTAL_TILE)}); } catch (e) {}
      if (on === last) { return; }
      last = on;
      __quPost({ type: 'scan', count: 0, url: location.href, signedIn: on });
    }
    report();
    try { new MutationObserver(report).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
    return;
  }
  if (!(${onPortal(portalHost)})) { __quPost({ type: 'scan', count: 0, url: location.href }); return; }
  if (window.__quScanInstalled) { return; }
  window.__quScanInstalled = true;
  ;${reader.bundle};
  var timer = null;
  function signedIn(){
    try {
      if (document.querySelector('input[type="password"]')) return false;
      var out = /خروج|log ?out|sign ?out/i;
      /* The log-out link counts even inside a closed menu: a phone-width page hides it under its menu button. */
      var els = document.querySelectorAll('a, button, [role="button"], [onclick]');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (out.test(el.textContent || '') || out.test(el.getAttribute('href') || '') || out.test(el.getAttribute('onclick') || '')) return true;
      }
      return out.test((document.body && document.body.innerText) || '');
    } catch (e) { return false; }
  }
  function scan(){
    var count = 0;
    try { count = window.${reader.fn}(document).length; } catch (e) { count = 0; }
    __quPost({ type: 'scan', count: count, url: location.href, signedIn: signedIn() });
  }
  scan();
  try {
    new MutationObserver(function(){ clearTimeout(timer); timer = setTimeout(scan, 700); })
      .observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
})(); true;`;

export const SCAN_SCRIPT = scanScriptFor(PORTAL_HOST);

/**
 * Runs when the student taps "extract": sends every section on the page. Where the page leaves the
 * times out of its rows (King Saud's portal), it first asks the portal for them, section by section,
 * in the student's own session, reporting { type: 'times', done, total } as it goes.
 */
export const extractScriptFor = (portalHost: string): string => `(function(){
  ${POST_FN}
  if (!(${onPortal(portalHost)})) { __quPost({ type: 'courses', courses: [] }); return; }
  try {
    if (!window.__quExtract) { ;${EXTRACTOR_BUNDLE}; }
    var courses = window.__quExtract(document);
    var need = 0;
    for (var i = 0; i < courses.length; i++) { if (courses[i].__details) need++; }
    if (!need || !window.__quFillTimes) { __quPost({ type: 'courses', courses: courses }); return; }
    __quPost({ type: 'times', done: 0, total: need });
    window.__quFillTimes(courses, function(done, total){ __quPost({ type: 'times', done: done, total: total }); }).then(
      function(r){ __quPost({ type: 'courses', courses: r.courses, missingTimes: r.missing }); },
      function(){ __quPost({ type: 'courses', courses: courses, missingTimes: need }); }
    );
  } catch (e) {
    __quPost({ type: 'error', message: String((e && e.message) || e) });
  }
})(); true;`;

export const EXTRACT_SCRIPT = extractScriptFor(PORTAL_HOST);

/** Runs when the student taps «استيراد الجدول» on Al Baha's portal: sends the registered timetable. */
export const timetableExtractScriptFor = (portalHost: string): string => `(function(){
  ${POST_FN}
  if (!(${onPortal(portalHost)})) { __quPost({ type: 'courses', courses: [] }); return; }
  try {
    if (!window.__quTimetable) { ;${TIMETABLE_BUNDLE}; }
    __quPost({ type: 'courses', courses: window.__quTimetable(document) });
  } catch (e) {
    __quPost({ type: 'error', message: String((e && e.message) || e) });
  }
})(); true;`;

/**
 * A university's portal for the sign-in import inside the app. QU's goes through MyQU (its own
 * constants above); the others sign in on the portal itself, or on another site of the university
 * (login.psau.edu.sa), sometimes through Nafath.
 */
export interface PortalSite {
  university: University;
  isQu: boolean;
  /**
   * What the import reads: the offered courses (the student then picks sections), or the student's
   * registered timetable (Al Baha's Banner: its sections go straight into the timetable).
   */
  kind: 'offered' | 'timetable';
  /** stu-gate.qu.edu.sa, edugate.ksu.edu.sa, … */
  host: string;
  /**
   * The page the «فتح …» button opens: the signed-in «المقررات المطروحة» page; for a timetable
   * portal its main menu, where the student opens their timetable (that page's address isn't known).
   */
  offeredUrl: string;
  /** Where the sign-in starts: MyQU for QU; elsewhere the courses page, which sends a signed-out student to the portal's login */
  startUrl: string;
  scanScript: string;
  extractScript: string;
  allowUrl: (url: string) => boolean;
}

export function portalSiteOf(u: University): PortalSite {
  const isQu = u.id === QU_ID;
  const timetable = importsTimetable(u);
  const host = portalHostOf(u);
  const domain = universityDomainOf(u);
  const offeredUrl = isQu ? OFFERED_COURSES_URL : timetable ? bannerMenuUrl(u) : offeredCoursesUrl(u);
  return {
    university: u,
    isQu,
    kind: timetable ? 'timetable' : 'offered',
    host,
    offeredUrl,
    startUrl: isQu ? MYQU_LOGIN_URL : timetable ? bannerLoginUrl(u) : offeredUrl,
    scanScript: isQu ? SCAN_SCRIPT : timetable ? scanScriptFor(host, TIMETABLE_READER) : scanScriptFor(host),
    extractScript: isQu ? EXTRACT_SCRIPT : timetable ? timetableExtractScriptFor(host) : extractScriptFor(host),
    allowUrl: isQu
      ? allowImportFrame
      : (url) => {
          if (url === 'about:blank') return true;
          const h = hostOf(url);
          return !!h && (isUnder(h, domain) || isUnder(h, 'iam.gov.sa'));
        },
  };
}

export type PortalMessage =
  /** signedIn: a stu-gate page with the student signed in (no login form, a log-out link). */
  | { type: 'scan'; count: number; url: string; signedIn: boolean }
  /** OPEN_STUDENT_PORTAL_SCRIPT's answer: whether MyQU's "بوابة الطالب" was found (and opened). */
  | { type: 'studentPortal'; found: boolean }
  /** missingTimes: sections the portal gave no times for when asked (King Saud's) */
  | { type: 'courses'; courses: Course[]; missingTimes?: number }
  /** The section times being asked for, one by one (King Saud's portal) */
  | { type: 'times'; done: number; total: number }
  | { type: 'error'; message: string };

const MAX_COURSES = 2000;

const str = (v: unknown, max = 200): string | undefined =>
  typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : undefined;

const DAYS = new Set(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
const TIME = /^\d{1,2}:\d{2}$/;

const days = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string' && DAYS.has(d)) : [];

const time = (v: unknown): string => {
  const s = str(v, 5) ?? '';
  return TIME.test(s) ? s.padStart(5, '0') : '';
};

const slot = (v: unknown): TimeSlot | null => {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  return { days: days(o.days), startTime: time(o.startTime), endTime: time(o.endTime), location: str(o.location) };
};

/**
 * The exam as the page gave it: QU's period number (kept as it is), or on other portals the exam's
 * date and time as the page writes it ("29-04-2027  02:00 م"), which becomes yyyy-mm-dd and 24-hour.
 */
const examOf = (exam: Record<string, unknown>): Exam => {
  const raw = str(exam.date, 60);
  const dated = raw && /\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/.test(raw) ? parseExamDate(raw) : null;
  if (dated) {
    const [y, m, d] = dated.date.split('-').map(Number);
    const day = y >= 1600 ? (['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '') : '';
    return { day: str(exam.day, 10) || day, date: dated.date, startTime: time(exam.startTime) || dated.startTime, endTime: time(exam.endTime) };
  }
  return { day: str(exam.day, 10) ?? '', date: raw?.slice(0, 20), startTime: time(exam.startTime), endTime: time(exam.endTime) };
};

/** Keeps only the fields the app uses, with the expected types. */
const toCourse = (v: unknown): Course | null => {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = str(o.id, 120);
  const code = str(o.code, 30);
  const name = str(o.name);
  if (!id || !code || !name) return null;

  const exam = o.finalExam && typeof o.finalExam === 'object' ? (o.finalExam as Record<string, unknown>) : null;
  const finalExam: Exam | undefined = exam ? examOf(exam) : undefined;

  const status = o.status === 'open' || o.status === 'closed' ? (o.status as ClassStatus) : undefined;
  const classType =
    o.classType === 'practical' || o.classType === 'theoretical' || o.classType === 'exercise'
      ? (o.classType as ClassType)
      : undefined;

  const timeSlots = Array.isArray(o.timeSlots)
    ? o.timeSlots.map(slot).filter((s): s is TimeSlot => !!s)
    : undefined;

  return {
    id,
    code,
    name,
    section: str(o.section, 20) ?? '',
    campus: str(o.campus),
    hours: str(o.hours, 10),
    days: days(o.days),
    startTime: time(o.startTime),
    endTime: time(o.endTime),
    location: str(o.location),
    timeSlots: timeSlots && timeSlots.length > 0 ? timeSlots : undefined,
    instructor: str(o.instructor),
    finalExam,
    status,
    classType,
    activity: str(o.activity, 30) || undefined,
    order: typeof o.__originalIndex === 'number' && Number.isFinite(o.__originalIndex) ? o.__originalIndex : undefined,
  };
};

/** Sorts sections by their row on the portal page (same as the extension), keeping ties in place. */
const inPortalOrder = (courses: Course[]): Course[] =>
  courses
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (a.c.order ?? Infinity) - (b.c.order ?? Infinity) || a.i - b.i)
    .map((x) => x.c);

/** A whole number of things from a message, 0 when it isn't one. */
const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

/** Parses a WebView message; returns null for anything unexpected. */
export const parsePortalMessage = (data: string): PortalMessage | null => {
  let msg: unknown;
  try {
    msg = JSON.parse(data);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object') return null;
  const m = msg as Record<string, unknown>;

  if (m.type === 'scan') {
    const count = typeof m.count === 'number' && Number.isFinite(m.count) ? Math.max(0, Math.floor(m.count)) : 0;
    return { type: 'scan', count, url: str(m.url, 500) ?? '', signedIn: m.signedIn === true };
  }
  if (m.type === 'courses' && Array.isArray(m.courses)) {
    const courses = m.courses.slice(0, MAX_COURSES).map(toCourse).filter((c): c is Course => !!c);
    const missingTimes = whole(m.missingTimes);
    return missingTimes > 0
      ? { type: 'courses', courses: inPortalOrder(courses), missingTimes }
      : { type: 'courses', courses: inPortalOrder(courses) };
  }
  if (m.type === 'times') {
    return { type: 'times', done: whole(m.done), total: whole(m.total) };
  }
  if (m.type === 'error') {
    return { type: 'error', message: str(m.message, 300) ?? '' };
  }
  if (m.type === 'studentPortal') {
    return { type: 'studentPortal', found: m.found === true };
  }
  return null;
};

/**
 * Any MyQU page. Its address does not tell the home (service tiles) from the login page (both can be
 * "/"), so OPEN_STUDENT_PORTAL_SCRIPT looks for the tile on the page itself.
 */
export const isMyQuPage = (url: string): boolean => hostOf(url) === 'myqu.qu.edu.sa';

/**
 * Run on MyQU after signing in: opens its "بوابة الطالب" tile, the link that signs the student in to
 * stu-gate as well. Opening stu-gate's offered courses page straight from MyQU showed stu-gate's own
 * login form instead, because stu-gate only knows the student once they came through that tile.
 * Answers { type: 'studentPortal', found }.
 */
export const OPEN_STUDENT_PORTAL_SCRIPT = `(function(){
  ${POST_FN}
  try {
    var names = ['بوابة الطالب', 'Student Portal', 'Student portal'];
    var els = document.querySelectorAll('a, button, [role="button"], [onclick], div, span, p, h1, h2, h3, h4, h5, h6');
    var hit = document.querySelector(${JSON.stringify(PORTAL_TILE)});
    for (var i = 0; i < els.length && !hit; i++) {
      var t = (els[i].textContent || '').replace(/\\s+/g, ' ').trim();
      if (names.indexOf(t) !== -1) hit = els[i];
    }
    if (!hit) { __quPost({ type: 'studentPortal', found: false }); return; }
    var link = hit.closest ? hit.closest('a[href]') : null;
    __quPost({ type: 'studentPortal', found: true });
    // The tile may open stu-gate in a new window: keep it in this frame, the one the app reads.
    window.open = function(u){ if (u) { location.href = String(u); } return null; };
    if (link && link.href && link.href.indexOf('javascript:') !== 0) { location.href = link.href; }
    else { (hit.closest && hit.closest('button, [role="button"], [onclick]') || hit).click(); }
  } catch (e) { __quPost({ type: 'studentPortal', found: false }); }
})(); true;`;

/**
 * Course evaluations inside the app (reviews.tsx): takes the student to stu-gate's «تقييم المقررات»
 * list once per visit, the way they would go themselves. «فتح صفحة التقييم» used to land on MyQU's
 * home, and the list sits three taps deep in stu-gate's menu.
 *
 * - On MyQU, once signed in (its "بوابة الطالب" tile only appears then): opens that tile, which also
 *   signs the student in to stu-gate (stu-gate opened straight shows its own login form).
 * - On stu-gate: once the page isn't a login form, opens the «تقييم المقررات» link of its side menu
 *   (the menu is in every page, both the old and the new layout).
 * Each step runs once per session (sessionStorage), so the student can then move around freely. If
 * nothing matches (another layout), it does nothing and the student navigates as before.
 */
export const OPEN_EVALUATIONS_SCRIPT = `(function(){
  try {
    var ss = window.sessionStorage;
    var once = function(key){ try { if (ss.getItem(key) === '1') return false; ss.setItem(key, '1'); return true; } catch (e) { return false; } };
    var seen = function(key){ try { return ss.getItem(key) === '1'; } catch (e) { return true; } };
    var text = function(el){ return (el.textContent || '').replace(/\\s+/g, ' ').trim(); };
    var poll = function(step){ var n = 0; var t = setInterval(function(){ n++; if (step() || n > 24) clearInterval(t); }, 500); };
    if (location.hostname === ${JSON.stringify(MYQU_HOST)}) {
      if (seen('quEvalTile')) return;
      poll(function(){
        var tile = document.querySelector(${JSON.stringify(PORTAL_TILE)});
        if (!tile || !tile.href || tile.href.indexOf('javascript:') === 0) return false;
        if (!once('quEvalTile')) return true;
        window.open = function(u){ if (u) { location.href = String(u); } return null; };
        location.href = tile.href;
        return true;
      });
      return;
    }
    if (location.hostname !== ${JSON.stringify(PORTAL_HOST)} || seen('quEvalList')) return;
    if (document.querySelector('.evQ')) { once('quEvalList'); return; }
    poll(function(){
      if (document.querySelector('input[type="password"]')) return false;
      var links = document.querySelectorAll('a');
      for (var i = 0; i < links.length; i++) {
        var label = text(links[i]);
        if (label !== 'تقييم المقررات' && label !== 'Course Evaluation' && label !== 'Courses Evaluation') continue;
        if (!once('quEvalList')) return true;
        var a = links[i];
        var href = a.getAttribute('href') || '';
        if (href && href !== '#' && href.indexOf('javascript:') !== 0) location.href = a.href; else a.click();
        return true;
      }
      return false;
    });
  } catch (e) {}
})(); true;`;
