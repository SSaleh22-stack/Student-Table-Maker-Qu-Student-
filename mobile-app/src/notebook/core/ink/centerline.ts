/**
 * Append-only stroke geometry (PRD9-ink-latency): how every pen and highlighter stroke is drawn, wet
 * (canvas/wetInk.ts) and committed (ink/items.ts, export/pdfOps.ts, thumbnails), so they always match.
 *
 * WHY NOT THE FREEHAND OUTLINE: perfect-freehand (freehand.ts) builds a polygon of side offsets. Its
 * last 3 pt are a straight chord (the end-noise rule), each side point depends on the NEXT point's
 * direction and the round end cap is replaced by plain sides as the pen moves on, so ink that was
 * already on screen re-bent behind the pen tip on about half of all pen events (measured up to 3 pt).
 *
 * THE GEOMETRY: a CENTERLINE through the stroke's points, exactly where they were sampled (no input
 * filter, so the line ends at the pen tip):
 * - INK_STROKE (pen without pressure, highlighter): a round-cap, round-join stroke of the stroke's
 *   width. Interval j (point j to point j + 1) is a centripetal Catmull-Rom cubic once point j + 2
 *   exists; the newest interval is a straight chord.
 * - INK_FILL (pen with pressure): the filled union of capsules, the convex hull of the circles at both
 *   ends of each interval (radius from each point's pressure, freehand.ts strokeRadius). Every
 *   capsule and circle is wound the same way, so the nonzero fill is their union.
 * Adding a point only ADDS ink: the commands made so far never change, and only the provisional tip
 * (the newest interval, which turns from a chord into a cubic) is redrawn.
 *
 * WET AND COMMITTED: inkStep turns the stored points into FINAL commands (appended once to the wet
 * path) and TIP commands (the newest interval, the pen's head that is not stored yet, and the
 * predicted samples; redrawn on every event). inkCommands, used by everything that draws a committed
 * stroke, is exactly the final commands of all points followed by the tip without head or
 * prediction: the last wet frame and the committed picture are the same shape, so lifting the pen
 * changes nothing on screen.
 *
 * Commands are Skia.Path.MakeFromCmds verbs: [0, x, y] move, [1, x, y] line, [3, x1, y1, x2, y2, w]
 * conic, [4, x1, y1, x2, y2, x3, y3] cubic, [5] close. Every function is a worklet (UI runtime and
 * Node). Functions are declared before the worklets that call them (tests/notebook/workletOrder).
 */
import type { StrokeItem } from '../model/index.ts';
import { PEN_THINNING, strokeRadius } from './freehand.ts';

export type InkStyle = Pick<StrokeItem, 'tool' | 'width' | 'pressure'>;

/** Paint of a stroke's commands: a round-cap, round-join stroke of inkWidth (pen without pressure, highlighter). */
export const INK_STROKE = 0;
/** Paint of a stroke's commands: a nonzero fill (pen with pressure). */
export const INK_FILL = 1;
/** A single point is drawn as a line this long (pt): with round caps it is a dot of the stroke's width. */
export const DOT_LEN = 0.01;
/** Numbers in an incremental state (inkReset). */
export const INK_STATE_SIZE = 12;

// ===== style

/** INK_FILL for a pen stroke with pressure, else INK_STROKE. */
export function inkMode(s: InkStyle): number {
  'worklet';
  return s.tool === 'pen' && s.pressure === true ? INK_FILL : INK_STROKE;
}

/** The stroke's width (pt), 0 when it is not a positive number (nothing is drawn). */
export function inkWidth(s: InkStyle): number {
  'worklet';
  return Number.isFinite(s.width) && s.width > 0 ? s.width : 0;
}

/** The ink radius at a point of pressure p (0..1; anything else reads as 0.5). */
export function inkRadius(s: InkStyle, p: number): number {
  'worklet';
  const w = inkWidth(s);
  if (inkMode(s) !== INK_FILL) return w / 2;
  const q = p >= 0 ? Math.min(1, p) : 0.5;
  return strokeRadius(w, PEN_THINNING, q);
}

// ===== curve pieces

/**
 * The two inner Bezier control points of the centripetal Catmull-Rom segment from (ax, ay) to
 * (bx, by), with neighbours (p0x, p0y) before and (p3x, p3y) after, written to out[0..3].
 * Centripetal (alpha 0.5) never forms cusps or loops inside a segment, even when a long sample
 * interval sits next to a short one (Yuksel et al. 2011). A neighbour on top of its end point gives
 * a straight third-length handle.
 */
export function crControls(p0x: number, p0y: number, ax: number, ay: number, bx: number, by: number, p3x: number, p3y: number, out: number[]): void {
  'worklet';
  const d1 = Math.sqrt(Math.hypot(ax - p0x, ay - p0y));
  const d2 = Math.sqrt(Math.hypot(bx - ax, by - ay));
  const d3 = Math.sqrt(Math.hypot(p3x - bx, p3y - by));
  if (d1 > 1e-6 && d2 > 1e-6) {
    const a = d1 * d1;
    const b = d2 * d2;
    const m = 2 * a + 3 * d1 * d2 + b;
    const k = 3 * d1 * (d1 + d2);
    out[0] = (a * bx - b * p0x + m * ax) / k;
    out[1] = (a * by - b * p0y + m * ay) / k;
  } else {
    out[0] = ax + (bx - ax) / 3;
    out[1] = ay + (by - ay) / 3;
  }
  if (d3 > 1e-6 && d2 > 1e-6) {
    const a = d3 * d3;
    const b = d2 * d2;
    const m = 2 * a + 3 * d3 * d2 + b;
    const k = 3 * d3 * (d3 + d2);
    out[2] = (a * ax - b * p3x + m * bx) / k;
    out[3] = (a * ay - b * p3y + m * by) / k;
  } else {
    out[2] = bx + (ax - bx) / 3;
    out[3] = by + (ay - by) / 3;
  }
}

/** Appends the cubic of the Catmull-Rom segment (ax, ay) -> (bx, by). */
function pushCubicCR(out: number[][], p0x: number, p0y: number, ax: number, ay: number, bx: number, by: number, p3x: number, p3y: number): void {
  'worklet';
  const c = [0, 0, 0, 0];
  crControls(p0x, p0y, ax, ay, bx, by, p3x, p3y, c);
  out.push([4, c[0], c[1], c[2], c[3], bx, by]);
}

/**
 * Appends a circular arc around (cx, cy) of radius r from angle a0, turning by -sweep (decreasing
 * angle; every arc of this module turns this way, so all contours have the same winding), as conics
 * of at most 90 degrees. The pen must already be at the arc's start.
 */
function pushArc(out: number[][], cx: number, cy: number, r: number, a0: number, sweep: number): void {
  'worklet';
  if (!(sweep > 1e-9)) return;
  const n = Math.max(1, Math.ceil(sweep / (Math.PI / 2) - 1e-9));
  const d = sweep / n;
  const w = Math.cos(d / 2);
  const k = r / w;
  for (let i = 0; i < n; i++) {
    const a1 = a0 - i * d;
    const am = a1 - d / 2;
    const a2 = a1 - d;
    out.push([3, cx + k * Math.cos(am), cy + k * Math.sin(am), cx + r * Math.cos(a2), cy + r * Math.sin(a2), w]);
  }
}

/** Appends a closed circle (4 conics, same winding as the capsules). */
function pushCircle(out: number[][], cx: number, cy: number, r: number): void {
  'worklet';
  out.push([0, cx + r, cy]);
  pushArc(out, cx, cy, r, 0, Math.PI * 2);
  out.push([5]);
}

/**
 * Appends the capsule from circle (ax, ay, ar) to circle (bx, by, br): their convex hull, as one
 * closed contour (outer tangent, the arc round b's front, the other tangent, the arc round a's
 * back). When one circle holds the other, the bigger circle alone.
 */
function pushCapsule(out: number[][], ax: number, ay: number, ar: number, bx: number, by: number, br: number): void {
  'worklet';
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy);
  if (d + Math.min(ar, br) <= Math.max(ar, br) + 1e-9) {
    if (ar >= br) pushCircle(out, ax, ay, ar);
    else pushCircle(out, bx, by, br);
    return;
  }
  const u = Math.atan2(dy, dx);
  const c = (ar - br) / d;
  const phi = Math.acos(c > 1 ? 1 : c < -1 ? -1 : c);
  const ap = u + phi;
  const am = u - phi;
  out.push([0, ax + ar * Math.cos(ap), ay + ar * Math.sin(ap)]);
  out.push([1, bx + br * Math.cos(ap), by + br * Math.sin(ap)]);
  pushArc(out, bx, by, br, ap, 2 * phi);
  out.push([1, ax + ar * Math.cos(am), ay + ar * Math.sin(am)]);
  pushArc(out, ax, ay, ar, am, Math.PI * 2 - 2 * phi);
  out.push([5]);
}

// ===== incremental state

/**
 * Puts an incremental state back to "no points" (reuses the array). Layout:
 *  0 raw points consumed as final    1 m, the number of kept points (exact repeats are skipped)
 *  2-4 kept point m - 3 (x, y, radius)    5-7 kept point m - 2    8-10 kept point m - 1    11 reserved
 */
export function inkReset(st: number[]): void {
  'worklet';
  st.length = INK_STATE_SIZE;
  for (let k = 0; k < INK_STATE_SIZE; k++) st[k] = 0;
}

/** A fresh incremental state. */
export function inkCreate(): number[] {
  'worklet';
  const s: number[] = [];
  inkReset(s);
  return s;
}

/** Adds the kept point (x, y, radius r) as FINAL: appends the commands it makes final to out. */
function addKept(st: number[], x: number, y: number, r: number, mode: number, out: number[][]): void {
  'worklet';
  const m = st[1];
  if (m > 0 && st[8] === x && st[9] === y) return;
  if (mode === INK_FILL) {
    // capsule m - 1 -> m is final at once (it never depends on a later point)
    if (m >= 1) pushCapsule(out, st[8], st[9], st[10], x, y, r);
  } else if (m === 0) {
    out.push([0, x, y]);
  } else if (m >= 2) {
    // the new point m makes interval m - 2 -> m - 1 final (its next neighbour exists now)
    const ax = st[5];
    const ay = st[6];
    const bx = st[8];
    const by = st[9];
    const p0x = m >= 3 ? st[2] : 2 * ax - bx;
    const p0y = m >= 3 ? st[3] : 2 * ay - by;
    pushCubicCR(out, p0x, p0y, ax, ay, bx, by, x, y);
  }
  st[2] = st[5];
  st[3] = st[6];
  st[4] = st[7];
  st[5] = st[8];
  st[6] = st[9];
  st[7] = st[10];
  st[8] = x;
  st[9] = y;
  st[10] = r;
  st[1] = m + 1;
}

/**
 * Consumes the raw points pts[st[0] .. to) (flat x, y, p) as FINAL and appends the commands they
 * make final to out. Non-finite points are skipped.
 */
export function inkFeed(st: number[], pts: ArrayLike<number>, to: number, s: InkStyle, out: number[][]): void {
  'worklet';
  const mode = inkMode(s);
  for (let i = st[0]; i < to; i++) {
    st[0] = i + 1;
    const x = pts[i * 3];
    const y = pts[i * 3 + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    addKept(st, x, y, inkRadius(s, pts[i * 3 + 2]), mode, out);
  }
}

/**
 * The TIP commands: everything after the final commands. extra = provisional points after the kept
 * ones, flat x, y, r (the pen's head that is not stored yet, the predicted samples); they count as
 * the next points of the stroke. With no extra this is the end of the finished stroke.
 */
export function inkTipCmds(st: number[], s: InkStyle, extra: ArrayLike<number>): number[][] {
  'worklet';
  const mode = inkMode(s);
  const m = st[1];
  const keep = Math.min(m, 3);
  // g: the last `keep` kept points, then the extra points (exact repeats skipped), flat x, y, r
  const g: number[] = [];
  for (let k = 3 - keep; k < 3; k++) g.push(st[2 + k * 3], st[3 + k * 3], st[4 + k * 3]);
  for (let i = 0; i + 2 < extra.length; i += 3) {
    const x = extra[i];
    const y = extra[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const L = g.length;
    if (L > 0 && g[L - 3] === x && g[L - 2] === y) continue;
    g.push(x, y, extra[i + 2]);
  }
  const cmds: number[][] = [];
  const gn = g.length / 3;
  if (gn === 0) return cmds;
  // global index of g[0]
  const base = m - keep;
  const total = base + gn;
  if (total === 1) {
    if (mode === INK_FILL) pushCircle(cmds, g[0], g[1], g[2]);
    else cmds.push([0, g[0], g[1]], [1, g[0] + DOT_LEN, g[1]]);
    return cmds;
  }
  if (mode === INK_FILL) {
    for (let j = Math.max(0, m - 1); j < total - 1; j++) {
      const o = (j - base) * 3;
      pushCapsule(cmds, g[o], g[o + 1], g[o + 2], g[o + 3], g[o + 4], g[o + 5]);
    }
    return cmds;
  }
  const j0 = Math.max(0, m - 2);
  cmds.push([0, g[(j0 - base) * 3], g[(j0 - base) * 3 + 1]]);
  for (let j = j0; j < total - 1; j++) {
    const o = (j - base) * 3;
    const ax = g[o];
    const ay = g[o + 1];
    const bx = g[o + 3];
    const by = g[o + 4];
    if (j + 2 < total) {
      const p0x = j >= 1 ? g[o - 3] : 2 * ax - bx;
      const p0y = j >= 1 ? g[o - 2] : 2 * ay - by;
      pushCubicCR(cmds, p0x, p0y, ax, ay, bx, by, g[o + 6], g[o + 7]);
    } else {
      cmds.push([1, bx, by]);
    }
  }
  return cmds;
}

export interface InkStepResult {
  /** Commands that became final in this step: append them to the wet path (in order). */
  append: number[][];
  /** The provisional tip: redraw it on every step. */
  tip: number[][];
}

/**
 * Advances the state to the raw points pts (flat x, y, p; the same growing list on every call of
 * one stroke). The first `final` points are stored for good; the rest (the pen's head) and pred
 * (predicted samples, flat x, y, drawn at the last point's radius) only shape the tip. A list that
 * shrank below what was consumed restarts the stroke (the caller must then rebuild its path).
 */
export function inkStep(st: number[], pts: ArrayLike<number>, final: number, s: InkStyle, pred: ArrayLike<number>): InkStepResult {
  'worklet';
  const n = Math.floor(pts.length / 3);
  const f = Math.max(0, Math.min(final, n));
  if (st.length < INK_STATE_SIZE || f < st[0]) inkReset(st);
  const append: number[][] = [];
  if (inkWidth(s) <= 0) {
    st[0] = f;
    return { append, tip: [] };
  }
  inkFeed(st, pts, f, s, append);
  const extra: number[] = [];
  let r = st[1] > 0 ? st[10] : inkRadius(s, 0.5);
  for (let i = f; i < n; i++) {
    r = inkRadius(s, pts[i * 3 + 2]);
    extra.push(pts[i * 3], pts[i * 3 + 1], r);
  }
  for (let i = 0; i + 1 < pred.length; i += 2) extra.push(pred[i], pred[i + 1], r);
  return { append, tip: inkTipCmds(st, s, extra) };
}

// ===== committed strokes

/**
 * The commands of a committed stroke (flat x, y, p points): the final commands of every point, then
 * the finished tip. Exactly what the wet ink showed when the pen lifted. Paint them with inkMode(s):
 * INK_STROKE as a round-cap, round-join stroke of inkWidth(s), INK_FILL as a nonzero fill.
 */
export function inkCommands(pts: ArrayLike<number>, s: InkStyle): number[][] {
  'worklet';
  const out: number[][] = [];
  if (inkWidth(s) <= 0) return out;
  const st = inkCreate();
  inkFeed(st, pts, Math.floor(pts.length / 3), s, out);
  const tip = inkTipCmds(st, s, []);
  for (let k = 0; k < tip.length; k++) out.push(tip[k]);
  return out;
}

/**
 * Bounds [minX, minY, maxX, maxY] of a stroke's centerline (its points and, for INK_STROKE, the
 * Catmull-Rom control points, which hold the curve), WITHOUT the ink width: inflate by the half
 * width. Allocation-light (hit tests call it for every item). Empty: [Infinity, Infinity, -Infinity, -Infinity].
 */
export function inkCenterBounds(pts: ArrayLike<number>, s: InkStyle): number[] {
  'worklet';
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const n = Math.floor(pts.length / 3);
  // kept points as a sliding window of 4 (x, y), exact repeats and non-finite points skipped
  const w = [0, 0, 0, 0, 0, 0, 0, 0];
  const c = [0, 0, 0, 0];
  const curve = inkMode(s) === INK_STROKE;
  let m = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 3];
    const y = pts[i * 3 + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (m > 0 && w[6] === x && w[7] === y) continue;
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
    w[0] = w[2];
    w[1] = w[3];
    w[2] = w[4];
    w[3] = w[5];
    w[4] = w[6];
    w[5] = w[7];
    w[6] = x;
    w[7] = y;
    m++;
    if (curve && m >= 3) {
      // interval m - 3 -> m - 2 is a cubic (its next point m - 1 exists)
      const ax = w[2];
      const ay = w[3];
      const bx = w[4];
      const by = w[5];
      const p0x = m >= 4 ? w[0] : 2 * ax - bx;
      const p0y = m >= 4 ? w[1] : 2 * ay - by;
      crControls(p0x, p0y, ax, ay, bx, by, x, y, c);
      for (let k = 0; k < 4; k += 2) {
        if (c[k] < b[0]) b[0] = c[k];
        if (c[k + 1] < b[1]) b[1] = c[k + 1];
        if (c[k] > b[2]) b[2] = c[k];
        if (c[k + 1] > b[3]) b[3] = c[k + 1];
      }
    }
  }
  if (m === 1 && curve) b[2] += DOT_LEN;
  return b;
}

/**
 * A cheap box that HOLDS inkCenterBounds (for hit-test prefilters that run over every item): the
 * points' bounds, widened for INK_STROKE by 2/3 of the longest interval (each Catmull-Rom handle lies
 * within 2/3 of its interval from the interval's end point, so the curve does too). Without the ink width.
 */
export function inkCenterQuickBounds(pts: ArrayLike<number>, s: InkStyle): number[] {
  'worklet';
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const n = Math.floor(pts.length / 3);
  let px = NaN;
  let py = NaN;
  let far2 = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 3];
    const y = pts[i * 3 + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
    if (px === px) {
      const d2 = (x - px) * (x - px) + (y - py) * (y - py);
      if (d2 > far2) far2 = d2;
    }
    px = x;
    py = y;
  }
  if (b[0] > b[2]) return b;
  const pad = inkMode(s) === INK_STROKE ? (2 / 3) * Math.sqrt(far2) + DOT_LEN : 0;
  b[0] -= pad;
  b[1] -= pad;
  b[2] += pad;
  b[3] += pad;
  return b;
}
