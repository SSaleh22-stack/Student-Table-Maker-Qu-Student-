/**
 * «تبديل الشعب»: students of one campus post section swaps ("I want section 5989 of CS 222, and
 * offer 5990") and reach each other on WhatsApp. The rules shared by the app (app/swap*.tsx,
 * lib/swapApi.ts) and the server (section-watch-worker/src/swaps.js): what a request may hold, how
 * it is cleaned, and which requests match.
 *
 * Decided with the user (13 Dec 2026): Qassim University only for now; one wanted section per
 * request, the student's own section optional; a WhatsApp number to be reached on; a request is gone
 * after 45 days; three reports from different phones hide it.
 *
 * No imports but courseCode, so the server and the tests can run it in Node.
 */
import { displayCode } from './courseCode.ts';

/** The universities whose students can post swaps (QU_ID in lib/portal/universities.ts). */
export const SWAP_UNIVERSITIES = ['qu'];

/** A request disappears this long after it is posted (marked done or not). */
export const SWAP_DAYS = 45;
export const SWAP_TTL_MS = SWAP_DAYS * 24 * 3600_000;
/** Reports from this many different phones hide a request. */
export const REPORTS_TO_HIDE = 3;
/** Open requests one phone may have on one campus. */
export const MAX_OPEN = 10;

export interface SwapSlot {
  days: string[];
  startTime: string;
  endTime: string;
}

/** One section of a swap: the number, and what the offered courses list told about it (if picked there). */
export interface SwapSection {
  num: string;
  activity?: string;
  instructor?: string;
  slots?: SwapSlot[];
}

/** Where the requests live: a university's campus (the offered courses page's campus value). */
export interface SwapPlace {
  university: string;
  campus: string;
  campusLabel?: string;
}

/** What the app sends to post a request. */
export interface SwapPost {
  code: string;
  name?: string;
  /** The poster's college (الكلية), as the offered courses page names it: the list's filter uses it */
  college?: string;
  want: SwapSection;
  has?: SwapSection | null;
  whatsapp: string;
}

/** A request as the list shows it (never the WhatsApp number: that comes only with «واتساب»). */
export interface SwapItem {
  id: string;
  code: string;
  name?: string;
  college?: string;
  want: SwapSection;
  has: SwapSection | null;
  createdAt: number;
  status: 'open' | 'done';
  doneAt?: number;
  /** Posted from this phone */
  mine?: boolean;
  /** Hidden from the list after reports (only its owner still sees it) */
  hidden?: boolean;
}

export type SwapMatch = 'direct' | 'has';

const DAY = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/;
const TIME = /^\d{1,2}:\d{2}$/;
const toLatinDigits = (s: string): string =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
const text = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/\s+/g, ' ').trim().slice(0, max);
  return t || undefined;
};

/** "cs222", "CS 222", "CS-222" → "CS 222"; null when it isn't a course code. */
export function cleanCode(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const raw = toLatinDigits(v).toUpperCase().replace(/[\s\-_.]+/g, ' ').trim();
  const m = /^([A-Zء-ي]{1,8}) ?(\d{2,4}[A-Z]?)$/.exec(raw);
  if (!m) return null;
  return displayCode(`${m[1]}${m[2]}`);
}

/** A section number: digits only, up to 6 ("٥٩٨٩" → "5989"). */
export function cleanNum(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const n = toLatinDigits(String(v)).trim();
  return /^\d{1,6}$/.test(n) ? n : null;
}

export function cleanSection(v: unknown): SwapSection | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const num = cleanNum(o.num);
  if (!num) return null;
  const out: SwapSection = { num };
  const activity = text(o.activity, 20);
  const instructor = text(o.instructor, 80);
  if (activity) out.activity = activity;
  if (instructor) out.instructor = instructor;
  if (Array.isArray(o.slots)) {
    const slots = o.slots
      .slice(0, 6)
      .map((s): SwapSlot | null => {
        if (!s || typeof s !== 'object') return null;
        const x = s as Record<string, unknown>;
        const days = Array.isArray(x.days) ? x.days.filter((d): d is string => typeof d === 'string' && DAY.test(d)).slice(0, 7) : [];
        if (!days.length || typeof x.startTime !== 'string' || typeof x.endTime !== 'string' || !TIME.test(x.startTime) || !TIME.test(x.endTime)) return null;
        return { days, startTime: x.startTime, endTime: x.endTime };
      })
      .filter((s): s is SwapSlot => !!s);
    if (slots.length) out.slots = slots;
  }
  return out;
}

/**
 * A Saudi mobile number in WhatsApp's form ("0551234567", "+966 55 123 4567", "٠٥٥…" → "966551234567"),
 * or null.
 */
export function cleanWhatsApp(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let d = toLatinDigits(v).replace(/[\s\-()+]/g, '');
  if (!/^\d+$/.test(d)) return null;
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('966')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  return /^5\d{8}$/.test(d) ? `966${d}` : null;
}

export function cleanPlace(v: unknown): SwapPlace | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.university !== 'string' || !SWAP_UNIVERSITIES.includes(o.university)) return null;
  if (typeof o.campus !== 'string' || !/^\d{1,4}$/.test(o.campus)) return null;
  const place: SwapPlace = { university: o.university, campus: o.campus };
  const label = text(o.campusLabel, 80);
  if (label) place.campusLabel = label;
  return place;
}

/** The request the app sent, cleaned; null when something needed is missing or wrong. */
export function cleanPost(v: unknown): SwapPost | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const code = cleanCode(o.code);
  const want = cleanSection(o.want);
  const whatsapp = cleanWhatsApp(o.whatsapp);
  if (!code || !want || !whatsapp) return null;
  const has = o.has == null ? null : cleanSection(o.has);
  if (o.has != null && !has) return null;
  // Asking for the section you already have is no swap.
  if (has && has.num === want.num) return null;
  const post: SwapPost = { code, want, has, whatsapp };
  const name = text(o.name, 80);
  if (name) post.name = name;
  const college = text(o.college, 80);
  if (college) post.college = college;
  return post;
}

/** The key the server keeps a campus's requests under. */
export const placeKey = (p: SwapPlace): string => `${p.university}|${p.campus}`;

/**
 * How another student's request suits mine (same course):
 * - 'direct': they offer the section I want and want the one I offer;
 * - 'has': they offer the section I want (and want another one, or I offer nothing).
 */
export function matchOf(
  mine: { code: string; want: SwapSection; has?: SwapSection | null },
  other: { code: string; want: SwapSection; has?: SwapSection | null },
): SwapMatch | null {
  if (displayCode(mine.code) !== displayCode(other.code)) return null;
  if (!other.has || other.has.num !== mine.want.num) return null;
  return mine.has && other.want.num === mine.has.num ? 'direct' : 'has';
}

/**
 * Whether a new request is worth a notification to the owner of an older one: a direct swap, or
 * (when the older one offers nothing) any request offering the section it wants.
 */
export function notifies(older: { code: string; want: SwapSection; has?: SwapSection | null }, posted: { code: string; want: SwapSection; has?: SwapSection | null }): boolean {
  const m = matchOf(older, posted);
  return m === 'direct' || (m === 'has' && !older.has);
}

/** Days left before a request disappears (at least 0). */
export const daysLeft = (createdAt: number, now: number): number => Math.max(0, Math.ceil((createdAt + SWAP_TTL_MS - now) / (24 * 3600_000)));

/** The ready WhatsApp message to a request's owner. */
export function whatsAppText(other: SwapItem, mine: { has?: SwapSection | null } | null, tt: (ar: string, en: string) => string): string {
  const code = displayCode(other.code);
  const offer = mine?.has?.num ?? null;
  return other.has
    ? offer
      ? tt(
          `السلام عليكم، شفت طلبك في QU Student لتبديل شعبة ${code}: أنت تعرض ${other.has.num} وأنا أعرض ${offer}. نبدّل؟`,
          `Hi, I saw your QU Student request to swap ${code}: you offer section ${other.has.num} and I offer ${offer}. Shall we swap?`,
        )
      : tt(
          `السلام عليكم، شفت طلبك في QU Student: تعرض الشعبة ${other.has.num} في ${code}. هل ما زالت متاحة؟`,
          `Hi, I saw your QU Student request: you offer section ${other.has.num} of ${code}. Is it still available?`,
        )
    : tt(
        `السلام عليكم، شفت طلبك في QU Student: تريد الشعبة ${other.want.num} في ${code}.`,
        `Hi, I saw your QU Student request: you want section ${other.want.num} of ${code}.`,
      );
}
