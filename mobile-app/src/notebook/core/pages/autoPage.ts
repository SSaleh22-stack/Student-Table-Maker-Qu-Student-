/**
 * Auto page: when the student starts writing on the LAST page of a notebook and that page is plain
 * paper, a new blank page with the same paper and size is added after it, so there is always a fresh
 * page to go on to. PDF pages and scanned-image pages do not get one.
 *
 * The editor adds it without an undo entry (insertPages, history false): undoing the first stroke
 * removes the ink and leaves the empty page, instead of removing the page and adding it straight back.
 *
 * Counting: an empty paper page at the end is never counted, wherever a count shows (the library card,
 * the pages panel title, the editor's page counter, the PDF export). Where that page itself shows (the
 * pages list, the counter while it is on screen) it reads 'صفحة جديدة' instead of a number, so no
 * number on screen is higher than the count (isNextPage, pageNumbering).
 */
import type { Id, Page } from '../model/index.ts';
import { blankPage } from '../model/paper.ts';

/** True when `last` (the notebook's last page) has content and is a paper page. */
export function needsAutoPage(last: Pick<Page, 'items' | 'background'> | undefined): boolean {
  return !!last && last.items.length > 0 && last.background.kind === 'paper';
}

/** The page to add after `last`: blank, same paper and size. */
export function autoPageAfter(last: Pick<Page, 'size' | 'background'>, id: Id): Page {
  const paper = last.background.kind === 'paper' ? last.background.paper : undefined;
  return blankPage(id, paper, last.size);
}

/** A paper page with nothing on it (what the auto page is until the student writes on it). */
export function isBlankPaperPage(p: Pick<Page, 'items' | 'background'>): boolean {
  return p.items.length === 0 && p.background.kind === 'paper';
}

/**
 * The pages that count (the library's "صفحتان", the PDF export): every page except an empty paper
 * page at the end, which is just the next page waiting to be written on. `last` is the notebook's
 * last page when it is loaded; unknown counts every page. A one-page notebook always counts its page.
 */
export function countedPages(pageCount: number, last: Pick<Page, 'items' | 'background'> | undefined): number {
  return countedPagesBlankEnd(pageCount, !!last && isBlankPaperPage(last));
}

/** countedPages when all that is known of the last page is whether it is an empty paper page. */
export function countedPagesBlankEnd(pageCount: number, lastBlank: boolean): number {
  return pageCount > 1 && lastBlank ? pageCount - 1 : pageCount;
}

/**
 * Whether the page at `index` is the uncounted empty page at the end (countedPagesBlankEnd): the pages
 * list shows it as 'صفحة جديدة' instead of a number, and the page counter says so too, so the
 * numbers on screen never go past the count ('3 صفحات' lists 1, 2, 3 and the new page).
 */
export function isNextPage(index: number, pageCount: number, lastBlank: boolean): boolean {
  return index === pageCount - 1 && countedPagesBlankEnd(pageCount, lastBlank) < pageCount;
}

/**
 * The page counter for the page at `index` (0-based) of `pageCount` pages: its number (1-based) and
 * the counted total, or `next` when it is the uncounted empty page at the end.
 */
export function pageNumbering(index: number, pageCount: number, lastBlank: boolean): { n: number; total: number; next: boolean } {
  const total = countedPagesBlankEnd(pageCount, lastBlank);
  if (isNextPage(index, pageCount, lastBlank)) return { n: pageCount, total, next: true };
  const n = total > 0 ? Math.min(Math.max(index, 0), total - 1) + 1 : 0;
  return { n, total, next: false };
}
