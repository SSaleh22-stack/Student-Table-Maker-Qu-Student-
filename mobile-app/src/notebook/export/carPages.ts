/**
 * Page pictures for the Android Auto notebooks tab (modules/qu-widgets/android/.../car/NotebooksScreen.kt):
 * notebooks/<id>/car/<n>.png (n = 1, 2, …), CAR_PAGE_WIDTH px wide, for the notebooks the car lists.
 *
 * - Android only, and only once the car screen has been opened with the tab on (carNotebooksWanted), so
 *   phones that never meet a car spend no time or space on them.
 * - Runs a while after the app starts and each time it goes to the background, one notebook at a time:
 *   the CAR_NOTEBOOKS notebooks changed last, rendered again only when their content changed since the
 *   last run (the index's contentRev, kept in car/rev.txt).
 * - Pages go through pageThumb (the same renderer as the pages grid), copied as <n>.png.tmp and moved
 *   into place, so the car never reads half a picture. Pictures of pages that are gone are removed.
 * - The car/ folder is not part of backups or the storage count (they read pages, assets and audio
 *   only), and goes away with its notebook.
 *
 * JS runtime only; never throws.
 */
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { nbLayout } from '@/notebook/core/fs/layout';
import type { IndexEntry } from '@/notebook/core/model';
import { expoFs, notebooksRoot } from '@/notebook/fs/expoFs';
import { pageThumb } from '@/notebook/ink';
import { getNotebooksStore } from '@/notebook/store/hooks';

import { carNotebooksWanted } from '../../../modules/qu-widgets';

/** Width of a page picture: enough for the car's large image, small on disk. */
export const CAR_PAGE_WIDTH = 480;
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

async function renderNotebook(entry: IndexEntry): Promise<void> {
  const store = getNotebooksStore();
  if (!store) return;
  const paths = nbLayout(notebooksRoot()).notebook(entry.id);
  // Purged meanwhile: never re-create the folder of a deleted notebook.
  if (!(await expoFs.exists(paths.json))) return;
  const carDir = expoFs.join(paths.dir, 'car');
  const revFile = expoFs.join(carDir, 'rev.txt');
  const rev = String(entry.contentRev);
  if ((await expoFs.readText(revFile)) === rev) return;

  const session = await store.openSession(entry.id);
  try {
    const pageIds = session.notebook.pageIds.slice(0, CAR_PAGES);
    await expoFs.mkdirp(carDir);
    for (let i = 0; i < pageIds.length; i++) {
      const uri = await pageThumb(session, pageIds[i], CAR_PAGE_WIDTH);
      const target = expoFs.join(carDir, `${i + 1}.png`);
      const tmp = `${target}.tmp`;
      try {
        await expoFs.copy(uri, tmp);
        await expoFs.move(tmp, target);
      } catch (e) {
        await expoFs.remove(tmp).catch(() => {});
        throw e;
      }
    }
    for (const f of await expoFs.list(carDir)) {
      const n = Number.parseInt(f.name, 10);
      if (f.name.endsWith('.png') && !(n >= 1 && n <= pageIds.length)) await expoFs.remove(expoFs.join(carDir, f.name));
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
