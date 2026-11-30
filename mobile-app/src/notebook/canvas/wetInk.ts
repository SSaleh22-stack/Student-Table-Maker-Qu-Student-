/**
 * Wet ink (P22, PRD9-ink-latency): the stroke being drawn, built on the UI runtime from every pointer
 * sample with core/ink/centerline.ts, so ink never waits for JS and never changes once drawn.
 *
 * - `pts` holds the stroke's stored points (flat x, y, p). The gesture adds every hardware sample
 *   (coalesced touches) through wetAddSamples, which stores a sample only once it is minDist away from
 *   the last stored one; the newest sample closer than that is the HEAD (`head` true: the last entry
 *   of pts is provisional and is replaced by the next sample). At lift the head is stored as it is.
 * - `frozen` holds the FINAL commands of inkStep, appended once with a PathBuilder and never rebuilt;
 *   `tail` is the provisional tip (the newest interval, the head and the predicted samples `pred`),
 *   rebuilt on every event. Both are drawn with the stroke's paint (INK_STROKE: a round stroke of
 *   `width`; INK_FILL: a fill). The last frame before lift is exactly what the painter draws for the
 *   committed stroke (centerline.ts inkCommands), so the picture that replaces the wet ink is the same
 *   shape. For the highlighter (translucent) `tail` is frozen plus tip in ONE path, drawn alone, so
 *   the two never overlap at double alpha and no saveLayer is needed.
 * - At WET_MAX_POINTS stored points the stroke is committed and continues from its last point; the
 *   committed part moves to the GHOST paths, which stay on screen until the painter's picture shows it.
 *   A finished stroke also becomes a ghost when the next stroke starts before its picture arrived.
 * - preview: the dashed outline of the recognised shape while the hold-to-snap ring fills (NB-44).
 * - eraser: the pixel eraser's live path (drawn with DstOut inside the page layer, PageLayer.tsx).
 * - shape: the shape tool's live preview while dragging (setShapePreview, built in the gesture on the
 *   UI runtime with core/shapes/drag.ts, in the pen's colour and width), so the student sees the size
 *   before lifting. It stays until the committed shape's picture is on screen (PageCanvas clears it).
 *
 * SKIA RUNTIME NOTE (#4339): these small SkPaths are the ONLY Skia objects made on the UI runtime (in
 * the gesture worklets, as the Phase 0 spike measured). They hold no pixels and are replaced on every
 * event; images, pictures and paragraphs are still made and disposed on JS only (src/notebook/ink).
 *
 * All paths are in PAGE POINTS of the page at index `page` (the canvas draws them under that page's
 * transform).
 */
import { Skia, type SkPath, type SkPathBuilder } from '@shopify/react-native-skia';
import { useMemo, useState } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';

import { shapeOutline as itemOutline } from '@/notebook/core/ink/bounds';
import { INK_STROKE, inkCreate, inkMode, inkReset, inkStep, inkWidth } from '@/notebook/core/ink/centerline';
import { polygonToCommands } from '@/notebook/core/ink/outline';
import type { ShapeItem } from '@/notebook/core/model';
import { shapeOutline, type ShapeCandidate } from '@/notebook/core/shapes/recognize';

/** At this many stored points the stroke is committed and continues from its last point. */
export const WET_MAX_POINTS = 2000;

export interface WetStyle {
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  pressure: boolean;
}

export interface WetInk {
  /** The final part of the live stroke (appended, never rebuilt). */
  frozen: SharedValue<SkPath>;
  /** The provisional tip (pen); frozen plus tip in one path (highlighter). */
  tail: SharedValue<SkPath>;
  /** Page index of the live stroke (-1: none). */
  page: SharedValue<number>;
  color: SharedValue<string>;
  /** 'pen' | 'highlighter' of the live stroke. */
  tool: SharedValue<string>;
  /** centerline.ts inkMode of the live stroke (INK_STROKE: round stroke of `width`; INK_FILL: fill). */
  mode: SharedValue<number>;
  /** Stroke width of the live stroke (pt). */
  width: SharedValue<number>;
  style: SharedValue<WetStyle>;
  /** Stored points of the live stroke, flat x, y, p (page points); the last one is the head when `head`. */
  pts: SharedValue<number[]>;
  /** True when the last entry of pts is the provisional head (not stored yet). */
  head: SharedValue<boolean>;
  /** Predicted samples after the head (flat x, y, page points), drawn in the tip only. */
  pred: SharedValue<number[]>;
  /** centerline.ts incremental state. */
  state: SharedValue<number[]>;
  /** Stroke sequence number (increases at every pen-down and split). */
  seq: SharedValue<number>;
  /** True from pen-down to lift. */
  down: SharedValue<boolean>;
  ghostFrozen: SharedValue<SkPath>;
  ghostTail: SharedValue<SkPath>;
  ghostPage: SharedValue<number>;
  ghostColor: SharedValue<string>;
  ghostTool: SharedValue<string>;
  ghostMode: SharedValue<number>;
  ghostWidth: SharedValue<number>;
  /** The stroke sequence the ghost shows (cleared when that stroke's picture is on screen). */
  ghostSeq: SharedValue<number>;
  /** The dashed snap preview (page points of `page`). */
  preview: SharedValue<SkPath>;
  /** The pixel eraser's path (page points of eraserPage). */
  eraser: SharedValue<SkPath>;
  eraserPage: SharedValue<number>;
  /** The shape tool's live preview (page points of shapePage; -1: none). */
  shape: SharedValue<SkPath>;
  shapePage: SharedValue<number>;
  shapeColor: SharedValue<string>;
  shapeWidth: SharedValue<number>;
}

export function useWetInk(): WetInk {
  // Initial (empty) paths are made on JS, once (not on every render).
  const [empty] = useState(() => ({
    frozen: Skia.Path.Make(),
    tail: Skia.Path.Make(),
    ghostFrozen: Skia.Path.Make(),
    ghostTail: Skia.Path.Make(),
    preview: Skia.Path.Make(),
    eraser: Skia.Path.Make(),
    shape: Skia.Path.Make(),
  }));
  const frozen = useSharedValue<SkPath>(empty.frozen);
  const tail = useSharedValue<SkPath>(empty.tail);
  const page = useSharedValue(-1);
  const color = useSharedValue('#1B2533');
  const tool = useSharedValue('pen');
  const mode = useSharedValue(INK_STROKE);
  const width = useSharedValue(3);
  const style = useSharedValue<WetStyle>({ tool: 'pen', color: '#1B2533', width: 3, pressure: false });
  const pts = useSharedValue<number[]>([]);
  const head = useSharedValue(false);
  const pred = useSharedValue<number[]>([]);
  const state = useSharedValue<number[]>(inkCreate());
  const seq = useSharedValue(0);
  const down = useSharedValue(false);
  const ghostFrozen = useSharedValue<SkPath>(empty.ghostFrozen);
  const ghostTail = useSharedValue<SkPath>(empty.ghostTail);
  const ghostPage = useSharedValue(-1);
  const ghostColor = useSharedValue('#1B2533');
  const ghostTool = useSharedValue('pen');
  const ghostMode = useSharedValue(INK_STROKE);
  const ghostWidth = useSharedValue(3);
  const ghostSeq = useSharedValue(-1);
  const preview = useSharedValue<SkPath>(empty.preview);
  const eraser = useSharedValue<SkPath>(empty.eraser);
  const eraserPage = useSharedValue(-1);
  const shape = useSharedValue<SkPath>(empty.shape);
  const shapePage = useSharedValue(-1);
  const shapeColor = useSharedValue('#1B2533');
  const shapeWidth = useSharedValue(3);
  return useMemo(
    () => ({
      frozen,
      tail,
      page,
      color,
      tool,
      mode,
      width,
      style,
      pts,
      head,
      pred,
      state,
      seq,
      down,
      ghostFrozen,
      ghostTail,
      ghostPage,
      ghostColor,
      ghostTool,
      ghostMode,
      ghostWidth,
      ghostSeq,
      preview,
      eraser,
      eraserPage,
      shape,
      shapePage,
      shapeColor,
      shapeWidth,
    }),
    [frozen, tail, page, color, tool, mode, width, style, pts, head, pred, state, seq, down, ghostFrozen, ghostTail, ghostPage, ghostColor, ghostTool, ghostMode, ghostWidth, ghostSeq, preview, eraser, eraserPage, shape, shapePage, shapeColor, shapeWidth],
  );
}

function emptyPath(): SkPath {
  'worklet';
  return Skia.Path.Make();
}

/** Appends MakeFromCmds-style commands (move, line, conic, cubic, close) to a path builder. */
function appendCmds(b: SkPathBuilder, cmds: number[][]): void {
  'worklet';
  for (let k = 0; k < cmds.length; k++) {
    const c = cmds[k];
    const v = c[0];
    if (v === 0) b.moveTo(c[1], c[2]);
    else if (v === 1) b.lineTo(c[1], c[2]);
    else if (v === 3) b.conicTo(c[1], c[2], c[3], c[4], c[5]);
    else if (v === 4) b.cubicTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else if (v === 5) b.close();
  }
}

/** Starts the live paths over: empty frozen path, fresh centerline state (a new stroke, a split, a replace). */
function restart(w: WetInk): void {
  'worklet';
  w.state.modify((st) => {
    'worklet';
    inkReset(st);
    return st;
  }, false);
  w.frozen.set(emptyPath());
}

/** Recomputes the live paths after pts, head or pred changed (one inkStep). */
function stepWet(w: WetInk): void {
  'worklet';
  const p = w.pts.get();
  const n = Math.floor(p.length / 3);
  const final = w.head.get() ? n - 1 : n;
  // On the UI runtime get() is the stored state array itself; inkStep updates it in place. (Reading
  // the result out of a nested modify() worklet would not work: an assignment there only changes
  // that worklet's captured copy of the variable.)
  const r = inkStep(w.state.get(), p, final, w.style.get(), w.pred.get());
  if (r.append.length > 0) {
    const b = Skia.PathBuilder.MakeFromPath(w.frozen.get());
    appendCmds(b, r.append);
    w.frozen.set(b.build());
  }
  if (w.tool.get() === 'highlighter') {
    // one path for the translucent ink (frozen + tip), so nothing is covered twice
    const b = Skia.PathBuilder.MakeFromPath(w.frozen.get());
    appendCmds(b, r.tip);
    w.tail.set(b.build());
    return;
  }
  if (r.tip.length === 0) {
    w.tail.set(emptyPath());
    return;
  }
  const b = Skia.PathBuilder.Make();
  appendCmds(b, r.tip);
  w.tail.set(b.build());
}

/** Moves the live paths to the ghost (they stay on screen until clearGhost(seq)). */
function toGhost(w: WetInk): void {
  'worklet';
  // Quick short strokes (Arabic dots, i'jam) can start before the previous ghost's picture arrived.
  // Opaque pen ink of the same page, colour, paint and width is then MERGED into the ghost, so the
  // older stroke does not blink off; the merged ghost clears with the newest stroke's picture
  // (pictures of one page arrive in order, so it holds the older strokes too) or its fallback timer.
  const merge =
    w.ghostSeq.get() >= 0 &&
    w.ghostPage.get() === w.page.get() &&
    w.ghostTool.get() === 'pen' &&
    w.tool.get() === 'pen' &&
    w.ghostColor.get() === w.color.get() &&
    w.ghostMode.get() === w.mode.get() &&
    w.ghostWidth.get() === w.width.get();
  if (merge) {
    const b = Skia.PathBuilder.MakeFromPath(w.ghostFrozen.get());
    b.addPath(w.ghostTail.get());
    b.addPath(w.frozen.get());
    b.addPath(w.tail.get());
    w.ghostFrozen.set(b.build());
    w.ghostTail.set(emptyPath());
    w.ghostSeq.set(w.seq.get());
    return;
  }
  if (w.tool.get() === 'highlighter') {
    // tail already holds the whole highlighter stroke
    w.ghostFrozen.set(w.tail.get());
    w.ghostTail.set(emptyPath());
  } else {
    w.ghostFrozen.set(w.frozen.get());
    w.ghostTail.set(w.tail.get());
  }
  w.ghostPage.set(w.page.get());
  w.ghostColor.set(w.color.get());
  w.ghostTool.set(w.tool.get());
  w.ghostMode.set(w.mode.get());
  w.ghostWidth.set(w.width.get());
  w.ghostSeq.set(w.seq.get());
}

/** Starts a stroke at page point (x, y) with pressure p. */
export function wetBegin(w: WetInk, pageIndex: number, x: number, y: number, p: number, style: WetStyle): void {
  'worklet';
  // The previous stroke's picture may not be on screen yet: keep its ink as the ghost.
  if (w.page.get() >= 0) toGhost(w);
  w.seq.set(w.seq.get() + 1);
  w.down.set(true);
  w.page.set(pageIndex);
  w.style.set(style);
  w.color.set(style.color);
  w.tool.set(style.tool);
  w.mode.set(inkMode(style));
  w.width.set(inkWidth(style));
  w.pts.set([x, y, p]);
  w.head.set(false);
  w.pred.set([]);
  restart(w);
  stepWet(w);
}

/**
 * Adds pointer samples (flat x, y, p, page points, oldest first) and the predicted samples after them
 * (flat x, y; [] for none). A sample is stored once it is at least minDist (pt) from the last stored
 * point; a closer one becomes the head. Returns the committed part's points when the stroke reached
 * WET_MAX_POINTS and was split (the caller commits them; the live stroke continues from the last
 * point), else null.
 */
export function wetAddSamples(w: WetInk, samples: number[], minDist: number, pred: number[]): number[] | null {
  'worklet';
  // On the UI runtime get() is the stored array itself: it is updated in place.
  const a = w.pts.get();
  let head = w.head.get();
  const d2 = minDist * minDist;
  for (let i = 0; i + 2 < samples.length; i += 3) {
    const x = samples[i];
    const y = samples[i + 1];
    const p = samples[i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const n = Math.floor(a.length / 3);
    if (n === 0) {
      a.push(x, y, p);
      head = false;
      continue;
    }
    const lo = (n - 1) * 3;
    if (a[lo] === x && a[lo + 1] === y) continue;
    const k = (head ? n - 2 : n - 1) * 3;
    const dx = x - a[k];
    const dy = y - a[k + 1];
    const far = dx * dx + dy * dy >= d2;
    if (head) {
      a[lo] = x;
      a[lo + 1] = y;
      a[lo + 2] = p;
      head = !far;
    } else {
      a.push(x, y, p);
      head = !far;
    }
  }
  w.head.set(head);
  w.pred.set(pred);
  if (Math.floor(a.length / 3) >= WET_MAX_POINTS) {
    const done = a.slice();
    const o = done.length - 3;
    // the last frame of this part, without the prediction, is what its picture will show
    w.head.set(false);
    w.pred.set([]);
    stepWet(w);
    toGhost(w);
    w.seq.set(w.seq.get() + 1);
    w.pts.set([done[o], done[o + 1], done[o + 2]]);
    w.head.set(false);
    w.pred.set(pred);
    restart(w);
    stepWet(w);
    return done;
  }
  stepWet(w);
  return null;
}

/** Replaces the live points (ruler snap, straighten) and redraws. */
export function wetReplace(w: WetInk, pts: number[]): void {
  'worklet';
  w.pts.set(pts);
  w.head.set(false);
  w.pred.set([]);
  restart(w);
  stepWet(w);
}

/**
 * The pen lifted: the head is stored as it is and the prediction goes, so the live paths now show
 * exactly the committed stroke. They stay until clearWet(seq) (the picture is on screen then).
 */
export function wetEnd(w: WetInk): void {
  'worklet';
  w.down.set(false);
  if (w.page.get() < 0) return;
  if (w.head.get() || w.pred.get().length > 0) {
    w.head.set(false);
    w.pred.set([]);
    stepWet(w);
  }
}

/** Drops the live stroke at once (cancel, or the snap fired). */
export function wetDiscard(w: WetInk): void {
  'worklet';
  w.down.set(false);
  w.page.set(-1);
  w.frozen.set(emptyPath());
  w.tail.set(emptyPath());
  w.pts.set([]);
  w.head.set(false);
  w.pred.set([]);
}

/** Clears the ink of stroke `seq` (live or ghost) once its committed picture is on screen. */
export function clearWet(w: WetInk, seq: number): void {
  'worklet';
  if (w.ghostSeq.get() === seq) {
    w.ghostFrozen.set(emptyPath());
    w.ghostTail.set(emptyPath());
    w.ghostPage.set(-1);
    w.ghostSeq.set(-1);
  }
  if (w.seq.get() === seq && !w.down.get()) {
    w.page.set(-1);
    w.frozen.set(emptyPath());
    w.tail.set(emptyPath());
  }
}

/** Shows the dashed outline of a recognised shape. */
export function setPreview(w: WetInk, c: ShapeCandidate | null): void {
  'worklet';
  if (!c) {
    w.preview.set(emptyPath());
    return;
  }
  const outlines = shapeOutline({ shape: c.kind, pts: c.pts, box: c.box, width: w.style.get().width });
  const b = Skia.PathBuilder.Make();
  for (let i = 0; i < outlines.length; i++) {
    const o = outlines[i];
    if (o.pts.length < 4) continue;
    const part = Skia.Path.MakeFromCmds(polygonToCommands(o.pts, o.closed));
    if (part) b.addPath(part);
  }
  w.preview.set(b.build());
}

/** The pixel eraser path from flat x, y points (page points of page). */
export function setEraserPath(w: WetInk, page: number, pts: number[]): void {
  'worklet';
  w.eraserPage.set(page);
  if (pts.length < 2) {
    w.eraser.set(emptyPath());
    return;
  }
  // A single point still draws a dot: repeat it.
  const poly = pts.length === 2 ? [pts[0], pts[1], pts[0] + 0.01, pts[1]] : pts;
  const p = Skia.Path.MakeFromCmds(polygonToCommands(poly, false));
  w.eraser.set(p ?? emptyPath());
}

export function clearEraserPath(w: WetInk): void {
  'worklet';
  w.eraserPage.set(-1);
  w.eraser.set(emptyPath());
}

/** Shows the shape tool's live preview on page `page` (null hides it). */
export function setShapePreview(w: WetInk, page: number, item: ShapeItem | null): void {
  'worklet';
  if (!item) {
    w.shapePage.set(-1);
    w.shape.set(emptyPath());
    return;
  }
  const o = itemOutline(item);
  const n = o.pts.length;
  let p: SkPath | null = null;
  if (item.shape === 'ellipse' && item.box) {
    const b = Skia.PathBuilder.Make();
    b.addOval(Skia.XYWHRect(item.box.x, item.box.y, item.box.w, item.box.h));
    p = b.build();
  } else if (n >= 4) {
    p = Skia.Path.MakeFromCmds(polygonToCommands(o.pts, o.closed));
  }
  w.shape.set(p ?? emptyPath());
  w.shapeColor.set(item.color);
  w.shapeWidth.set(item.width);
  w.shapePage.set(page);
}

/** Hides the shape preview. */
export function clearShapePreview(w: WetInk): void {
  'worklet';
  w.shapePage.set(-1);
  w.shape.set(emptyPath());
}
