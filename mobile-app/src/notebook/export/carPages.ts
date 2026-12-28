/**
 * Page pictures for the Android Auto notebooks tab (modules/qu-widgets/android/.../car/NotebooksScreen.kt):
 * notebooks/<id>/car/<n>.png (n = 1, 2, …), CAR_PAGE_WIDTH px wide, for the notebooks the car lists.
 * In builds where an opened page fills the car's screen (withCarApps carNotebookFullScreen) they are
 * <n>.jpg, as wide as the native side asks (carPageWidth).
 *
 * - Android only, and only once the car screen has been opened with the tab on (carNotebooksWanted), so
 *   phones that never meet a car spend no time or space on them.
 * - Runs a while after the app starts and each time it goes to the background, one notebook at a time:
 *   the CAR_NOTEBOOKS notebooks changed last, rendered again only when their content changed since the
 *   last run (the index's contentRev, kept in car/rev.txt, with the width of the wide ones).
 * - Pages go through pageThumb (the same renderer as the pages grid), copied as <n>.png.tmp and moved
 *   into place, so the car never reads half a picture. The wide ones are rendered here and saved as
 *   JPEG: a scanned page is several times smaller than as PNG, and no second copy stays in the
 *   thumbnails' cache. Pictures of pages that are gone, or of the other kind, are removed.
 * - The car/ folder is not part of backups or the storage count (they read pages, assets and audio
 *   only), and goes away with its notebook.
 *
 * JS runtime only; never throws.
 */
import { ImageFormat } from '@shopify/react-native-skia';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { nbLayout } from '@/notebook/core/fs/layout';
import type { IndexEntry } from '@/notebook/core/model';
import { expoFs, notebooksRoot } from '@/notebook/fs/expoFs';
import type { NotebookSession } from '@/notebook/core/session/types';
import { disposeUnseen, pageThumb, renderPageImage } from '@/notebook/ink';
import { getNotebooksStore } from '@/notebook/store/hooks';

import { carNotebooksWanted, carPageWidth } from '../../../modules/qu-widgets';

/** Width of a page picture: enough for the car's large image, small on disk. */
export const CAR_PAGE_WIDTH = 480;
const CAR_JPEG_QUALITY = 85;
/** The notebooks changed last get pictures (the car's grid shows about six). */
const CAR_NOTEBOOKS = 6;
/** Pages per notebook. */
const CAR_PAGES = 24;
/** The first run waits until the app has settled after starting. */
const START_DELAY_MS = 20_000;

let running = false;

function warn(message: string, e?: unknown): void {
  if (__DEV__) console.warn(`[carPages] ${message}`, e ?? '');
}

/** A page picture for a car whose screen it fills, written to `target`. */
async function saveWidePage(session: NotebookSession, pageId: string, width: number, target: string): Promise<void> {
  const img = await renderPageImage(session, pageId, width);
  let bytes: Uint8Array;
  try {
    bytes = img.encodeToBytes(ImageFormat.JPEG, CAR_JPEG_QUALITY);
  } finally {
    disposeUnseen(img);
  }
  if (!bytes || bytes.length === 0) throw new Error('JPEG encoding failed');
  await expoFs.remove(target);
  await expoFs.appendBytes(target, bytes);
}

async function renderNotebook(entry: IndexEntry): Promise<void> {
  const store = getNotebooksStore();
  if (!store) return;
  const paths = nbLayout(notebooksRoot()).notebook(entry.id);
  // Purged meanwhile: never re-create the folder of a deleted notebook.
  if (!(await expoFs.exists(paths.json))) return;
  const carDir = expoFs.join(paths.dir, 'car');
  const revFile = expoFs.join(carDir, 'rev.txt');
  const width = carPageWidth() ?? CAR_PAGE_WIDTH;
  const wide = width > CAR_PAGE_WIDTH;
  const ext = wide ? 'jpg' : 'png';
  const rev = wide ? `${entry.contentRev}@${width}` : String(entry.contentRev);
  if ((await expoFs.readText(revFile)) === rev) return;

  const session = await store.openSession(entry.id);
  try {
    const pageIds = session.notebook.pageIds.slice(0, CAR_PAGES);
    await expoFs.mkdirp(carDir);
    for (let i = 0; i < pageIds.length; i++) {
      const target = expoFs.join(carDir, `${i + 1}.${ext}`);
      const tmp = `${target}.tmp`;
      try {
        if (wide) await saveWidePage(session, pageIds[i], width, tmp);
        else await expoFs.copy(await pageThumb(session, pageIds[i], CAR_PAGE_WIDTH), tmp);
        await expoFs.move(tmp, target);
      } catch (e) {
        await expoFs.remove(tmp).catch(() => {});
        throw e;
      }
    }
    for (const f of await expoFs.list(carDir)) {
      const m = /^(\d+)\.(png|jpg)$/.exec(f.name);
      if (m && (m[2] !== ext || Number(m[1]) < 1 || Number(m[1]) > pageIds.length)) await expoFs.remove(expoFs.join(carDir, f.name));
    }
    await expoFs.writeText(revFile, rev);
  } finally {
    store.releaseSession(entry.id);
  }
}

/** One pass over the notebooks the car lists. */
export async function saveCarPages(): Promise<void> {
  if (running || Platform.OS !== 'android' || !carNotebooksWanted()) return;
  const store = getNotebooksStore();
  if (!store?.loaded) return;
  running = true;
  try {
    const recent = store.entries
      .filter((e) => !e.deletedAt)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, CAR_NOTEBOOKS);
    for (const e of recent) {
      try {
        await renderNotebook(e);
      } catch (err) {
        warn(`notebook ${e.id}`, err);
      }
    }
  } catch (err) {
    warn('pass', err);
  } finally {
    running = false;
  }
}

/** Mounted once by NotebookServices: a pass after start and each time the app goes to the background. */
export function useCarPages(): void {
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const t = setTimeout(() => void saveCarPages(), START_DELAY_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') void saveCarPages();
    });
    return () => {
      clearTimeout(t);
      sub.remove();
    };
  }, []);
}
