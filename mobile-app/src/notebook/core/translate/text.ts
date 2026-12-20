/**
 * Translation text helpers (pure): which way to translate, PDF text cleanup, splitting long text,
 * the text of selected text boxes, and where a translation goes on the page.
 *
 * Only Arabic and English are offered (the notebook's two languages).
 */
import type { PageItem, Size, TextItem } from '../model/index.ts';

export type TranslateLang = 'ar' | 'en';

export interface TranslateDirection {
  source: TranslateLang;
  target: TranslateLang;
}

export const EN_TO_AR: TranslateDirection = { source: 'en', target: 'ar' };
export const AR_TO_EN: TranslateDirection = { source: 'ar', target: 'en' };

/** The other way round. */
export function flipDirection(d: TranslateDirection): TranslateDirection {
  return d.source === 'en' ? AR_TO_EN : EN_TO_AR;
}

// Arabic letters (the Arabic blocks and presentation forms), and Latin letters with accents.
const ARABIC_LETTER = /[\u0620-\u064A\u066E-\u06D3\u06D5\u06EE\u06EF\u06FA-\u06FC\u0750-\u077F\u08A0-\u08C9\uFB50-\uFDFB\uFE70-\uFEFC]/g;
const LATIN_LETTER = /[A-Za-z\u00C0-\u024F]/g;

/** How many Arabic and Latin letters the text has. */
export function scriptCounts(text: string): { ar: number; latin: number } {
  return { ar: (text.match(ARABIC_LETTER) ?? []).length, latin: (text.match(LATIN_LETTER) ?? []).length };
}

/**
 * The direction for a text: from Arabic when it has more Arabic letters than Latin ones, else from
 * English. A text with no letters at all gets `fallback` (English to Arabic by default).
 */
export function detectDirection(text: string, fallback: TranslateDirection = EN_TO_AR): TranslateDirection {
  const { ar, latin } = scriptCounts(text);
  if (ar === 0 && latin === 0) return fallback;
  return ar > latin ? AR_TO_EN : EN_TO_AR;
}

/** A line that starts a list item: a bullet sign, or "1." / "1)" / "a)" / "-". */
const LIST_START = /^(?:[•●○◦▪▫■□►▸‣⁃–—*-]\s*|\(?\d{1,3}[.)]\s+|\(?[a-zA-Z][.)]\s+|\(?[\u0660-\u0669]{1,3}[.)-]\s+)/;
/** A line ending a sentence (then the next line starts a new paragraph). */
const SENTENCE_END = /[.!?:;؟؛。…]["'”’)\]]?$/;

/**
 * Joins the lines of text read from a PDF area into paragraphs. PDF text keeps the visual line breaks
 * of the slide, which would cut sentences in two when translated line by line:
 * - an empty line, a list item, or a line after a sentence end starts a new paragraph;
 * - so does a line after a SHORT line (under 60 % of the longest line: a title or a short bullet);
 * - a word broken with "-" at the line end is always joined;
 * - otherwise the line continues the paragraph.
 * Spaces are tidied. Paragraphs are separated by "\n".
 */
export function normalizePdfText(raw: string): string {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00A0\u2000-\u200A\u202F]/g, ' ')
    .replace(/\u00AD/g, '')
    .split('\n')
    .map((l) => l.replace(/[ \t\f\v]+/g, ' ').trim());
  const longest = lines.reduce((m, l) => Math.max(m, l.length), 0);
  const paras: string[] = [];
  let cur = '';
  let prevLen = 0;
  for (const line of lines) {
    if (!line) {
      if (cur) paras.push(cur);
      cur = '';
      prevLen = 0;
      continue;
    }
    if (!cur) {
      cur = line;
      prevLen = line.length;
      continue;
    }
    const listItem = LIST_START.test(line);
    if (!listItem && /[A-Za-z]-$/.test(cur) && /^[a-z]/.test(line)) {
      // A word broken at the line end: always the same paragraph.
      cur = cur.slice(0, -1) + line;
    } else if (listItem || SENTENCE_END.test(cur) || prevLen < 0.6 * longest) {
      paras.push(cur);
      cur = line;
    } else {
      cur = `${cur} ${line}`;
    }
    prevLen = line.length;
  }
  if (cur) paras.push(cur);
  return paras.join('\n');
}

/** Longest piece sent to the translator in one call (characters). */
export const MAX_PIECE = 1800;

/**
 * Splits text into the pieces translated one by one: every line on its own (so the line breaks of the
 * original survive), and a line longer than `max` at sentence ends, else at spaces. Empty lines stay
 * as empty pieces (they are not sent, but keep their place when the pieces are joined with "\n").
 */
export function splitForTranslation(text: string, max: number = MAX_PIECE): string[][] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => (line.trim() ? splitLong(line.trim(), max) : []));
}

function splitLong(line: string, max: number): string[] {
  if (line.length <= max) return [line];
  const out: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const head = rest.slice(0, max);
    let cut = -1;
    const sentence = /[.!?؟。]\s/g;
    let m: RegExpExecArray | null;
    while ((m = sentence.exec(head))) cut = m.index + 1;
    if (cut < max * 0.3) cut = head.lastIndexOf(' ');
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Joins translated pieces back (the shape splitForTranslation returned). */
export function joinTranslation(lines: string[][]): string {
  return lines.map((pieces) => pieces.join(' ')).join('\n');
}

/**
 * The text of the selected text boxes, top to bottom (then by reading side within a row), one box per
 * line. Empty boxes are left out.
 */
export function textOfItems(items: readonly PageItem[], rtl: boolean): string {
  const texts = items.filter((i): i is TextItem => i.kind === 'text' && i.text.trim().length > 0);
  texts.sort((a, b) => {
    const rowGap = Math.min(a.box.h, b.box.h) / 2;
    if (Math.abs(a.box.y - b.box.y) > rowGap) return a.box.y - b.box.y;
    return rtl ? b.box.x - a.box.x : a.box.x - b.box.x;
  });
  return texts.map((t) => t.text.trim()).join('\n');
}

export interface AreaRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Gap between the original and its translation (page points). */
export const TRANSLATION_GAP = 12;
/** Margin kept from the page edges (page points). */
export const TRANSLATION_MARGIN = 16;
/** Narrowest translation box (page points). */
export const TRANSLATION_MIN_W = 180;

/**
 * Wrap width and left edge of a translation box for an original at `area`: as wide as the original
 * (at least TRANSLATION_MIN_W), kept inside the page margins.
 */
export function translationColumn(area: AreaRect, page: Size): { x: number; w: number } {
  const room = Math.max(40, page.w - 2 * TRANSLATION_MARGIN);
  const w = Math.min(room, Math.max(TRANSLATION_MIN_W, area.w));
  const x = Math.min(Math.max(TRANSLATION_MARGIN, area.x), page.w - TRANSLATION_MARGIN - w);
  return { x: Math.max(TRANSLATION_MARGIN, x), w };
}

/**
 * Top of a translation box `h` tall: under the original when it fits on the page, else above it, else
 * at the bottom of the page (over whatever is there; the student can move it).
 */
export function translationTop(area: AreaRect, h: number, page: Size): number {
  const below = area.y + area.h + TRANSLATION_GAP;
  if (below + h <= page.h - TRANSLATION_MARGIN) return below;
  const above = area.y - TRANSLATION_GAP - h;
  if (above >= TRANSLATION_MARGIN) return above;
  return Math.max(0, page.h - TRANSLATION_MARGIN - h);
}

/** Step between the tops tried for a free spot (page points). */
export const TRANSLATION_STEP = 12;

/**
 * Tops to try for a translation box `h` tall, nearest first: going down from just under the original,
 * then going up from just above it, every `step` points, all inside the page margins.
 */
export function translationCandidates(area: AreaRect, h: number, page: Size, step: number = TRANSLATION_STEP): number[] {
  const out: number[] = [];
  const lo = TRANSLATION_MARGIN;
  const hi = page.h - TRANSLATION_MARGIN - h;
  if (hi < lo) return out;
  for (let y = area.y + area.h + TRANSLATION_GAP; y <= hi; y += step) out.push(y);
  for (let y = area.y - TRANSLATION_GAP - h; y >= lo; y -= step) out.push(y);
  return out;
}

/**
 * The top of the first free spot: the first candidate (translationCandidates) for which `busy` says
 * nothing is there (slide text, ink, text boxes). With no free spot, translationTop's choice.
 */
export async function freeTranslationTop(
  area: AreaRect,
  h: number,
  page: Size,
  busy: (top: number) => boolean | Promise<boolean>,
  step: number = TRANSLATION_STEP,
): Promise<number> {
  for (const top of translationCandidates(area, h, page, step)) {
    if (!(await busy(top))) return top;
  }
  return translationTop(area, h, page);
}
