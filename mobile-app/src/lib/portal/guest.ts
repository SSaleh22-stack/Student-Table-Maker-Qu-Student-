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

export type GuestFailure = 'network' | 'portal' | 'noMajor';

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

/** The <form id="main"> of a page: where to post next, and its view state. */
export function readForm(html: string): { action: string; viewState: string } | null {
  const start = html.search(/<form\b[^>]*\bid="main"/i);
  if (start < 0) return null;
  const end = html.indexOf('</form>', start);
  const form = html.slice(start, end < 0 ? undefined : end);
  const action = attr(form.slice(0, form.indexOf('>') + 1), 'action');
  const vs = form.match(/<input\b[^>]*name="javax\.faces\.ViewState"[^>]*>/i);
  const viewState = vs ? attr(vs[0], 'value') : null;
  if (!action || !viewState) return null;
  return { action: new URL(action, ORIGIN).toString(), viewState };
}

/** A <select id="…">'s options, and the selected one (the first when none is marked). */
export function readSelect(html: string, id: string): { options: GuestOption[]; selected: string } | null {
  const m = html.match(new RegExp(`<select\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</select>`, 'i'));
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
  return { options, selected: selected || options[0].value };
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

const DAY: Record<string, string> = { '1': 'Sun', '2': 'Mon', '3': 'Tue', '4': 'Wed', '5': 'Thu' };

const to24 = (h: string, m: string, period: string | undefined): string => {
  let hour = parseInt(h, 10);
  if (period === 'م' && hour !== 12) hour += 12;
  if (period === 'ص' && hour === 12) hour = 0;
  return `${String(hour).padStart(2, '0')}:${m}`;
};

/** " 1 2 3 @t 08:00 ص - 09:40 ص @r B1-F171 @n 5 @t …": one slot per "@n" part. */
export function parseSlots(text: string): TimeSlot[] {
  const slots: TimeSlot[] = [];
  for (const part of text.split('@n')) {
    const days = [...new Set((part.match(/^\s*((?:\d+\s*)+)@t/)?.[1] ?? '').trim().split(/\s+/).map((d) => DAY[d]).filter(Boolean))];
    const t = part.match(/@t\s+(\d{1,2}):(\d{2})\s*([صم])?\s*-\s*(\d{1,2}):(\d{2})\s*([صم])?/);
    if (!days.length || !t) continue;
    const location = part.match(/@r\s+(.+?)\s*$/)?.[1]?.trim();
    slots.push({ days, startTime: to24(t[1], t[2], t[3]), endTime: to24(t[4], t[5], t[6]), location: location || undefined });
  }
  return slots;
}

const classTypeOf = (activity: string): ClassType | undefined =>
  activity.includes('نظري') ? 'theoretical' : activity.includes('عملي') ? 'practical' : /تدريب|تمرين/.test(activity) ? 'exercise' : undefined;

/** The text inside the first element with this class (empty when there is none). */
const byClass = (row: string, cls: string): string => {
  const m = row.match(new RegExp(`<(\\w+)\\b[^>]*class="${cls}"[^>]*>([\\s\\S]*?)</\\1>`, 'i'));
  return m ? textOf(m[2]) : '';
};

/** The page writes "---" for a field it has no value for. */
const blank = (s: string): string => (/^-+$/.test(s) ? '' : s);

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

/** One guest visit: its cookies, and where the page said to post next (also used by ./plans.ts). */
export class Visit {
  private jar = new Map<string, string>();
  private form: { action: string; viewState: string } | null = null;
  private readonly fetchImpl: Fetch;

  constructor(fetchImpl: Fetch) {
    this.fetchImpl = fetchImpl;
  }

  private async load(url: string, body?: URLSearchParams): Promise<string> {
    const headers: Record<string, string> = { Accept: 'text/html', 'Accept-Language': 'ar' };
    if (this.jar.size) headers.Cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body?.toString(),
        credentials: 'omit',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new GuestError('network');
    }
    cookiesFrom(res.headers.get('set-cookie'), this.jar);
    if (!res.ok) throw new GuestError('portal');
    const html = await res.text();
    this.form = readForm(html);
    if (!this.form) throw new GuestError('portal');
    return html;
  }

  open(url: string = GUEST_URL): Promise<string> {
    return this.load(url);
  }

  post(fields: Record<string, string>): Promise<string> {
    if (!this.form) throw new GuestError('portal');
    const body = new URLSearchParams({ main: 'main', ...fields, 'javax.faces.ViewState': this.form.viewState });
    return this.load(this.form.action, body);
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
  if (term !== list.selected) {
    html = await visit.post({ semesterSelect: term });
    if (readSelect(html, 'semesterSelect')?.selected !== term) throw new GuestError('portal');
  }
  return { terms: list.options, term, courses: readSections(html, campusLabel) };
}
