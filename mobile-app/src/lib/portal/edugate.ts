/**
 * The offered courses of the other universities on QU's academic system (./universities.ts), read
 * from their public «المقررات المطروحة» page without signing in. Their portals have the system's
 * older layout (QU's has the newer one, ./guest.ts):
 *
 *   <base>/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces
 *
 * 1. open it: form#myForm with the campus (myForm:select2) and degree (myForm:select1) lists, and on
 *    some portals the terms (myForm:semesterItems)
 * 2. post campus + degree (+ term): the colleges and majors, as a script tree
 *      tree.add(ID, PARENT, 'NAME', 'javascript:setIndex(INDEX);')
 *    colleges hang from the root; KSU puts departments between colleges and majors
 * 3. post a major's INDEX in the field setIndex() fills ("myForm:index", KSU "myForm:indexs") with the
 *    link it clicks ("myForm:commandLink"): the major's page (scheduleCoursesIndex.faces)
 * 4. post that page's search link, every filter at «الكل» (most portals list nothing before it)
 * 5. read table#myForm:timetable: code, name, section, (sequence), activity, hours, gender, status,
 *    and each row's details as hidden inputs: instructor, section (the times, "1 2 3 @t 08:00 ص -
 *    09:40 ص @r ROOM @n …") and on some portals finalExamDate ("29-04-2027  02:00 م").
 *    KSU's rows carry only a campus code: each section's details come from
 *      <context>/ajaxGetSectionAllocationsServlet?courseIndex=ROW&campusCode=CAMPUS
 *    (windows-1256 text: allocations #__# instructor #__# exam day #__# exam time #__# exam date
 *    #__# times), in the same session, read only for the sections the student imports.
 *
 * A major's INDEX is its place in the tree, so a major is kept by its college and name, and its
 * INDEX is looked up again on every read. Portals without a term list show one term, the one open
 * for registration: its value is FIXED_TERM.
 *
 * Study plans come from the public «الخطط الدراسية» page (<base>/ui/guest/major_plans/index/
 * facultiesMajorsIndex.faces): the same tree, then the major's plan parts (required, electives …),
 * each with its courses and their level.
 *
 * Every read is a fresh guest visit with its own cookies (`credentials: 'omit'`, see ./guest.ts).
 */
import type { ClassStatus, Course, Exam, TimeSlot } from '../types';
import {
  blank,
  classTypeOf,
  dayOf,
  GuestError,
  parseRange,
  parseSlots,
  readSelect,
  textOf,
  Visit,
  type Fetch,
  type GuestCollege,
  type GuestCourses,
  type GuestLists,
  type GuestMajor,
  type GuestOption,
  type GuestPick,
  type GuestStep,
} from './guest.ts';
import { ELECTIVES, normalizeName, planCode, type Plan, type PlanCourse } from './plans.ts';

const TREE_PATH = '/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces';
const PLANS_PATH = '/ui/guest/major_plans/index/facultiesMajorsIndex.faces';
const DETAILS_PATH = '/ajaxGetSectionAllocationsServlet';
/** The one term of a portal without a term list */
export const FIXED_TERM = 'current';
/** Section details read at once (KSU) */
const PARALLEL = 6;
/** Plan parts read at most, each two requests */
const MAX_PLAN_PARTS = 14;

/* ── Reading the pages (pure, tested in tests/lib/edugate.test.ts) ── */

/** A select's options without the "------" placeholder some portals put first. */
export function optionsOf(html: string, id: string): GuestOption[] {
  return (readSelect(html, id)?.options ?? []).filter((o) => o.value !== '-500' && !/^[-–_\s]+$/.test(o.label));
}

/** The fields setIndex() fills and clicks: the hidden index, and the link that opens the major. */
export function indexFields(html: string, formId: string): { index: string; link: string } {
  const fn = html.match(/function\s+setIndex\s*\(\s*\w+\s*\)\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  const ids = [...fn.matchAll(/getElementById\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
  return { index: ids[0] ?? `${formId}:index`, link: ids[1] ?? `${formId}:commandLink` };
}

export interface TreeNode {
  id: string;
  parent: string;
  name: string;
  /** setIndex(INDEX) of a major; null for a college or department */
  index: string | null;
}

/** tree.add(ID, PARENT, 'NAME'[, 'LINK']) calls, in order. */
export function readTree(html: string): TreeNode[] {
  const nodes: TreeNode[] = [];
  const re = /tree\.add\(\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*'((?:[^'\\]|\\.)*)'\s*(?:,\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"))?\s*\)/g;
  for (const m of html.matchAll(re)) {
    const link = m[4] ?? m[5] ?? '';
    const index = link.match(/setIndex\(\s*['"]?([^'")]+?)['"]?\s*\)/)?.[1] ?? null;
    nodes.push({ id: m[1], parent: m[2], name: textOf(m[3].replace(/\\(.)/g, '$1')), index });
  }
  return nodes;
}

/** "MRKN-التسويق", "CS-1-علوم الحاسب", "1-3-101-Office Management" → the name after the code. */
export const withoutCode = (name: string): string => {
  const rest = name.replace(/^(?:[A-Z0-9]{1,10}\s?-\s?)+(?=\S)/, '').trim();
  return rest && /[A-Za-z\u0621-\u064A]/.test(rest) ? rest : name;
};

/** The colleges and their majors in a tree (a major's college: its ancestor under the root). */
export function readMajorsTree(html: string): { colleges: GuestCollege[]; majors: GuestMajor[] } {
  const nodes = readTree(html);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const root = nodes.find((n) => n.parent === '-1')?.id ?? '0';
  const collegeOf = (n: TreeNode): TreeNode | null => {
    let cur: TreeNode | undefined = n;
    for (let i = 0; cur && i < 10; i++) {
      if (cur.parent === root) return cur === n ? null : cur;
      cur = byId.get(cur.parent);
    }
    return null;
  };
  const colleges: GuestCollege[] = [];
  const majors: GuestMajor[] = [];
  for (const n of nodes) {
    if (!n.index || !n.name) continue;
    const college = collegeOf(n);
    const collegeId = college?.id ?? root;
    if (!colleges.some((c) => c.id === collegeId)) colleges.push({ id: collegeId, name: college?.name ?? '' });
    majors.push({ index: n.index, name: n.name, collegeId });
  }
  // Without its code a name reads better; a college with two majors of the same name keeps the codes.
  for (const m of majors) {
    const label = withoutCode(m.name);
    if (label !== m.name && !majors.some((o) => o !== m && o.collegeId === m.collegeId && withoutCode(o.name) === label)) m.label = label;
  }
  return { colleges: colleges.sort((a, b) => nodes.findIndex((n) => n.id === a.id) - nodes.findIndex((n) => n.id === b.id)), majors };
}

/** The term a portal without a term list shows (the one open for registration), as the page names it. */
export function termLabelOf(html: string): string {
  const re = /<(span|div|td)\b[^>]*(?:id="(?:regSemester|[^"]*:currentSemester)"|class="(?:semester|currentSemester|fontTextSemester)")[^>]*>([\s\S]{0,400}?)<\/\1>/g;
  for (const m of html.matchAll(re)) {
    const text = textOf(m[2]);
    if (/\d/.test(text) && text.length <= 60) return text;
  }
  return '';
}

/** The link that runs the major page's search: myForm:searchTimeCmd, else the one with the search icon or word. */
export function searchLinkOf(form: string): string | null {
  const named = form.match(/\{'([^']*:searchTimeCmd)':'\1'\}/)?.[1];
  if (named) return named;
  for (const m of form.matchAll(/<a\b[^>]*onclick="[^"]*\{'([^']+)':'\1'\}[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
    if (/search\.(gif|png)|إبحث|ابحث|\bsearch\b/i.test(m[2])) return m[1];
  }
  return null;
}

/** A form's own fields as a visitor would send them: each list at its chosen (or first) option, each text box as it is. */
export function fieldsOf(form: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const m of form.matchAll(/<select\b[^>]*\bname="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
    const list = m[2];
    fields[m[1]] = list.match(/<option\b[^>]*value="([^"]*)"[^>]*\bselected\b/)?.[1] ?? list.match(/<option\b[^>]*value="([^"]*)"/)?.[1] ?? '';
  }
  for (const m of form.matchAll(/<input\b[^>]*>/g)) {
    if (!/type="text"/i.test(m[0])) continue;
    const name = m[0].match(/\bname="([^"]+)"/)?.[1];
    if (name) fields[name] = m[0].match(/\bvalue="([^"]*)"/)?.[1] ?? '';
  }
  return fields;
}

type Column = 'code' | 'name' | 'section' | 'seq' | 'activity' | 'hours' | 'gender' | 'status' | 'details';

/** The table's columns: from its headers when it names them, else the usual order. */
export function columnsOf(headers: string[], firstRow: string[]): Column[] {
  if (headers.filter(Boolean).length >= 5) {
    let seqSeen = false;
    return headers.map((h): Column => {
      if (/النشاط|activity/i.test(h)) return 'activity';
      if (/رمز|code/i.test(h)) return 'code';
      if (/اسم|name/i.test(h)) return 'name';
      if (/التسلسل/.test(h)) return 'seq';
      if (/^seq/i.test(h)) {
        const col: Column = seqSeen ? 'seq' : 'section';
        seqSeen = true;
        return col;
      }
      if (/الشعبة|section/i.test(h)) return 'section';
      if (/الساعات|hours/i.test(h)) return 'hours';
      if (/الجنس|gender/i.test(h)) return 'gender';
      if (/الحالة|status/i.test(h)) return 'status';
      return 'details';
    });
  }
  const cols: Column[] = ['code', 'name', 'section', 'activity', 'hours', 'gender', 'status', 'details'];
  if (/:sectionTxt"/.test(firstRow[3] ?? '')) cols.splice(3, 0, 'seq');
  return cols;
}

/** "لم يحدد من الكلية" and "---" are no instructor. */
const instructorOf = (s: string): string | undefined => {
  const t = blank(s.trim());
  return t && !/^لم ي?حدد|^غير محدد|^TBA$|^Not assigned/i.test(t) ? t : undefined;
};

const pad2 = (s: string) => s.padStart(2, '0');

/** "29-04-2027  02:00 م", "1449-01-09" → yyyy-mm-dd and, when given, the start time. */
export function parseExamDate(text: string): { date: string; startTime: string } | null {
  const t = text.trim();
  const ymd = t.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  const dmy = ymd ? null : t.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  const date = ymd ? `${ymd[1]}-${pad2(ymd[2])}-${pad2(ymd[3])}` : dmy ? `${dmy[3]}-${pad2(dmy[2])}-${pad2(dmy[1])}` : null;
  if (!date) return null;
  const time = t.match(/(\d{1,2}):(\d{2})\s*([صم]|[AaPp][Mm])?\s*$/);
  const start = time ? parseRange(`${time[1]}:${time[2]} ${time[3] ?? ''} - ${time[1]}:${time[2]} ${time[3] ?? ''}`)?.startTime ?? '' : '';
  return { date, startTime: start };
}

/** A Gregorian date's week day (Hijri dates, years below 1600, have none here). */
const weekDayOf = (date: string): string => {
  const [y, m, d] = date.split('-').map(Number);
  if (y < 1600) return '';
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
};

const statusOf = (s: string): ClassStatus | undefined => (/مفتوح|open/i.test(s) ? 'open' : /مغلق|closed/i.test(s) ? 'closed' : undefined);

/** A row's hidden detail fields (instructor, section, finalExamDate, campusDet) by name. */
const hiddenOf = (cell: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of cell.matchAll(/<input\b[^>]*>/g)) {
    const id = m[0].match(/\bid="[^"]*:(\w+)"/)?.[1];
    const value = m[0].match(/\bvalue="([^"]*)"/)?.[1];
    if (id && value !== undefined) out[id] = textOf(value);
  }
  return out;
};

export interface ClassicRow {
  course: Course;
  /** KSU: what its details request needs (the row's place in the search, its campus code) */
  details?: { row: string; campus: string };
}

/**
 * The sections table of a major's page. `campus` is the campus the student picked (as the app
 * shows it). A lab row without hours takes its course's hours from the course's other rows.
 */
export function readClassicSections(html: string, campus?: string): ClassicRow[] {
  const table = html.match(/<table\b[^>]*\bid="[^"]*:timetable"[^>]*>([\s\S]*?)<\/table>/i)?.[1];
  if (!table) return [];
  const headers = [...(table.match(/<thead>([\s\S]*?)<\/thead>/i)?.[1] ?? '').matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => textOf(m[1]));
  const rows = [...table.matchAll(/<tr\b[^>]*class="ROW\d"[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]));
  if (!rows.length) return [];
  const cols = columnsOf(headers, rows[0]);
  const out: ClassicRow[] = [];
  rows.forEach((cells, i) => {
    const get = (col: Column) => {
      const at = cols.indexOf(col);
      return at >= 0 && at < cells.length ? cells[at] : '';
    };
    const code = textOf(get('code'));
    const section = textOf(get('section'));
    // A term without sections still has one template row of "---".
    if (!/\d/.test(code) || !/\d/.test(section)) return;
    const hidden = Object.assign({}, ...cells.map(hiddenOf)) as Record<string, string>;
    const activity = blank(textOf(get('activity')));
    const statusCell = cells.find((c) => statusOf(textOf(c)) && /<span\b/i.test(c)) ?? get('status');
    const slots = hidden.section ? parseSlots(hidden.section) : [];
    const exam = hidden.finalExamDate ? parseExamDate(hidden.finalExamDate) : null;
    const course: Course = {
      id: `${code.replace(/\s+/g, '')}-${section}-${i}`,
      code,
      name: textOf(get('name')) || code,
      section,
      campus: campus || undefined,
      hours: blank(textOf(get('hours'))) || undefined,
      days: [],
      startTime: '',
      endTime: '',
      instructor: instructorOf(hidden.instructor ?? ''),
      finalExam: exam ? { day: weekDayOf(exam.date), date: exam.date, startTime: exam.startTime, endTime: '' } : undefined,
      status: statusOf(textOf(statusCell)),
      classType: classTypeOf(activity),
      activity: activity || undefined,
      order: i,
    };
    out.push({ course: withSlots(course, slots), details: hidden.campusDet !== undefined && !hidden.section ? { row: String(i), campus: hidden.campusDet } : undefined });
  });
  const hours = new Map<string, string>();
  for (const r of out) if (r.course.hours && !hours.has(r.course.code)) hours.set(r.course.code, r.course.hours);
  for (const r of out) if (!r.course.hours) r.course.hours = hours.get(r.course.code);
  return out;
}

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A section with its meeting times (the first one also as its days, time and room; its days in week order). */
export function withSlots(course: Course, slots: TimeSlot[]): Course {
  const first = slots[0];
  return {
    ...course,
    days: [...new Set(slots.flatMap((s) => s.days))].sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b)),
    startTime: first?.startTime ?? '',
    endTime: first?.endTime ?? '',
    location: first?.location,
    timeSlots: slots.length > 1 ? slots : undefined,
  };
}

/** One section's details from KSU's servlet; null when the answer isn't one (an ended session). */
export function readSectionDetails(text: string): { instructor?: string; slots: TimeSlot[]; exam?: Exam } | null {
  const parts = text.split('#__#');
  if (parts.length < 6) return null;
  const date = parseExamDate(textOf(parts[4]))?.date;
  const range = parseRange(textOf(parts[3]));
  const day = dayOf(textOf(parts[2])) ?? '';
  return {
    instructor: instructorOf(textOf(parts[1])),
    slots: parseSlots(textOf(parts[5])),
    exam: date ? { day: day || weekDayOf(date), date, startTime: range?.startTime ?? '', endTime: range?.endTime ?? '' } : undefined,
  };
}

/* windows-1256 (KSU's servlet answers in it; the app has no TextDecoder for it). */

const CP1256_HIGH =
  '\u20AC\u067E\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0679\u2039\u0152\u0686\u0698\u0688' +
  '\u06AF\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u06A9\u2122\u0691\u203A\u0153\u200C\u200D\u06BA' +
  '\u00A0\u060C\u00A2\u00A3\u00A4\u00A5\u00A6\u00A7\u00A8\u00A9\u06BE\u00AB\u00AC\u00AD\u00AE\u00AF' +
  '\u00B0\u00B1\u00B2\u00B3\u00B4\u00B5\u00B6\u00B7\u00B8\u00B9\u061B\u00BB\u00BC\u00BD\u00BE\u061F' +
  '\u06C1\u0621\u0622\u0623\u0624\u0625\u0626\u0627\u0628\u0629\u062A\u062B\u062C\u062D\u062E\u062F' +
  '\u0630\u0631\u0632\u0633\u0634\u0635\u0636\u00D7\u0637\u0638\u0639\u063A\u0640\u0641\u0642\u0643' +
  '\u00E0\u0644\u00E2\u0645\u0646\u0647\u0648\u00E7\u00E8\u00E9\u00EA\u00EB\u0649\u064A\u00EE\u00EF' +
  '\u064B\u064C\u064D\u064E\u00F4\u064F\u0650\u00F7\u0651\u00F9\u0652\u00FB\u00FC\u200E\u200F\u06D2';

export function decodeWindows1256(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 4096) {
    const chunk = bytes.subarray(i, i + 4096);
    out += String.fromCharCode(...Array.from(chunk, (b) => (b < 0x80 ? b : CP1256_HIGH.charCodeAt(b - 0x80))));
  }
  return out;
}

/* ── Plans ── */

const LEVELS_EN = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const LEVELS_AR = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر', 'الحادي عشر', 'الثاني عشر'];

/**
 * A plan level as the app names QU's: "الأول", "أول" or "First" → "المستوى الأول", "3" →
 * "المستوى 3". A level the page already names ("Level 2", «المستوى الأول»), or any other text
 * («تحضيري ثاني»), stays.
 */
export function levelName(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || /المستوى|level/i.test(t)) return t;
  if (/^\d+$/.test(t)) return `المستوى ${t}`;
  const en = LEVELS_EN.indexOf(t.toLowerCase());
  if (en >= 0) return `المستوى ${LEVELS_AR[en]}`;
  if (/^(ال)?(أول|اول|ثاني|ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع|عاشر|حادي عشر|ثاني عشر)$/.test(t)) return `المستوى ${t.startsWith('ال') ? t : `ال${t}`}`;
  return t;
}

const ACTIVITY_SUFFIX = /\s*\((نظري|عملي|تمارين|تدريب|تمرين|محاضرات|محاضرة|معمل|مختبر|lecture|lab|tutorial|practical|theory)\)\s*$/i;

export interface PlanPart {
  /** The plan's first term («الفصل الدراسي الأول (2012/2013)»): an edition */
  edition: string;
  category: string;
  elective: boolean;
  /** The hours the student takes from this part */
  hours?: number;
  /** What to post to open it */
  fields: Record<string, string>;
  link: string;
}

/** A major's plan parts (rows of its plans page). */
export function readPlanParts(form: string): PlanPart[] {
  const parts: PlanPart[] = [];
  for (const r of form.matchAll(/<tr\b[^>]*class="ROW\d"[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]);
    const link = r[1].match(/\{'([^']+)':'\1'\}/)?.[1];
    if (!link || cells.length < 7) continue;
    const fields: Record<string, string> = {};
    for (const i of r[1].matchAll(/<input\b[^>]*type="hidden"[^>]*>/gi)) {
      const name = i[0].match(/\bname="([^"]+)"/)?.[1];
      if (name) fields[name] = i[0].match(/\bvalue="([^"]*)"/)?.[1] ?? '';
    }
    const text = cells.map((c) => textOf(c.replace(/<script\b[\s\S]*?<\/script>/gi, '')));
    parts.push({ edition: text[2], category: text[5], elective: /اختيار|إختيار|elective|optional/i.test(text[6]), hours: Number(text[3]) || undefined, fields, link });
  }
  return parts;
}

/** The newest edition's parts: the one whose first term has the latest year. */
export function newestParts(parts: PlanPart[]): PlanPart[] {
  const year = (s: string) => Math.max(0, ...(s.match(/\d{4}/g) ?? []).map(Number));
  const best = Math.max(0, ...parts.map((p) => year(p.edition)));
  return parts.filter((p) => year(p.edition) === best);
}

/** A plan part's courses: code, name (its activity dropped), hours, level. */
export function readPlanCourses(html: string, part: Pick<PlanPart, 'category' | 'elective'>): PlanCourse[] {
  const courses: PlanCourse[] = [];
  for (const r of html.matchAll(/<tr\b[^>]*class="ROW\d"[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => textOf(c[1]));
    if (cells.length < 3) continue;
    const code = planCode(cells[0]);
    if (!code || !/\d/.test(code)) continue;
    const hours = cells[2];
    const level = part.elective ? ELECTIVES : levelName(cells[3] ?? '') || part.category || ELECTIVES;
    courses.push({ code, name: cells[1].replace(ACTIVITY_SUFFIX, '') || code, hours: /\d/.test(hours) ? hours : undefined, level });
  }
  return courses;
}

/* ── Talking to the portals ── */

/**
 * One guest session per portal, shared by the import's reads, one read at a time.
 *
 * The portals' load balancers send each connection to one server, and phones keep connections
 * open between requests: with two sessions at once, a request of one session can reach the other
 * session's server, which answers with an error page (seen on KSU). With a single session, every
 * request reaches the server that holds it. Reads take turns because KSU keeps a session's last
 * search for the section details that follow it.
 */
class Portal {
  private visit: Visit;
  private turn: Promise<unknown> = Promise.resolve();
  /** The pick whose sections this session searched last (KSU reads section details from it) */
  searched: string | null = null;
  private readonly base: string;
  private readonly fetchImpl: Fetch;

  constructor(base: string, fetchImpl: Fetch) {
    this.base = base;
    this.fetchImpl = fetchImpl;
    this.visit = this.newVisit();
  }

  private newVisit(): Visit {
    return new Visit(this.fetchImpl, { formId: null, origin: new URL(this.base).origin, sessionInPath: true });
  }

  /** Runs `task` once the reads before it are done; after a failed read the next starts a new session. */
  run<T>(task: (visit: Visit) => Promise<T>): Promise<T> {
    const next = this.turn.then(() => task(this.visit));
    this.turn = next.catch(() => {
      this.visit = this.newVisit();
      this.searched = null;
    });
    return next;
  }
}

const portals = new WeakMap<Fetch, Map<string, Portal>>();

function portalOf(base: string, fetchImpl: Fetch): Portal {
  let byBase = portals.get(fetchImpl);
  if (!byBase) portals.set(fetchImpl, (byBase = new Map()));
  let portal = byBase.get(base);
  if (!portal) byBase.set(base, (portal = new Portal(base, fetchImpl)));
  return portal;
}

/** Step 1: the campuses and degrees. */
export function loadClassicLists(base: string, fetchImpl: Fetch = fetch): Promise<GuestLists> {
  return portalOf(base, fetchImpl).run(async (visit) => {
    const html = await visit.open(base + TREE_PATH);
    const id = visit.form?.id ?? 'myForm';
    const campuses = optionsOf(html, `${id}:select2`);
    const degrees = optionsOf(html, `${id}:select1`);
    if (!campuses.length || !degrees.length) throw new GuestError('portal');
    return { campuses, degrees };
  });
}

/** Opens a tree page and posts the campus and degree (and term): its tree, and what the next posts need. */
async function openTree(visit: Visit, url: string, campus: string, degree: string, term?: string) {
  const first = await visit.open(url);
  const form = visit.form!;
  const fields: Record<string, string> = { ...fieldsOf(form.body) };
  const { index, link } = indexFields(first, form.id);
  const terms = optionsOf(first, `${form.id}:semesterItems`);
  const termValue = terms.length ? (terms.some((t) => t.value === term) ? term! : (readSelect(first, `${form.id}:semesterItems`)?.selected ?? terms[0].value)) : null;
  Object.assign(fields, { [`${form.id}:select2`]: campus, [`${form.id}:select1`]: degree, [index]: '' });
  if (termValue) fields[`${form.id}:semesterItems`] = termValue;
  const tree = await visit.post(fields);
  return { first, tree, fields, index, link, terms, term: termValue };
}

/** Step 2: the colleges and majors of a campus and degree. */
export function loadClassicMajors(base: string, campus: string, degree: string, fetchImpl: Fetch = fetch) {
  return portalOf(base, fetchImpl).run(async (visit) => readMajorsTree((await openTree(visit, base + TREE_PATH, campus, degree)).tree));
}

export interface ClassicCourses extends GuestCourses {
  /**
   * Set when the sections came without times (KSU): reads the details (times, instructor, exam) of
   * these of its sections, one request each, `onProgress` after each. Other courses pass through
   * as they are; `missing` counts the sections whose details couldn't be read (they stay as they were).
   */
  readTimes?: (sections: Course[], onProgress?: (done: number, total: number) => void) => Promise<{ courses: Course[]; missing: number }>;
}

/** Steps 1–5 for a major and term: the page's terms, and the major's page after its search. */
async function searchMajor(visit: Visit, base: string, pick: GuestPick, onStep?: (step: GuestStep) => void) {
  onStep?.(1);
  const { first, tree, fields, index, link, terms, term } = await openTree(visit, base + TREE_PATH, pick.campus, pick.degree, pick.term);
  const major = readMajorsTree(tree).majors.find((m) => m.collegeId === pick.collegeId && m.name === pick.major);
  if (!major) throw new GuestError('noMajor');
  onStep?.(2);
  let html = await visit.post({ ...fields, [index]: major.index, [link]: link });
  onStep?.(3);
  const search = searchLinkOf(visit.form!.body);
  if (search) html = await visit.post({ ...fieldsOf(visit.form!.body), [search]: search });
  const termList: GuestOption[] = terms.length ? terms : [{ value: FIXED_TERM, label: termLabelOf(html) || termLabelOf(first) }];
  return { html, terms: termList, term: term ?? FIXED_TERM };
}

const pickKey = (p: GuestPick) => JSON.stringify([p.campus, p.degree, p.collegeId, p.major, p.term]);

/**
 * A major's sections for a term (the portal's current one when `pick.term` isn't listed).
 * `campusLabel` goes on each section as its campus.
 */
export function loadClassicCourses(
  base: string,
  pick: GuestPick,
  { campusLabel, onStep, fetchImpl = fetch }: { campusLabel?: string; onStep?: (step: GuestStep) => void; fetchImpl?: Fetch } = {},
): Promise<ClassicCourses> {
  const portal = portalOf(base, fetchImpl);
  return portal.run(async (visit) => {
    const read = await searchMajor(visit, base, pick, onStep);
    const searched = { ...pick, term: read.term };
    portal.searched = pickKey(searched);
    const rows = readClassicSections(read.html, campusLabel);
    const result: ClassicCourses = { terms: read.terms, term: read.term, courses: rows.map((r) => r.course) };
    if (rows.some((r) => r.details)) result.readTimes = (sections, onProgress) => portal.run((v) => readTimes(v, sections, onProgress));

    /** The details of `sections`, from this session's search of the major (searched again when it isn't the last). */
    async function readTimes(v: Visit, all: Course[], onProgress?: (done: number, total: number) => void): Promise<{ courses: Course[]; missing: number }> {
      const keyOf = (c: Course) => `${c.code}|${c.section}|${c.activity ?? ''}`;
      // Only this major's sections that came without their details (not the timetable's own).
      const needed = new Set(rows.filter((r) => r.details).map((r) => keyOf(r.course)));
      const sections = all.filter((s) => needed.has(keyOf(s)));
      const done = new Map<string, Course>();
      let count = 0;
      let current = rows;
      for (let round = 0; round < 2 && done.size < sections.length; round++) {
        if (round > 0 || portal.searched !== pickKey(searched)) {
          const again = await searchMajor(v, base, searched);
          portal.searched = pickKey(searched);
          current = readClassicSections(again.html, campusLabel);
        }
        // Each section's row in this search (by code, section and activity: a row's place can move).
        const rowOf = new Map(current.filter((r) => r.details).map((r) => [keyOf(r.course), r]));
        const queue = sections.filter((s) => !done.has(s.id) && rowOf.has(keyOf(s)));
        let failed = false;
        const worker = async () => {
          for (let s = queue.shift(); s; s = queue.shift()) {
            const details = await sectionDetails(base, v, rowOf.get(keyOf(s))!.details!).catch(() => null);
            if (!details) {
              failed = true;
              continue;
            }
            done.set(s.id, { ...withSlots(s, details.slots), instructor: details.instructor ?? s.instructor, finalExam: details.exam ?? s.finalExam });
            onProgress?.(++count, sections.length);
          }
        };
        await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
        if (!failed) break;
      }
      return { courses: all.map((s) => done.get(s.id) ?? s), missing: sections.length - done.size };
    }
    return result;
  });
}

/** One section's details (KSU), in the session that searched; null when the answer isn't one. */
async function sectionDetails(base: string, visit: Visit, ref: { row: string; campus: string }) {
  const url = `${base}${DETAILS_PATH}?courseIndex=${encodeURIComponent(ref.row)}&campusCode=${encodeURIComponent(ref.campus)}`;
  const res = await visit.request(url, { method: 'POST', body: '', contentType: 'application/x-www-form-urlencoded; charset=UTF-8', accept: '*/*' });
  if (!res.ok) return null;
  return readSectionDetails(await textIn1256(res));
}

/** A response's text, decoded as windows-1256 when it says so. */
async function textIn1256(res: Response): Promise<string> {
  if (!/1256/.test(res.headers.get('content-type') ?? '')) return res.text();
  const copy = res.clone();
  try {
    return decodeWindows1256(new Uint8Array(await res.arrayBuffer()));
  } catch {
    return copy.text();
  }
}

/**
 * A major's study plan from the portal's public plans page: every part of its newest edition, each
 * course once (required parts by their level, electives together). null when the page is closed to
 * guests or the major isn't on it. Never throws.
 */
export async function loadClassicPlan(
  base: string,
  pick: { campus: string; degree: string; major: string; collegeName: string },
  fetchImpl: Fetch = fetch,
): Promise<Plan | null> {
  try {
    return await portalOf(base, fetchImpl).run((visit) => readPlan(visit, base, pick));
  } catch {
    return null;
  }
}

/** One edition of a plan, with the hours of its parts added up. */
export interface ClassicEdition {
  /** The plan's first term, as the portal writes it */
  from: string;
  required: number;
  elective: number;
  courses: PlanCourse[];
}

/** At most this many editions of a plan are read (each part of each is two requests). */
const MAX_EDITIONS = 3;

/**
 * Every edition of a major's plan on the portal's public plans page, newest first (nearly always
 * one); none when the major has no plan there. Throws when the page can't be read, unlike
 * loadClassicPlan.
 */
export async function loadClassicEditions(
  base: string,
  pick: { campus: string; degree: string; major: string; collegeName: string },
  fetchImpl: Fetch = fetch,
): Promise<ClassicEdition[]> {
  return portalOf(base, fetchImpl).run(async (visit) => {
    let left = await openPlanParts(visit, base, pick);
    const editions: PlanPart[][] = [];
    while (left.length && editions.length < MAX_EDITIONS) {
      const newest = newestParts(left);
      // Two terms of the same year are two editions.
      const parts = newest.filter((p) => p.edition === newest[0].edition);
      editions.push(parts.slice(0, MAX_PLAN_PARTS));
      left = left.filter((p) => p.edition !== parts[0].edition);
    }
    const read = await readParts(visit, editions.flat());
    const sum = (parts: PlanPart[]) => parts.reduce((n, p) => n + (p.hours ?? 0), 0);
    return editions
      .map((parts) => ({
        from: parts[0].edition,
        required: sum(parts.filter((p) => !p.elective)),
        elective: sum(parts.filter((p) => p.elective)),
        courses: mergeParts(parts.map((p) => read.get(p) ?? [])),
      }))
      .filter((e) => e.courses.length > 0);
  });
}

/** The parts of a major's plans (the page stays on their list); none when the major isn't on the page. */
async function openPlanParts(visit: Visit, base: string, pick: { campus: string; degree: string; major: string; collegeName: string }): Promise<PlanPart[]> {
  const { tree, fields, index, link } = await openTree(visit, base + PLANS_PATH, pick.campus, pick.degree);
  const { colleges, majors } = readMajorsTree(tree);
  const name = normalizeName(pick.major);
  const college = colleges.find((c) => normalizeName(c.name) === normalizeName(pick.collegeName));
  const major =
    majors.find((m) => normalizeName(m.name) === name && (!college || m.collegeId === college.id)) ?? majors.find((m) => normalizeName(m.name) === name);
  if (!major) return [];
  await visit.post({ ...fields, [index]: major.index, [link]: link });
  return readPlanParts(visit.form!.body);
}

/** The courses of each part, opened one after the other from the list. */
async function readParts(visit: Visit, parts: PlanPart[]): Promise<Map<PlanPart, PlanCourse[]>> {
  const out = new Map<PlanPart, PlanCourse[]>();
  for (let i = 0; i < parts.length; i++) {
    // The list's links keep their names; each post needs the list's current view state.
    const part = i === 0 ? parts[0] : (readPlanParts(visit.form!.body).find((p) => p.link === parts[i].link) ?? parts[i]);
    const details = await visit.post({ ...part.fields, [part.link]: part.link });
    out.set(parts[i], readPlanCourses(details, parts[i]));
    if (i < parts.length - 1) {
      const back = backLinkOf(visit.form!.body);
      if (!back) break;
      await visit.post({ [back]: back });
    }
  }
  return out;
}

/** A plan's parts in one list, each course once, with its hours from whichever row gives them. */
function mergeParts(lists: PlanCourse[][]): PlanCourse[] {
  const courses: PlanCourse[] = [];
  for (const c of lists.flat()) {
    const prev = courses.find((p) => p.code === c.code);
    if (!prev) courses.push(c);
    else if (!prev.hours && c.hours) prev.hours = c.hours;
  }
  return courses;
}

async function readPlan(visit: Visit, base: string, pick: { campus: string; degree: string; major: string; collegeName: string }): Promise<Plan | null> {
  const parts = newestParts(await openPlanParts(visit, base, pick)).slice(0, MAX_PLAN_PARTS);
  const courses = mergeParts([...(await readParts(visit, parts)).values()]);
  return courses.length ? { source: 'portal', courses } : null;
}

/** A page's «رجوع» link. */
function backLinkOf(form: string): string | null {
  const titled = form.match(/<a\b[^>]*title="(?:رجوع|Back)"[^>]*onclick="[^"]*\{'([^']+)':'\1'\}/i)?.[1];
  if (titled) return titled;
  for (const m of form.matchAll(/<a\b[^>]*onclick="[^"]*\{'([^']+)':'\1'\}[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
    if (/رجوع|back/i.test(textOf(m[2])) || /class="backButton"/.test(m[0])) return m[1];
  }
  return null;
}
