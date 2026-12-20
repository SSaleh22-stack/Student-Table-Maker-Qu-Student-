/**
 * «إضافة إلى الصفحة»: the translation as a new text box, next to its original, as wide as the original,
 * in the nearest FREE band: going down from just under the original, then up from just above it
 * (core/translate/text.ts freeTranslationTop). A band is taken when an item of the page (ink, shapes,
 * text boxes, images) is in it, or, on a PDF page, the slide has text there; so the translation never
 * covers the bullets under a paragraph. With no free band it goes under the original anyway. One undo
 * step (the text tool's history label). The new box is selected so it can be moved straight away.
 */
import type { PageCanvasHandle } from '@/notebook/contracts/canvas';
import { newId, type Id, type Page, type PaperColor, type TextItem } from '@/notebook/core/model';
import type { NotebookSession } from '@/notebook/core/session/types';
import { boundsIntersect, itemBounds } from '@/notebook/core/ink/bounds';
import { effectivePenColor } from '@/notebook/core/toolbar/colors';
import { freeTranslationTop, TRANSLATION_GAP, translationColumn, type AreaRect } from '@/notebook/core/translate/text';
import { loadNotebookFonts } from '@/notebook/ink';
import { getSelection } from '@/notebook/canvas/selection';
import { getToolState } from '@/notebook/toolbar/toolState';
import { TEXT_DEFAULT_SIZE, TEXT_HISTORY_LABEL, TEXT_LINE_FACTOR, TEXT_MAX_LENGTH, fitTextBox } from '@/notebook/tools/text/useTextTool';

import { isPdfPage, readPdfText } from './pdfText';
import type { TranslateOrigin } from './translateStore';

/** Width of a translation placed in the middle of the view (typed text, no original). */
const FREE_WIDTH = 280;

function paperOf(page: Page): PaperColor {
  return page.background.kind === 'pdf' ? 'white' : page.background.paper.color;
}

/** Where a translation of typed text goes: the middle of the page in view. */
export function viewTarget(canvas: PageCanvasHandle | null, session: NotebookSession): TranslateOrigin | null {
  const c = canvas?.visiblePageCenter() ?? null;
  if (c) return { pageId: c.pageId, area: { x: c.x - FREE_WIDTH / 2, y: c.y - 40, w: FREE_WIDTH, h: 0 } };
  const idx = canvas?.currentPageIndex() ?? 0;
  const pageId = session.notebook.pageIds[idx] ?? session.notebook.pageIds[0];
  if (!pageId) return null;
  const page = session.getPage(pageId);
  const w = page?.size.w ?? 600;
  return { pageId, area: { x: w / 2 - FREE_WIDTH / 2, y: 80, w: FREE_WIDTH, h: 0 } };
}

/** Adds the translation as a text box; resolves with its id (null in a read-only notebook). */
export async function addTranslationToPage(session: NotebookSession, target: TranslateOrigin, text: string, size?: number): Promise<Id | null> {
  if (session.readOnly) return null;
  const body = text.trim().slice(0, TEXT_MAX_LENGTH);
  if (!body) return null;
  const page = session.getPage(target.pageId) ?? (await session.loadPage(target.pageId));
  await loadNotebookFonts();
  const area: AreaRect = target.area;
  const col = translationColumn(area, page.size);
  const fontSize = size && size > 0 ? size : TEXT_DEFAULT_SIZE;
  const draft: TextItem = {
    id: newId(),
    kind: 'text',
    box: { x: col.x, y: area.y + area.h, w: col.w, h: fontSize * TEXT_LINE_FACTOR, rot: 0 },
    text: body,
    size: fontSize,
    color: effectivePenColor(getToolState().state.pen.color, paperOf(page)),
    bold: false,
    at: Date.now(),
  };
  const fitted = fitTextBox(draft);
  const h = fitted.box.h;
  const boxes = page.items.map(itemBounds);
  const pdf = isPdfPage(session, target.pageId);
  const top = await freeTranslationTop(area, h, page.size, async (y) => {
    // A little room around the band, so an item just touching it counts.
    const band = [col.x - 4, y - 4, col.x + col.w + 4, y + h + 4];
    if (boxes.some((b) => boundsIntersect(b, band))) return true;
    if (!pdf) return false;
    // PDF text counts only letters wholly inside the area, so probe a gap's worth around the band:
    // a slide line just above or below keeps that distance.
    const g = TRANSLATION_GAP;
    return (await readPdfText(session, target.pageId, { x: col.x - g, y: y - g, w: col.w + 2 * g, h: h + 2 * g })).length > 0;
  });
  const item: TextItem = { ...fitted, box: { ...fitted.box, y: top } };
  session.addItems(target.pageId, [item], TEXT_HISTORY_LABEL);
  getSelection().select(target.pageId, [item.id]);
  return item.id;
}
