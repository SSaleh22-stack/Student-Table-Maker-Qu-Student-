/**
 * The size of a .qunote file before it is written (NB-74: the share screen shows the size with and
 * without recordings). Pure: no disk access.
 *
 * - pageBytes: the total size of the notebook's page files on disk (pages/*.json). They are deflated
 *   in the archive (JSON_DEFLATE_RATIO).
 * - PDFs, images and audio are stored, so they count at their recorded size (Asset.bytes).
 * - Each entry adds its zip headers. The cover is stored too: coverBytes is the size of
 *   thumbs/cover.png on disk (0: none yet, so the file has none); without it a typical 360 px PNG
 *   size is assumed.
 * Recordings are counted the way pack.ts exports them (forExport: finished segments only).
 */
import type { Notebook } from '../model/index.ts';
import { forExport } from './remap.ts';

/** Deflated size of notebook and page JSON relative to the raw text (d10-encoded strokes compress well). */
export const JSON_DEFLATE_RATIO = 0.35;
/** Local header + data descriptor + central directory entry for a ~40-char name. */
export const ENTRY_OVERHEAD = 30 + 16 + 46 + 2 * 40;
/** A cover whose size is not known (only when coverBytes is not given). */
export const COVER_ESTIMATE = 48 * 1024;
const EOCD = 22;
const MANIFEST_BASE = 400;
const MANIFEST_PER_FILE = 80;

const nonNeg = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);

function estimate(nb: Notebook, pageBytes: number, coverBytes: number | undefined): number {
  const pages = nb.pageIds.length;
  const cover = coverBytes === undefined ? COVER_ESTIMATE : nonNeg(coverBytes);
  let files = 1 + pages + (cover > 0 ? 1 : 0); // notebook.json, pages, cover
  let stored = cover;
  for (const id of Object.keys(nb.assets)) {
    stored += nonNeg(nb.assets[id].bytes);
    files += 1;
  }
  const notebookJson = JSON.stringify(nb).length;
  const json = (notebookJson + nonNeg(pageBytes)) * JSON_DEFLATE_RATIO;
  const manifest = (MANIFEST_BASE + files * MANIFEST_PER_FILE) * 0.5;
  return Math.round(EOCD + (files + 1) * ENTRY_OVERHEAD + manifest + json + stored);
}

export function estimateQunoteSize(
  nb: Notebook,
  pageBytes: number,
  coverBytes?: number,
): { withRecordings: number; withoutRecordings: number } {
  const without = forExport(nb, false);
  const withRec = forExport(nb, true);
  const withoutRecordings = estimate(without, pageBytes, coverBytes);
  const withRecordings = withRec.recordings.length ? estimate(withRec, pageBytes, coverBytes) : withoutRecordings;
  return { withRecordings: Math.max(withRecordings, withoutRecordings), withoutRecordings };
}
