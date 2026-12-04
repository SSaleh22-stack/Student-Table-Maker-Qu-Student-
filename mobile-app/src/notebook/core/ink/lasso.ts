/**
 * Lasso selection (NB-43). The lasso is a flat x, y polygon in page space (closed implicitly).
 * - Strokes: selected when at least 50 % of their points are inside.
 * - Shapes drawn from points (line, arrow, polygon, triangle with points): the same 50 % rule over
 *   their outline resampled every LASSO_SAMPLE_SPACING pt, so long sides count by length.
 * - Boxed items (rect, ellipse, triangle from a box, text, image): selected when the box center is
 *   inside, or at least 3 of its 4 corners are.
 *
 * Box select (the select tool's default kind, settings.lassoMode 'box') drags a rectangle instead of
 * drawing a loop. It takes what is INSIDE the rectangle, by the same rules as above: a stroke the box
 * only crosses (a descender from the line above) is left out, and a word whose tail pokes out of the
 * box is still taken. selectByBox is selectByLasso over the rectangle's 4 corners.
 */
import type { Id, PageItem } from '../model/index.ts';
import { boundsIntersect, boundsOfPoints, boxCenter, boxCorners, itemQuickBounds, shapeOutline } from './bounds.ts';
import { pointInPolygon } from './hittest.ts';
import { resample } from './resample.ts';

export const LASSO_SAMPLE_SPACING = 2;

/** Fraction (0..1) of the points (x, y first in each stride record) that are inside the lasso. */
export function fractionInside(lasso: ArrayLike<number>, pts: ArrayLike<number>, stride: number): number {
  'worklet';
  const n = Math.floor(pts.length / stride);
  if (n === 0) return 0;
  let inside = 0;
  for (let i = 0; i < n; i++) if (pointInPolygon(lasso, pts[i * stride], pts[i * stride + 1])) inside++;
  return inside / n;
}

/** The box rule: center inside, or at least 3 corners inside. */
export function boxInLasso(lasso: ArrayLike<number>, box: { x: number; y: number; w: number; h: number; rot: number }): boolean {
  'worklet';
  const c = boxCenter(box);
  if (pointInPolygon(lasso, c[0], c[1])) return true;
  const k = boxCorners(box);
  let n = 0;
  for (let i = 0; i < 4; i++) if (pointInPolygon(lasso, k[i * 2], k[i * 2 + 1])) n++;
  return n >= 3;
}

/** True when the lasso selects the item. */
export function itemInLasso(lasso: ArrayLike<number>, item: PageItem): boolean {
  'worklet';
  if (item.kind === 'stroke') return fractionInside(lasso, item.pts, 3) >= 0.5;
  if (item.kind === 'shape') {
    const box = item.box;
    const triFromPts = item.shape === 'triangle' && !!item.pts && item.pts.length >= 6;
    if (box && (item.shape === 'rect' || item.shape === 'ellipse' || (item.shape === 'triangle' && !triFromPts))) {
      return boxInLasso(lasso, box);
    }
    const o = shapeOutline(item);
    const pts = o.pts.slice();
    if (o.closed && pts.length >= 4) pts.push(pts[0], pts[1]);
    const dense = resample(pts, LASSO_SAMPLE_SPACING, 2);
    if (o.closed && dense.length >= 4) dense.length -= 2; // do not count the closing point twice
    return fractionInside(lasso, dense, 2) >= 0.5;
  }
  return boxInLasso(lasso, item.box);
}

/** Ids of the items the lasso selects, in item order. Fewer than 3 lasso points select nothing. */
export function selectByLasso(items: readonly PageItem[], lasso: ArrayLike<number>): Id[] {
  'worklet';
  const out: Id[] = [];
  if (lasso.length < 6) return out;
  const lb = boundsOfPoints(lasso, 2);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!boundsIntersect(itemQuickBounds(it), lb)) continue;
    if (itemInLasso(lasso, it)) out.push(it.id);
  }
  return out;
}

/** The rectangle spanned by two opposite corners, as a lasso polygon: top-left, top-right, bottom-right, bottom-left. */
export function boxPolygon(x0: number, y0: number, x1: number, y1: number): number[] {
  'worklet';
  const l = Math.min(x0, x1);
  const r = Math.max(x0, x1);
  const t = Math.min(y0, y1);
  const b = Math.max(y0, y1);
  return [l, t, r, t, r, b, l, b];
}

/**
 * Ids of the items inside the rectangle from (x0, y0) to (x1, y1), in item order, by the lasso rules.
 * The corners may come in any order (a drag in any direction). A box with no width or height selects nothing.
 */
export function selectByBox(items: readonly PageItem[], x0: number, y0: number, x1: number, y1: number): Id[] {
  'worklet';
  if (!(Math.abs(x1 - x0) > 0 && Math.abs(y1 - y0) > 0)) return [];
  return selectByLasso(items, boxPolygon(x0, y0, x1, y1));
}
