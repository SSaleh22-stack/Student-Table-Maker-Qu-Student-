/**
 * Which keyboard the text editor keeps a box above (P28).
 *
 * Only a docked keyboard: the full-width one resting on the bottom edge of the screen. An iPad
 * keyboard that floats (the small one dragged around the screen), or is split or undocked, is
 * moved out of the way by the student, and iOS may report it as a zero frame, so scrolling for it
 * would throw the page around for nothing.
 */

/** A keyboard frame in screen points, as React Native reports it (KeyboardMetrics). */
export interface KeyboardFrame {
  screenX: number;
  screenY: number;
  width: number;
  height: number;
}

/** What a docked keyboard covers: from `top` (screen points) to the bottom of the screen. */
export interface DockedKeyboard {
  top: number;
  height: number;
}

/**
 * The docked keyboard in frame f, or null when there is none to keep clear of. With `dock` (iOS),
 * a keyboard narrower than 90% of the window, or that stops above the bottom of the screen, is
 * floating, split or undocked. Without it (Android, which reports its keyboard frame differently)
 * only a hidden keyboard (0 high) is null.
 */
export function dockedKeyboard(
  f: KeyboardFrame | null | undefined,
  dock?: { windowW: number; screenH: number },
): DockedKeyboard | null {
  if (!f || !(f.height > 0) || !(f.width > 0)) return null;
  if (dock) {
    if (f.width < dock.windowW * 0.9) return null;
    if (f.screenY + f.height < dock.screenH - 2) return null;
  }
  return { top: f.screenY, height: f.height };
}

/** True when two answers of dockedKeyboard describe the same keyboard (within a point). */
export function sameKeyboard(a: DockedKeyboard | null, b: DockedKeyboard | null): boolean {
  if (!a || !b) return a === b;
  return Math.abs(a.top - b.top) < 1 && Math.abs(a.height - b.height) < 1;
}
