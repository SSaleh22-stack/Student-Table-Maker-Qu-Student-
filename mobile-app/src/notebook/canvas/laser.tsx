/**
 * The laser pointer (tool 'laser'): a glowing red line drawn on the INK canvas only, like a laser
 * pointer in a presentation. Nothing is saved: no item, no undo step, no recording mark.
 *
 * - Every line drawn stays on screen while the student keeps drawing. LASER_HOLD_MS after the LAST lift
 *   all of them fade out together (LASER_FADE_MS) and are dropped. A new line during the hold or the
 *   fade stops the fade, brings the lines back to full strength and keeps them.
 * - Lines are kept in CONTENT coordinates (the canvas's layout space, under the view transform), so
 *   they stay on what they point at when the page scrolls or zooms, and may cross from one page to
 *   the next.
 * - Built on the UI runtime from every pointer sample (gestures.ts), like the wet ink: `done` holds the
 *   finished lines (one path, rebuilt once per lift), `live` the line being drawn (rebuilt from its
 *   points on every event, smoothed with midpoint quadratics).
 * - The width stays the same on screen at every zoom (LaserLayer divides by the zoom).
 */
import { BlurMask, Group, Path, Skia, type SkPath, type SkPathBuilder } from '@shopify/react-native-skia';
import { useMemo, useState } from 'react';
import { cancelAnimation, useDerivedValue, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';

/** How long the lines stay after the last lift before they start to fade (ms). */
export const LASER_HOLD_MS = 1000;
/** Length of the fade (ms). */
export const LASER_FADE_MS = 450;
/** The laser's red, and the hot centre of the line. */
export const LASER_COLOR = '#FF2A2A';
export const LASER_CORE_COLOR = '#FFE3E3';
/** Line widths in screen px: the red line, its white-hot centre and the glow around it. */
export const LASER_LINE_PX = 4;
export const LASER_CORE_PX = 1.5;
export const LASER_GLOW_PX = 14;
/** Blur of the glow (screen px). */
export const LASER_GLOW_BLUR_PX = 5;
/** A sample is stored once it is this far (screen px) from the last stored one. */
export const LASER_MIN_STEP_PX = 1;
/** At this many points the live line is moved into `done` and continues from its last point. */
export const LASER_MAX_POINTS = 1500;

export interface LaserInk {
  /** The finished lines since the last fade (content coordinates). */
  done: SharedValue<SkPath>;
  /** The line being drawn (content coordinates). */
  live: SharedValue<SkPath>;
  /** Stored points of the live line, flat x, y (content coordinates). */
  pts: SharedValue<number[]>;
  /** Opacity of every laser line (1 while drawing and during the hold, then fading to 0). */
  alpha: SharedValue<number>;
}

export function useLaserInk(): LaserInk {
  const [empty] = useState(() => ({ done: Skia.Path.Make(), live: Skia.Path.Make() }));
  const done = useSharedValue<SkPath>(empty.done);
  const live = useSharedValue<SkPath>(empty.live);
  const pts = useSharedValue<number[]>([]);
  const alpha = useSharedValue(0);
  return useMemo(() => ({ done, live, pts, alpha }), [done, live, pts, alpha]);
}

// ===== worklets (UI runtime)

/** Appends the smoothed line through flat x, y points to a builder (a dot for a single point). */
function appendLine(b: SkPathBuilder, p: number[]): void {
  'worklet';
  const n = Math.floor(p.length / 2);
  if (n === 0) return;
  b.moveTo(p[0], p[1]);
  if (n === 1) {
    // A tap: a dot (a zero-length line with round caps).
    b.lineTo(p[0] + 0.01, p[1]);
    return;
  }
  if (n === 2) {
    b.lineTo(p[2], p[3]);
    return;
  }
  // Midpoint quadratics: through the midpoints, with the stored points as controls.
  for (let i = 1; i < n - 1; i++) {
    const x = p[i * 2];
    const y = p[i * 2 + 1];
    const nx = p[(i + 1) * 2];
    const ny = p[(i + 1) * 2 + 1];
    b.quadTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  b.lineTo(p[(n - 1) * 2], p[(n - 1) * 2 + 1]);
}

function rebuildLive(l: LaserInk): void {
  'worklet';
  const b = Skia.PathBuilder.Make();
  appendLine(b, l.pts.get());
  l.live.set(b.build());
}

/** Moves the live line into `done` (one path for every finished line). */
function settleLive(l: LaserInk): void {
  'worklet';
  const p = l.pts.get();
  if (p.length < 2) return;
  const b = Skia.PathBuilder.MakeFromPath(l.done.get());
  appendLine(b, p);
  l.done.set(b.build());
  l.pts.set([]);
  l.live.set(Skia.Path.Make());
}

/** Drops every line (the end of the fade). */
function clearLaser(l: LaserInk): void {
  'worklet';
  l.done.set(Skia.Path.Make());
  l.live.set(Skia.Path.Make());
  l.pts.set([]);
}

/** Starts the hold, then the fade; the lines are dropped once the fade ends uninterrupted. */
function startFade(l: LaserInk): void {
  'worklet';
  cancelAnimation(l.alpha);
  l.alpha.set(
    withDelay(
      LASER_HOLD_MS,
      withTiming(0, { duration: LASER_FADE_MS }, (finished) => {
        'worklet';
        if (finished) clearLaser(l);
      }),
    ),
  );
}

/** Pen down at content point (cx, cy): stops a fade in progress and starts a new line. */
export function laserBegin(l: LaserInk, cx: number, cy: number): void {
  'worklet';
  cancelAnimation(l.alpha);
  l.alpha.set(1);
  settleLive(l);
  l.pts.set([cx, cy]);
  rebuildLive(l);
}

/**
 * Adds content points (flat x, y) to the live line; a point closer than minDist (content units) to the
 * last stored one is skipped.
 */
export function laserAdd(l: LaserInk, samples: number[], minDist: number): void {
  'worklet';
  const p = l.pts.get().slice();
  let changed = false;
  for (let i = 0; i + 1 < samples.length; i += 2) {
    const x = samples[i];
    const y = samples[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const n = p.length;
    if (n >= 2) {
      const dx = x - p[n - 2];
      const dy = y - p[n - 1];
      if (dx * dx + dy * dy < minDist * minDist) continue;
    }
    p.push(x, y);
    changed = true;
  }
  if (!changed) return;
  if (p.length / 2 >= LASER_MAX_POINTS) {
    // A very long line: the first part becomes a finished line, the rest continues from its end.
    const lx = p[p.length - 2];
    const ly = p[p.length - 1];
    l.pts.set(p);
    settleLive(l);
    l.pts.set([lx, ly]);
  } else {
    l.pts.set(p);
  }
  rebuildLive(l);
}

/** Pen up: the line is finished and the hold before the fade starts. */
export function laserEnd(l: LaserInk): void {
  'worklet';
  settleLive(l);
  startFade(l);
}

/** The stroke was taken by a scroll or a stylus: the live line goes, the finished ones fade as usual. */
export function laserDiscard(l: LaserInk): void {
  'worklet';
  l.pts.set([]);
  l.live.set(Skia.Path.Make());
  startFade(l);
}

// ===== drawing (inside the ink canvas, under the view transform)

export function LaserLayer({ laser, zoom }: { laser: LaserInk; zoom: SharedValue<number> }) {
  const line = useDerivedValue(() => LASER_LINE_PX / Math.max(1e-6, zoom.get()));
  const core = useDerivedValue(() => LASER_CORE_PX / Math.max(1e-6, zoom.get()));
  const glow = useDerivedValue(() => LASER_GLOW_PX / Math.max(1e-6, zoom.get()));
  const blur = useDerivedValue(() => LASER_GLOW_BLUR_PX / Math.max(1e-6, zoom.get()));
  return (
    <Group opacity={laser.alpha}>
      {[laser.done, laser.live].map((p, i) => (
        <Group key={i}>
          <Path path={p} color={LASER_COLOR} opacity={0.45} style="stroke" strokeWidth={glow} strokeCap="round" strokeJoin="round">
            <BlurMask blur={blur} style="normal" />
          </Path>
          <Path path={p} color={LASER_COLOR} style="stroke" strokeWidth={line} strokeCap="round" strokeJoin="round" />
          <Path path={p} color={LASER_CORE_COLOR} style="stroke" strokeWidth={core} strokeCap="round" strokeJoin="round" />
        </Group>
      ))}
    </Group>
  );
}
