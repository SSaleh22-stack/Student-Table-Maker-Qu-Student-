/**
 * The offered courses without signing in: stu-gate's public «المقررات المطروحة» page for guests.
 *
 *   https://stu-gate.qu.edu.sa/qu/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces
 *
 * It is a JSF page, read in the same steps a visitor clicks through:
 *   1. open it: the campus (select2) and degree (select1) lists
 *   2. post campus + degree with «إظهار» (showLink): the colleges and their majors, as hidden spans
 *      <span class="r" data-id="COLLEGE">…</span> and <span class="m" data-p="COLLEGE" data-i="INDEX">…</span>
 *   3. post a major's INDEX (hidden "index" + commandLink): that major's page, with the term list
 *      (semesterSelect) and the sections of the first term
 *   4. post another term (semesterSelect, the list submits itself on change): that term's sections
 * Each post carries the page's javax.faces.ViewState. A major's INDEX is its place in the list, so a
 * major is kept by its college and name, and its INDEX is looked up again on every read.
 *
 * Every read starts a fresh guest session (two cookies: JSESSIONID and a load-balancer cookie), kept
 * here by hand with `credentials: 'omit'`: the phone's own cookie store holds the student's signed-in
 * portal session (shared with the portal web views), and a guest read must never send or replace it.
 *
 * The guest page has no exam periods and no campus per section; the sections are read from the page
 * HTML as text (React Native has no DOM). The time strings are the signed-in page's format, parsed as
 * src/content/extractCourses.ts does.
 */
import type { ClassStatus, ClassType, Course, TimeSlot } from '../types';

export const GUEST_URL = 'https://stu-gate.qu.edu.sa/qu/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces';
const ORIGIN = 'https://stu-gate.qu.edu.sa';
const TIMEOUT_MS = 25_000;

export interface GuestOption {
  value: string;
  label: string;
}

export interface GuestCollege {
  id: string;
  name: string;
}

export interface GuestMajor {
  /** Its place in the page's list: changes when the list changes, so look it up again before use */
  index: string;
  name: string;
  collegeId: string;
  /** The name to show when it differs from `name` (the other universities' code prefix dropped) */
  label?: string;
}

/** What the student picked; the major by its college and name. */
export interface GuestPick {
  campus: string;
  degree: string;
  collegeId: string;
  major: string;
  /** A term's value (e.g. "482"); empty: the latest term offered */
  term: string;
}

/** network: no answer; portal: an answer we can't read; noMajor: the major left the list; closed: the university keeps the page from guests */
export type GuestFailure = 'network' | 'portal' | 'noMajor' | 'closed';

export class GuestError extends Error {
  readonly kind: GuestFailure;

  constructor(kind: GuestFailure) {
    super(kind);
    this.kind = kind;
  }
}

/* ── Reading the page (pure, tested in tests/lib/guestPortal.test.ts) ── */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export const decodeHtml = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** The text of an HTML fragment: tags dropped, entities decoded, spaces squeezed. */
export const textOf = (html: string): string => decodeHtml(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

const attr = (tag: string, name: string): string | null => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, 'i'));
  return m ? decodeHtml(m[1]) : null;
};

/** The page's own forms around the content: never the one to post to. */
const CHROME_FORMS = /^(headerForm|menuForm|menu-form)$/;

/** A page's form, as ./guest.ts and ./edugate.ts post to it. */
export interface PageForm {
  id: string;
  action: string;
  viewState: string;
  /** The form's HTML (its fields and links) */
  body: string;
}

/**
 * A page's form: <form id="main"> by default; `id: null` takes the page's last form that isn't
 * the header or menu (the other universities' pages rename it on some steps). `origin` resolves
 * its action.
 */
export function readForm(html: string, { id = 'main', origin = ORIGIN }: { id?: string | null; origin?: string } = {}): PageForm | null {
  let start = -1;
  let formId = id ?? '';
  if (id) {
    start = html.search(new RegExp(`<form\\b[^>]*\\bid="${id}"`, 'i'));
  } else {
    for (const m of html.matchAll(/<form\b[^>]*\bid="([^"]+)"/gi)) {
      if (CHROME_FORMS.test(m[1])) continue;
      start = m.index ?? -1;
      formId = m[1];
    }
  }
  if (start < 0) return null;
  const end = html.indexOf('</form>', start);
  const form = html.slice(start, end < 0 ? undefined : end);
  const action = attr(form.slice(0, form.indexOf('>') + 1), 'action');
  const vs = form.match(/<input\b[^>]*name="javax\.faces\.ViewState"[^>]*>/i);
  const viewState = vs ? attr(vs[0], 'value') : null;
  if (!action || !viewState) return null;
  return { id: formId, action: new URL(action, origin).toString(), viewState, body: form };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A <select id="…">'s options, and the selected one (the first when none is marked: `marked` says
 * which). A browser shows that first option, but the page may not have answered for it: stu-gate's
 * major page marks no term and lists no sections until one is posted.
 */
export function readSelect(html: string, id: string): { options: GuestOption[]; selected: string; marked: boolean } | null {
  const m = html.match(new RegExp(`<select\\b[^>]*\\bid="${escapeRe(id)}"[^>]*>([\\s\\S]*?)</select>`, 'i'));
  if (!m) return null;
  const options: GuestOption[] = [];
  let selected = '';
  for (const o of m[1].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
    const value = attr(o[1], 'value') ?? '';
    const label = textOf(o[2]);
    if (!value || !label) continue;
    options.push({ value, label });
    if (!selected && /\bselected\b/i.test(o[1])) selected = value;
  }
  if (options.length === 0) return null;
  return { options, selected: selected || options[0].value, marked: !!selected };
}

/** The colleges and majors the page lists for a campus and degree (in the page's order). */
export function readMajors(html: string): { colleges: GuestCollege[]; majors: GuestMajor[] } {
  const colleges: GuestCollege[] = [];
  const majors: GuestMajor[] = [];
  const src = html.indexOf('id="gmpSrc"');
  if (src < 0) return { colleges, majors };
  const block = html.slice(src, html.indexOf('</div>', src));
  for (const s of block.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)) {
    const cls = attr(s[1], 'class');
    const name = textOf(s[2]);
    if (!name) continue;
    if (cls === 'r') {
      const id = attr(s[1], 'data-id');
      if (id) colleges.push({ id, name });
    } else if (cls === 'm') {
      const collegeId = attr(s[1], 'data-p');
      const index = attr(s[1], 'data-i');
      if (collegeId && index) majors.push({ index, name, collegeId });
    }
  }
  return { colleges, majors };
}

/** A term list that shows the latest term first would still pick the right one: the highest value. */
export const latestTerm = (terms: GuestOption[]): string =>
  terms.reduce((best, t) => (Number(t.value) > Number(best.value) ? t : best), terms[0])?.value ?? '';

/**
 * A day as the portals write it: a number (1 = Sunday; Arabic-Indic digits too), on some portals a
 * letter or two («ح ثن ثل ر خ»: الأحد، الاثنين، الثلاثاء، الأربعاء، الخميس), or the day's name in
 * Arabic or English. The same words as dayOf in src/content/extractCourses.ts (the sign-in reader):
 * keep the two in step.
 */
const DAY: Record<string, string> = {
  '1': 'Sun',
  '2': 'Mon',
  '3': 'Tue',
  '4': 'Wed',
  '5': 'Thu',
  '6': 'Fri',
  '7': 'Sat',
  ح: 'Sun',
  ن: 'Mon',
  ثن: 'Mon',
  ث: 'Tue',
  ثل: 'Tue',
  ر: 'Wed',
  خ: 'Thu',
  ج: 'Fri',
  س: 'Sat',
  احد: 'Sun',
  اثنين: 'Mon',
  اثنان: 'Mon',
  ثلاثاء: 'Tue',
  ثلثاء: 'Tue',
  اربعاء: 'Wed',
  خميس: 'Thu',
  جمعه: 'Fri',
  سبت: 'Sat',
  sun: 'Sun',
  sunday: 'Sun',
  mon: 'Mon',
  monday: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  wed: 'Wed',
  wednesday: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  sat: 'Sat',
  saturday: 'Sat',
};

/** "3", "٣", "ث", "الثلاثاء", "Tue", "Tuesday" → "Tue"; undefined for anything else. */
export function dayOf(token: string): string | undefined {
  const t = token
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[.,،؛:]+$/, '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة$/, 'ه')
    .replace(/^ال(?=..)/, '');
  return DAY[t];
}

/** ص/AM before noon, م/PM after it. */
const to24 = (h: string, m: string, period: string | undefined): string => {
  let hour = parseInt(h, 10);
  const pm = period === 'م' || period?.toUpperCase() === 'PM';
  const am = period === 'ص' || period?.toUpperCase() === 'AM';
  if (pm && hour !== 12) hour += 12;
  if (am && hour === 12) hour = 0;
  return `${String(hour).padStart(2, '0')}:${m}`;
};

/** "08:00 ص - 09:40 ص" or "08:00 AM - 09:40 AM": the start and end, 24-hour. */
export function parseRange(text: string): { startTime: string; endTime: string } | null {
  const t = text.match(/(\d{1,2}):(\d{2})\s*([صم]|[AaPp][Mm])?\s*-\s*(\d{1,2}):(\d{2})\s*([صم]|[AaPp][Mm])?/);
  if (!t) return null;
  // "10:00 - 11:50 ص": the end's period applies to the start too.
  return { startTime: to24(t[1], t[2], t[3] ?? t[6]), endTime: to24(t[4], t[5], t[6] ?? t[3]) };
}

/** " 1 2 3 @t 08:00 ص - 09:40 ص @r B1-F171 @n 5 @t …": one slot per "@n" part. */
export function parseSlots(text: string): TimeSlot[] {
  const slots: TimeSlot[] = [];
  for (const part of text.split('@n')) {
    const days = [...new Set((part.match(/^\s*([^@]*)@t/)?.[1] ?? '').trim().split(/[\s,،/]+/).map(dayOf).filter((d): d is string => !!d))];
    const time = parseRange(part.match(/@t([^@]*)/)?.[1] ?? '');
    if (!days.length || !time) continue;
    const location = part.match(/@r\s+(.+?)\s*$/)?.[1]?.trim();
    slots.push({ days, ...time, location: location || undefined });
  }
  return slots;
}

/** The kind of class an activity is, in the portals' Arabic or English words. */
export const classTypeOf = (activity: string): ClassType | undefined =>
  /نظري|محاضر|lecture|theor/i.test(activity)
    ? 'theoretical'
    : /عملي|معمل|مختبر|\blab|practic/i.test(activity)
      ? 'practical'
      : /تدريب|تمرين|تمارين|tutorial|exercise|training/i.test(activity)
        ? 'exercise'
        : undefined;

/** The text inside the first element with this class (empty when there is none). */
const byClass = (row: string, cls: string): string => {
  const m = row.match(new RegExp(`<(\\w+)\\b[^>]*class="${cls}"[^>]*>([\\s\\S]*?)</\\1>`, 'i'));
  return m ? textOf(m[2]) : '';
};

/** The page writes "---" for a field it has no value for. */
export const blank = (s: string): string => (/^-+$/.test(s) ? '' : s);

/**
 * The sections on a major's page (div.ocSRow), as the app's courses. `campus` is the campus the
 * student picked (the guest page shows none per section). A lab row carries no hours: it takes its
 * course's hours from the course's other rows.
 */
export function readSections(html: string, campus?: string): Course[] {
  const rows = html.split(/<div class="ocSRow">/i).slice(1);
  const courses: Course[] = [];
  rows.forEach((raw, i) => {
    // A row holds only spans and an input: it ends at its own </div>.
    const end = raw.indexOf('</div>');
    const row = end < 0 ? raw : raw.slice(0, end);
    const code = byClass(row, 'ocCode').replace(/\s+/g, '');
    const section = byClass(row, 'ocSec');
    // A term without sections still has one template row of "---".
    if (!/\d/.test(code) || !/\d/.test(section)) return;
    const activity = blank(byClass(row, 'ocAct'));
    const st = row.match(/class="ps (open|closed)\b/i)?.[1];
    const status: ClassStatus | undefined = st === 'open' || st === 'closed' ? st : undefined;
    const timesTag = row.match(/<input\b[^>]*class="ocTimesV"[^>]*>/i);
    const slots = timesTag ? parseSlots(attr(timesTag[0], 'value') ?? '') : [];
    const first = slots[0];
    courses.push({
      id: `${code}-${section}-${i}`,
      code,
      name: byClass(row, 'ocName') || code,
      section,
      campus: campus || undefined,
      hours: byClass(row, 'ocHrs') || undefined,
      days: [...new Set(slots.flatMap((s) => s.days))],
      startTime: first?.startTime ?? '',
      endTime: first?.endTime ?? '',
      location: first?.location,
      timeSlots: slots.length > 1 ? slots : undefined,
      instructor: blank(byClass(row, 'ocIns')) || undefined,
      status,
      classType: classTypeOf(activity),
      activity: activity || undefined,
      order: i,
    });
  });
  const hours = new Map<string, string>();
  for (const c of courses) if (c.hours && !hours.has(c.code)) hours.set(c.code, c.hours);
  return courses.map((c) => (c.hours ? c : { ...c, hours: hours.get(c.code) }));
}

/* ── Talking to the page ── */

export type Fetch = typeof fetch;

/** "a=1; path=/; HttpOnly, b=2; path=/" (React Native joins Set-Cookie headers with ", ") → name=value pairs. */
export function cookiesFrom(setCookie: string | null, jar: Map<string, string>): void {
  if (!setCookie) return;
  for (const part of setCookie.split(/,\s*(?=[^;,=\s]+=)/)) {
    const pair = part.split(';')[0];
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}

/**
 * "…/page.faces?x=1" with the session in its path ("…/page.faces;jsessionid=ID?x=1"), replacing
 * one already there. The portals write their own links this way when they can't rely on a cookie.
 */
export function withSessionId(url: string, id: string | undefined): string {
  if (!id) return url;
  const q = url.indexOf('?');
  const path = (q < 0 ? url : url.slice(0, q)).replace(/;jsessionid=[^;?#]*/i, '');
  return `${path};jsessionid=${id}${q < 0 ? '' : url.slice(q)}`;
}

/**
 * One guest visit: its cookies, and where the page said to post next (also used by ./plans.ts and
 * ./edugate.ts). `formId`: the form to post to (null: the page's own form, whatever its id);
 * `origin`: the portal's address, for the form's relative action; `sessionInPath`: every request
 * also names the session in its address (the other universities' load balancers route by it: on
 * Tabuk's, a request that names its session only in the cookie can reach a server without it).
 */
export class Visit {
  private jar = new Map<string, string>();
  private page: PageForm | null = null;
  private readonly fetchImpl: Fetch;
  private readonly formId: string | null;
  private readonly origin: string;
  private readonly sessionInPath: boolean;

  constructor(
    fetchImpl: Fetch,
    { formId = 'main', origin = ORIGIN, sessionInPath = false }: { formId?: string | null; origin?: string; sessionInPath?: boolean } = {},
  ) {
    this.fetchImpl = fetchImpl;
    this.formId = formId;
    this.origin = origin;
    this.sessionInPath = sessionInPath;
  }

  /** The cookies to send, as a Cookie header (empty before the first answer). */
  get cookie(): string {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  /** The form the last page gave (its fields and links), or null before the first page. */
  get form(): PageForm | null {
    return this.page;
  }

  /** A request in this visit (its cookies), keeping the cookies it sets; throws GuestError. */
  async request(url: string, init: { method?: 'GET' | 'POST'; body?: string; contentType?: string; accept?: string } = {}): Promise<Response> {
    const headers: Record<string, string> = { Accept: init.accept ?? 'text/html', 'Accept-Language': 'ar' };
    if (this.jar.size) headers.Cookie = this.cookie;
    if (init.contentType) headers['Content-Type'] = init.contentType;
    let res: Response;
    try {
      res = await this.fetchImpl(this.sessionInPath ? withSessionId(url, this.jar.get('JSESSIONID')) : url, {
        method: init.method ?? 'GET',
        headers,
        body: init.body,
        credentials: 'omit',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new GuestError('network');
    }
    cookiesFrom(res.headers.get('set-cookie'), this.jar);
    return res;
  }

  private async load(url: string, body?: URLSearchParams): Promise<string> {
    const res = await this.request(url, body ? { method: 'POST', body: body.toString(), contentType: 'application/x-www-form-urlencoded' } : {});
    if (!res.ok) throw new GuestError('portal');
    const html = await res.text();
    // A page the portal keeps from guests sends them on to its "access denied" page.
    if (/\/accessDenied\.faces/i.test(res.url)) throw new GuestError('closed');
    this.page = readForm(html, { id: this.formId, origin: this.origin });
    if (!this.page) throw new GuestError('portal');
    return html;
  }

  open(url: string = GUEST_URL): Promise<string> {
    return this.load(url);
  }

  post(fields: Record<string, string>): Promise<string> {
    if (!this.page) throw new GuestError('portal');
    const body = new URLSearchParams({ [this.page.id]: this.page.id, ...fields, 'javax.faces.ViewState': this.page.viewState });
    return this.load(this.page.action, body);
  }
}

export interface GuestLists {
  campuses: GuestOption[];
  degrees: GuestOption[];
}

/** Step 1: the campuses and degrees. */
export async function loadGuestLists(fetchImpl: Fetch = fetch): Promise<GuestLists> {
  const html = await new Visit(fetchImpl).open();
  const campuses = readSelect(html, 'select2');
  const degrees = readSelect(html, 'select1');
  if (!campuses || !degrees) throw new GuestError('portal');
  return { campuses: campuses.options, degrees: degrees.options };
}

export const showMajors = (visit: Visit, campus: string, degree: string) =>
  visit.post({ select2: campus, select1: degree, index: '', showLink: 'showLink' });

/** Step 2: the colleges and majors of a campus and degree. */
export async function loadGuestMajors(campus: string, degree: string, fetchImpl: Fetch = fetch) {
  const visit = new Visit(fetchImpl);
  await visit.open();
  return readMajors(await showMajors(visit, campus, degree));
}

export interface GuestCourses {
  terms: GuestOption[];
  /** The term these sections are for */
  term: string;
  courses: Course[];
}

/** How far a read has come: the page opened, the major found, the term's sections being read. */
export type GuestStep = 1 | 2 | 3;

/**
 * Steps 1–4: a major's sections for a term (the latest term when `pick.term` is empty or no longer
 * listed). `campusLabel` goes on each section as its campus.
 */
export async function loadGuestCourses(
  pick: GuestPick,
  { campusLabel, onStep, fetchImpl = fetch }: { campusLabel?: string; onStep?: (step: GuestStep) => void; fetchImpl?: Fetch } = {},
): Promise<GuestCourses> {
  const visit = new Visit(fetchImpl);
  onStep?.(1);
  await visit.open();
  const { majors } = readMajors(await showMajors(visit, pick.campus, pick.degree));
  const major = majors.find((m) => m.collegeId === pick.collegeId && m.name === pick.major);
  if (!major) throw new GuestError('noMajor');
  onStep?.(2);
  let html = await visit.post({ select2: pick.campus, select1: pick.degree, index: major.index, commandLink: 'commandLink' });
  const list = readSelect(html, 'semesterSelect');
  if (!list) throw new GuestError('portal');
  const term = list.options.some((t) => t.value === pick.term) ? pick.term : latestTerm(list.options);
  onStep?.(3);
  // The page opens with no term marked and no sections: the first term too must be posted (481 came
  // back empty otherwise, 13 December 2026).
  if (term !== list.selected || !list.marked) {
    html = await visit.post({ semesterSelect: term });
    if (readSelect(html, 'semesterSelect')?.selected !== term) throw new GuestError('portal');
  }
  return { terms: list.options, term, courses: readSections(html, campusLabel) };
}
