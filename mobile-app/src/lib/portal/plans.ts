/**
 * A major's study plan: its courses by level («المستوى الأول» …), for the no-sign-in import's
 * «اختر المقررات» step (components/PlanPicker.tsx).
 *
 * Two public sources, in this order:
 * 1. The college website (qu.edu.sa). Its program list is an open WordPress API
 *    (/wp-json/wp/v2/programs); each program's page carries the plan as HTML: for each track
 *    (a div.track-info with «اسم المسار»), one <details class="accordion"> per level, each with a
 *    table.course-table (code, name, hours, theory, lab, prerequisite, category), then the electives
 *    («المقررات الاختيارية») as one table. Codes there have spaces («CS  211»).
 * 2. stu-gate's guest «الخطط الدراسية» page (same JSF steps as ./guest.ts): the major's plans, then
 *    the newest plan's details, one div.gpR per course and activity
 *    (<span class="c">code</span><span class="n">name(نظري)</span><span class="h">3</span><span class="l">level</span>).
 * A major found in neither has no plan: the picker shows its offered courses without levels.
 *
 * A stu-gate major is matched to a website program by name (spelling normalized), or through
 * ALIASES for the names that differ. Only public pages are read; no sign-in.
 */
import { decodeHtml, readMajors, showMajors, textOf, Visit, type Fetch } from './guest.ts';

const SITE = 'https://www.qu.edu.sa';
const PLANS_URL = 'https://stu-gate.qu.edu.sa/qu/ui/guest/major_plans/index/facultiesMajorsIndex.faces';
const TIMEOUT_MS = 25_000;

export interface PlanCourse {
  /** Without spaces, as the offered courses write it: "CS211" */
  code: string;
  name: string;
  hours?: string;
  /** "المستوى السادس", or ELECTIVES */
  level: string;
}

/** A plan course with everything the college website says about it (the study plan page shows it). */
export interface PlanDetail extends PlanCourse {
  /** Weekly theory and lab hours */
  theory?: string;
  lab?: string;
  /** The codes to pass first, without spaces */
  requires?: string[];
}

export interface Plan {
  /** QU's college website, QU's stu-gate, or another university's portal (./edugate.ts) */
  source: 'website' | 'stu-gate' | 'portal';
  /** Each course once, in the plan's order */
  courses: PlanCourse[];
}

export const ELECTIVES = 'المقررات الاختيارية';

/** A course code as the offered courses write it. */
export const planCode = (code: string): string => code.replace(/\s+/g, '').toUpperCase();

const ORDINALS: [string, number][] = [
  ['الحادي عشر', 11],
  ['الثاني عشر', 12],
  ['الثالث عشر', 13],
  ['الرابع عشر', 14],
  ['الأول', 1],
  ['الاول', 1],
  ['الثاني', 2],
  ['الثالث', 3],
  ['الرابع', 4],
  ['الخامس', 5],
  ['السادس', 6],
  ['السابع', 7],
  ['الثامن', 8],
  ['التاسع', 9],
  ['العاشر', 10],
];

/**
 * "المستوى السادس" → 6 ("ثاني" without its ال too); a preparatory level («تحضيري ثاني») before the
 * first; electives and anything unknown sort last.
 */
export function levelOrder(level: string): number {
  const text = level.replace(/\s+/g, ' ');
  const prep = /تحضير/.test(text) ? -20 : 0;
  const digits = text.match(/\d+/);
  if (digits) return prep + Number(digits[0]);
  for (const [word, n] of ORDINALS) if (text.includes(word) || text.includes(word.replace(/^ال/, ''))) return prep + n;
  return prep || 99;
}

/** Arabic spelled the same way: no diacritics or tatweel, one alef, ة→ه, ى→ي, - and – alike. */
export function normalizeName(s: string): string {
  return decodeHtml(s)
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[–—]/g, '-')
    .replace(/\s*-\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A program's title without "بكالوريوس", "البكالوريوس في", "برنامج", "العلوم في". */
const bareTitle = (title: string): string =>
  normalizeName(title)
    .replace(/^(برنامج\s+)?(ال)?بكالوريس?و?س?\s+/, '')
    .replace(/^(برنامج|في)\s+/, '')
    .replace(/^العلوم في\s+/, '')
    .trim();

/** stu-gate majors whose website program has another name (normalized stu-gate name → page path). */
const ALIASES: [RegExp, string][] = [
  [/^دراسات اسلاميه$/, '/csi/programs/bachelor-of-islamic-studies/'],
  [/^لغه انجليزيه$|^اللغه الانجليزيه والترجمه$/, '/asc/programs/bachelor-in-english-language-and-literature/'],
  [/^علم اجتماع$/, '/asc/programs/bachelor-of-sociology-and-social-work/'],
  [/^دكتور صيدلي$/, '/pharmacy/programs/bachelor-of-doctor-of-pharmacy/'],
  [/^رياضيات$/, '/cos/programs/bachelor-of-science-in-mathematics/'],
  [/^هندسه مدنيه$/, '/qec/programs/bachelor-of-science-in-civil-engineering/'],
  [/^هندسه ميكانيكيه$/, '/qec/programs/bachelor-of-science-in-mechanical-engineering/'],
  [/^هندسه كهربائيه/, '/qec/programs/bachelor-of-electrical-engineering/'],
];

export interface Program {
  title: string;
  link: string;
  degree: string;
}

/** The website's programs (two pages of 100), kept for the app's session. */
let programsCache: Promise<Program[]> | null = null;

async function getJson(url: string, fetchImpl: Fetch): Promise<unknown> {
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`http-${res.status}`);
  return res.json();
}

export function loadPrograms(fetchImpl: Fetch = fetch): Promise<Program[]> {
  if (programsCache) return programsCache;
  const read = async () => {
    const all: Program[] = [];
    for (let page = 1; page <= 5; page++) {
      const url = `${SITE}/wp-json/wp/v2/programs?per_page=100&page=${page}&_fields=link,title,meta.program_degree`;
      const list = (await getJson(url, fetchImpl)) as { link?: string; title?: { rendered?: string }; meta?: { program_degree?: string } }[];
      if (!Array.isArray(list)) break;
      for (const p of list) {
        if (p.link && p.title?.rendered) all.push({ title: decodeHtml(p.title.rendered), link: p.link, degree: p.meta?.program_degree ?? '' });
      }
      if (list.length < 100) break;
    }
    return all;
  };
  programsCache = read();
  programsCache.catch(() => {
    programsCache = null;
  });
  return programsCache;
}

/** The website program of a stu-gate major, or null. */
export function findProgram(programs: Program[], major: string, degree: string): Program | null {
  const name = normalizeName(major);
  // "حاسب - غير محدد", "البرنامج التحضيري-…": students not yet in a program have no plan.
  if (/غير محدد|تحضيري/.test(name)) return null;
  const sameDegree = programs.filter((p) => normalizeName(p.degree) === normalizeName(degree));
  for (const [re, path] of ALIASES) {
    if (re.test(name)) return sameDegree.find((p) => p.link.includes(path)) ?? null;
  }
  // A track ("علوم الرياضة والنشاط البدني - مسار …") belongs to its program.
  const base = name.split(' - ')[0];
  const exact = sameDegree.filter((p) => bareTitle(p.title) === name || bareTitle(p.title) === base);
  if (exact.length === 1) return exact[0];
  const near = sameDegree.filter((p) => {
    const t = bareTitle(p.title);
    return t.length > 2 && base.length > 2 && (t.includes(base) || base.includes(t));
  });
  return near.length === 1 ? near[0] : null;
}

/* ── The website's plan ── */

interface Track {
  name: string;
  courses: PlanCourse[];
}

/** A track as the program page gives it, with the plan's version and hours. */
export interface WebsiteTrack {
  name: string;
  /** «رقم الإصدار»: "371" */
  version?: string;
  /** «إجمالي الساعات», «إجباري», «اختياري» */
  total?: number;
  required?: number;
  elective?: number;
  courses: PlanDetail[];
}

/** "COE 122، CSC111" → ["COE122", "CSC111"] */
const requiredCodes = (text: string): string[] => [
  ...new Set(
    text
      .split(/[,،;؛+/]|\sو\s/)
      .map(planCode)
      .filter((c) => /\d/.test(c)),
  ),
];

/** The plan on a program page, by track (one unnamed track when the page has none): code, name, hours and level. */
export function readWebsitePlan(html: string): Track[] {
  return readWebsiteTracks(html).map((t) => ({
    name: t.name,
    courses: t.courses.map(({ code, name, hours, level }) => ({ code, name, hours, level })),
  }));
}

/** The same with all the page says: versions, total hours, theory and lab hours, prerequisites. */
export function readWebsiteTracks(html: string): WebsiteTrack[] {
  const tracks: WebsiteTrack[] = [];
  let track: WebsiteTrack | null = null;
  let level = '';
  const token =
    /<div class="track-info">([\s\S]*?)<\/div>|<summary>\s*<span class="accordion-title-text">([\s\S]*?)<\/span>|<h4[^>]*>([\s\S]*?)<\/h4>|<table class="course-table">([\s\S]*?)<\/table>/g;
  for (const m of html.matchAll(token)) {
    if (m[1] !== undefined) {
      const name = textOf(m[1].match(/اسم المسار:\s*<\/strong>([\s\S]*?)<br/)?.[1] ?? '') || textOf(m[1].match(/اسم البرنامج:\s*<\/strong>([\s\S]*?)<br/)?.[1] ?? '');
      const info = textOf(m[1]);
      const number = (label: string): number | undefined => {
        const n = info.match(new RegExp(`${label}\\s*:\\s*(\\d+)`))?.[1];
        return n === undefined ? undefined : Number(n);
      };
      track = {
        name,
        version: info.match(/رقم الإصدار\s*:\s*(\d+)/)?.[1],
        total: number('إجمالي الساعات'),
        required: number('إجباري'),
        elective: number('اختياري'),
        courses: [],
      };
      tracks.push(track);
      level = '';
    } else if (m[2] !== undefined) {
      const title = textOf(m[2]);
      if (/المستوى/.test(title)) level = title.replace(/\s+/g, ' ');
    } else if (m[3] !== undefined) {
      if (textOf(m[3]).includes('الاختيارية')) level = ELECTIVES;
    } else if (m[4] !== undefined) {
      if (!level) continue;
      if (!track) {
        track = { name: '', courses: [] };
        tracks.push(track);
      }
      for (const row of m[4].matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
        const cell = (label: string) => textOf(row[1].match(new RegExp(`<td data-label="${label}">([\\s\\S]*?)</td>`))?.[1] ?? '');
        const code = planCode(cell('الرمز'));
        if (!code || !/\d/.test(code)) continue;
        const requires = requiredCodes(cell('المتطلب')).filter((c) => c !== code);
        track.courses.push({
          code,
          name: cell('الاسم') || code,
          hours: cell('الساعات') || undefined,
          level,
          theory: cell('نظري') || undefined,
          lab: cell('عملي') || undefined,
          requires: requires.length ? requires : undefined,
        });
      }
    }
  }
  return tracks.filter((t) => t.courses.length > 0);
}

/** One course once: the first place the plan lists it. */
export const unique = <T extends PlanCourse>(courses: T[]): T[] => {
  const seen = new Set<string>();
  return courses.filter((c) => (seen.has(c.code) ? false : (seen.add(c.code), true)));
};

/** The track a stu-gate major names ("… - مسار هندسة القوى الكهربائية"), if it names one. */
export function namedTrack<T extends Track>(tracks: T[], major: string): T | undefined {
  const name = normalizeName(major);
  return (
    tracks.find((t) => t.name && normalizeName(t.name) === name) ??
    tracks.find((t) => {
      const path = normalizeName(t.name).split(' - ').pop() ?? '';
      return path.length > 3 && name.includes(path);
    })
  );
}

/** The courses of the track a major names; all tracks together when it names none. */
export function pickTrack(tracks: Track[], major: string): PlanCourse[] {
  if (tracks.length <= 1) return unique(tracks[0]?.courses ?? []);
  const named = namedTrack(tracks, major);
  return unique(named ? named.courses : tracks.flatMap((t) => t.courses));
}

/** The page of a stu-gate major's program; null when the website has none for it. */
export async function programPage(major: string, degree: string, fetchImpl: Fetch): Promise<string | null> {
  const program = findProgram(await loadPrograms(fetchImpl), major, degree);
  if (!program) return null;
  const res = await fetchImpl(program.link, { headers: { Accept: 'text/html' }, credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`http-${res.status}`);
  return res.text();
}

async function websitePlan(major: string, degree: string, fetchImpl: Fetch): Promise<PlanCourse[] | null> {
  const page = await programPage(major, degree, fetchImpl);
  if (page === null) return null;
  const courses = pickTrack(readWebsitePlan(page), major);
  return courses.length ? courses : null;
}

/* ── stu-gate's plan ── */

/** A plan list row: what to post to open it, its edition (the newest is the highest), first term and hours. */
export interface PlanRow {
  fields: Record<string, string>;
  link: string;
  edition: number;
  /** «الفصل الأول 1441» */
  from?: string;
  /** The whole plan's hours */
  hours?: number;
}

/** The rows of a major’s plans list. */
export function readPlanRows(html: string): PlanRow[] {
  const src = html.indexOf('id="gpSrc"');
  if (src < 0) return [];
  const table = html.slice(src, html.indexOf('</table>', src));
  const inputs: Record<string, string> = {};
  for (const i of table.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) inputs[decodeHtml(i[1])] = decodeHtml(i[2]);
  const rows: PlanRow[] = [];
  for (const tr of table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    if (textOf(tr[1].match(/<span class="d">([\s\S]*?)<\/span>/)?.[1] ?? '---') === '---') continue;
    const link = tr[1].match(/\{'([^']+)':'\1'\}/)?.[1];
    const own = [...tr[1].matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((i) => Number(i[2]));
    if (!link) continue;
    const span = (cls: string) => textOf(tr[1].match(new RegExp(`<span class="${cls}">([\\s\\S]*?)</span>`))?.[1] ?? '');
    rows.push({ fields: inputs, link, edition: Math.max(0, ...own.filter(Number.isFinite)), from: span('s') || undefined, hours: Number(span('h')) || undefined });
  }
  return rows;
}

/** The courses of a stu-gate plan's details page, each once, without the activity in the name. */
export function readStuGatePlan(html: string): PlanCourse[] {
  const courses: PlanCourse[] = [];
  for (const r of html.matchAll(/<div class="gpR">([\s\S]*?)<\/div>/g)) {
    const span = (cls: string) => textOf(r[1].match(new RegExp(`<span class="${cls}">([\\s\\S]*?)</span>`))?.[1] ?? '');
    const code = planCode(span('c'));
    if (!code || !/\d/.test(code)) continue;
    const hours = span('h');
    const prev = courses.find((c) => c.code === code);
    if (prev) {
      if (!prev.hours && /\d/.test(hours)) prev.hours = hours;
      continue;
    }
    courses.push({
      code,
      name: span('n').replace(/\s*\((نظري|عملي|تمارين|تدريب|تمرين)\)\s*$/, '') || code,
      hours: /\d/.test(hours) ? hours : undefined,
      level: span('l').replace(/\s+/g, ' ') || ELECTIVES,
    });
  }
  return courses;
}

async function stuGatePlan(pick: { campus: string; degree: string; collegeId: string; major: string }, fetchImpl: Fetch): Promise<PlanCourse[] | null> {
  const visit = new Visit(fetchImpl);
  await visit.open(PLANS_URL);
  const { majors } = readMajors(await showMajors(visit, pick.campus, pick.degree));
  const major = majors.find((m) => m.collegeId === pick.collegeId && m.name === pick.major) ?? majors.find((m) => m.name === pick.major);
  if (!major) return null;
  const list = await visit.post({ select2: pick.campus, select1: pick.degree, index: major.index, commandLink: 'commandLink' });
  const rows = readPlanRows(list);
  if (!rows.length) return null;
  const newest = rows.reduce((a, b) => (b.edition > a.edition ? b : a));
  const details = await visit.post({ ...newest.fields, [newest.link]: newest.link });
  const courses = readStuGatePlan(details);
  return courses.length ? courses : null;
}

/** One edition of a major's plan on stu-gate. */
export interface StuGateEdition {
  edition: number;
  /** The college the major is listed under */
  collegeId: string;
  college: string;
  from?: string;
  hours?: number;
  courses: PlanCourse[];
}

/**
 * Every edition stu-gate lists for a major on its campus. The same major can be listed under two
 * colleges (before and after a merge), each with its own edition: the picked college's come first.
 * A list has several rows for one edition, and each opens the whole plan, so one row is read.
 */
export async function stuGateEditions(
  pick: { campus: string; degree: string; collegeId: string; major: string },
  fetchImpl: Fetch,
): Promise<StuGateEdition[]> {
  const visit = new Visit(fetchImpl);
  const openMajors = async () => {
    await visit.open(PLANS_URL);
    return readMajors(await showMajors(visit, pick.campus, pick.degree));
  };
  const first = await openMajors();
  const same = first.majors.filter((m) => m.name === pick.major).sort((a, b) => Number(b.collegeId === pick.collegeId) - Number(a.collegeId === pick.collegeId));
  const out: StuGateEdition[] = [];
  let fresh = true;
  for (const major of same) {
    const seen = new Set<number>();
    for (;;) {
      // Each list is reached from the majors page: going back in the same visit isn't possible.
      if (!fresh) await openMajors();
      fresh = false;
      const list = await visit.post({ select2: pick.campus, select1: pick.degree, index: major.index, commandLink: 'commandLink' });
      const row = readPlanRows(list)
        .sort((a, b) => b.edition - a.edition)
        .find((r) => !seen.has(r.edition));
      if (!row) break;
      seen.add(row.edition);
      const courses = readStuGatePlan(await visit.post({ ...row.fields, [row.link]: row.link }));
      if (courses.length) {
        const college = first.colleges.find((c) => c.id === major.collegeId)?.name ?? '';
        out.push({ edition: row.edition, collegeId: major.collegeId, college, from: row.from, hours: row.hours, courses });
      }
      if (new Set(readPlanRows(list).map((r) => r.edition)).size <= seen.size) break;
    }
  }
  return out;
}

/**
 * The plan of a stu-gate major: the website's, else stu-gate's, else null. `degreeLabel` is the
 * degree's name («بكالوريوس»), matched to the website's program degrees. Never throws: a page that
 * can't be read counts as no plan from that source.
 */
export async function loadPlan(
  pick: { campus: string; degree: string; collegeId: string; major: string },
  degreeLabel: string,
  fetchImpl: Fetch = fetch,
): Promise<Plan | null> {
  try {
    const courses = await websitePlan(pick.major, degreeLabel, fetchImpl);
    if (courses) return { source: 'website', courses };
  } catch {
    // The website is down or changed: try stu-gate.
  }
  try {
    const courses = await stuGatePlan(pick, fetchImpl);
    if (courses) return { source: 'stu-gate', courses };
  } catch {
    // No plan to show; the picker lists the offered courses without levels.
  }
  return null;
}

