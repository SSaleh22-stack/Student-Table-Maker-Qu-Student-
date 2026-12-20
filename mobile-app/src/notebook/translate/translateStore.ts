/**
 * What the translation UI shows, as small module stores (no editor re-render while it changes):
 *
 * - translateStore: the panel (open or closed) and the request it was opened with: the text to
 *   translate, and the ORIGIN (page and area of the original) when it came from a selection, so
 *   «إضافة إلى الصفحة» puts the translation next to it. `seq` grows with every request, so the panel
 *   refills its input and translates at once.
 * - areaTextStore: the PDF text under the last lasso (box or loop) on a PDF page, read once the lasso
 *   ends (translate/pdfText.ts). The selection menu offers «ترجمة» while it holds text; with nothing
 *   selected, a one-button card does (SelectionOverlay).
 */
import { useSyncExternalStore } from 'react';

import type { Id } from '@/notebook/core/model';
import type { AreaRect } from '@/notebook/core/translate/text';

function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      if (Object.is(next, value)) return;
      value = next;
      for (const cb of [...listeners]) cb();
    },
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}

export interface TranslateOrigin {
  pageId: Id;
  /** The original's area in page points. */
  area: AreaRect;
  /** Font size for the added translation (the original text box's), when known. */
  size?: number;
}

export interface TranslateUi {
  open: boolean;
  /** Text to put in the panel's input with this request ('' for a plain open). */
  text: string;
  origin: TranslateOrigin | null;
  seq: number;
}

const CLOSED: TranslateUi = { open: false, text: '', origin: null, seq: 0 };

export const translateStore = createStore<TranslateUi>(CLOSED);

export function useTranslateUi(): TranslateUi {
  return useSyncExternalStore(translateStore.subscribe, translateStore.get, translateStore.get);
}

/** Opens the panel with a text to translate (from a selection: with its origin). */
export function openTranslate(text: string, origin: TranslateOrigin | null): void {
  const cur = translateStore.get();
  translateStore.set({ open: true, text, origin, seq: cur.seq + 1 });
}

/** The header button: opens an empty panel, or closes it. */
export function toggleTranslate(): void {
  const cur = translateStore.get();
  translateStore.set(cur.open ? { ...cur, open: false } : { open: true, text: '', origin: null, seq: cur.seq + 1 });
}

export function closeTranslate(): void {
  const cur = translateStore.get();
  if (cur.open) translateStore.set({ ...cur, open: false });
}

/** Forgets everything (the editor closed). */
export function resetTranslate(): void {
  translateStore.set(CLOSED);
  clearAreaText();
}

// ===== PDF text under the lasso

export interface AreaText {
  pageId: Id;
  area: AreaRect;
  /** Normalized PDF text (core/translate/text.ts normalizePdfText), never empty. */
  text: string;
}

export const areaTextStore = createStore<AreaText | null>(null);

export function useAreaText(): AreaText | null {
  return useSyncExternalStore(areaTextStore.subscribe, areaTextStore.get, areaTextStore.get);
}

let areaSeq = 0;

/** Reads the text with `read` and keeps it, unless a newer lasso (or a clear) came first. */
export function setAreaTextFrom(pageId: Id, area: AreaRect, read: () => Promise<string>): void {
  const seq = ++areaSeq;
  areaTextStore.set(null);
  read().then(
    (text) => {
      if (seq === areaSeq && text.trim()) areaTextStore.set({ pageId, area, text: text.trim() });
    },
    () => undefined,
  );
}

export function clearAreaText(): void {
  areaSeq += 1;
  areaTextStore.set(null);
}
