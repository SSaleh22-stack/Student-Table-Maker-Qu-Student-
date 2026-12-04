/**
 * Where a new text box sits on the page for the side its text reads from (P28).
 *
 * A new box starts at a tap with its reading-start edge there: the right edge for Arabic, the left
 * for English. Before anything is typed the app language picks that side. Once the first letter with
 * a direction is typed, the box moves so the text's own reading side is at the tap: English typed
 * while the app is in Arabic then starts at the tap, not a whole box width to its left.
 */

export interface TextAnchor {
  /** The tap's x on the page (points). */
  x: number;
  /** The side the box grows from: true when its right edge is at x. */
  rtl: boolean;
}

/**
 * box.x of a box w wide anchored at anchorX: its right edge there when rtl, else its left edge. Kept
 * on a page pageW wide when pageW is given.
 */
export function anchoredBoxX(anchorX: number, w: number, rtl: boolean, pageW?: number): number {
  const x = rtl ? anchorX - w : anchorX;
  if (pageW === undefined) return x;
  return Math.min(Math.max(0, x), Math.max(0, pageW - w));
}
