/**
 * The text of an imported PDF page under an area of a notebook page (for «ترجمة» on a lasso over a
 * slide). The area is clipped to the page, turned into the PDF page's own space (the student may have
 * rotated the page: ink/pdfTiles.ts pageRectToPdf), read by the native renderer
 * (PdfHandle.text: PDFKit on iOS, PDFium on Android) and cleaned up into paragraphs
 * (core/translate/text.ts normalizePdfText).
 *
 * '' when the page is not a PDF page, is damaged, is a scan without text, or the build cannot read
 * PDF text yet.
 */
import type { Id } from '@/notebook/core/model';
import { clipToPage } from '@/notebook/core/pdf/tiles';
import type { NotebookSession } from '@/notebook/core/session/types';
import { normalizePdfText, type AreaRect } from '@/notebook/core/translate/text';
import { pageRectToPdf, withPdf } from '@/notebook/ink/pdfTiles';

/** Whether the page shows a readable PDF page (so a lasso there may hold text). */
export function isPdfPage(session: NotebookSession, pageId: Id): boolean {
  const page = session.getPage(pageId);
  return !!page && page.background.kind === 'pdf' && !page.background.damaged;
}

export async function readPdfText(session: NotebookSession, pageId: Id, area: AreaRect): Promise<string> {
  const page = session.getPage(pageId);
  if (!page || page.background.kind !== 'pdf' || page.background.damaged) return '';
  const bg = page.background;
  const asset = session.notebook.assets[bg.fileId];
  if (asset && asset.kind !== 'pdf') return '';
  const clipped = clipToPage(page.size, area);
  if (!clipped) return '';
  const rect = pageRectToPdf(page.size, bg.rotation, clipped);
  try {
    const raw = await withPdf(session.assetPath(bg.fileId), (h) => h.text(bg.pageIndex, rect));
    return normalizePdfText(raw);
  } catch {
    return '';
  }
}
