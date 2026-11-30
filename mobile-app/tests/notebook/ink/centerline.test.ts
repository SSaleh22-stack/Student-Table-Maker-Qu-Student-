import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  DOT_LEN,
  INK_FILL,
  INK_STROKE,
  crControls,
  inkCenterBounds,
  inkCenterQuickBounds,
  inkCommands,
  inkCreate,
  inkFeed,
  inkMode,
  inkRadius,
  inkStep,
  inkTipCmds,
  type InkStyle,
} from '../../../src/notebook/core/ink/centerline.ts';

const PEN: InkStyle = { tool: 'pen', width: 3, pressure: false };
const PRESSURE: InkStyle = { tool: 'pen', width: 3, pressure: true };
const HL: InkStyle = { tool: 'highlighter', width: 14, pressure: false };

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A wandering stroke: n points about `step` pt apart, turning up to `turn` rad per point. */
function genStroke(seed: number, n: number, step: number, turn: number): number[] {
  const r = rng(seed);
  const pts: number[] = [];
  let x = 100;
  let y = 100;
  let a = r() * 6.28;
  for (let i = 0; i < n; i++) {
    pts.push(x, y, 0.1 + 0.8 * r());
    a += (r() - 0.5) * turn * 2;
    const s = step * (0.3 + r());
    x += Math.cos(a) * s;
    y += Math.sin(a) * s;
  }
  return pts;
}

/** The final commands of pts alone (no tip). */
function finalOnly(pts: number[], s: InkStyle): number[][] {
  const st = inkCreate();
  const out: number[][] = [];
  inkFeed(st, pts, pts.length / 3, s, out);
  return out;
}

/** Points along the commands (lines, conics and cubics evaluated), per contour. */
function flatten(cmds: number[][], steps = 16): number[][] {
  const contours: number[][] = [];
  let cur: number[] = [];
  let x = 0;
  let y = 0;
  for (const c of cmds) {
    if (c[0] === 0) {
      if (cur.length) contours.push(cur);
      cur = [c[1], c[2]];
      x = c[1];
      y = c[2];
    } else if (c[0] === 1) {
      cur.push(c[1], c[2]);
      x = c[1];
      y = c[2];
    } else if (c[0] === 3) {
      const w = c[5];
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const a = (1 - t) * (1 - t);
        const b = 2 * t * (1 - t) * w;
        const d = t * t;
        const den = a + b + d;
        cur.push((a * x + b * c[1] + d * c[3]) / den, (a * y + b * c[2] + d * c[4]) / den);
      }
      x = c[3];
      y = c[4];
    } else if (c[0] === 4) {
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        const u = 1 - t;
        cur.push(
          u * u * u * x + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5],
          u * u * u * y + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6],
        );
      }
      x = c[5];
      y = c[6];
    }
  }
  if (cur.length) contours.push(cur);
  return contours;
}

function signedArea(poly: number[]): number {
  let a = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1];
  }
  return a / 2;
}

function allFinite(cmds: number[][]): boolean {
  return cmds.every((c) => c.every((v) => Number.isFinite(v)));
}

describe('centerline: style', () => {
  test('pressure pen fills, everything else is a stroke of the width', () => {
    assert.equal(inkMode(PEN), INK_STROKE);
    assert.equal(inkMode(HL), INK_STROKE);
    assert.equal(inkMode(PRESSURE), INK_FILL);
    assert.equal(inkMode({ tool: 'highlighter', width: 14, pressure: true }), INK_STROKE);
    assert.equal(inkRadius(PEN, 0.1), 1.5);
    // pressure 0..1 -> 0.5x .. 1.5x the width
    assert.equal(inkRadius(PRESSURE, 0), 0.75);
    assert.equal(inkRadius(PRESSURE, 1), 2.25);
    assert.equal(inkRadius(PRESSURE, NaN), 1.5);
    assert.equal(inkRadius(PRESSURE, 7), 2.25);
  });

  test('a stroke without a usable width draws nothing', () => {
    const pts = genStroke(1, 20, 1, 0.3);
    assert.deepEqual(inkCommands(pts, { tool: 'pen', width: 0, pressure: false }), []);
    assert.deepEqual(inkCommands(pts, { tool: 'pen', width: NaN, pressure: false }), []);
  });
});

describe('centerline: Catmull-Rom controls', () => {
  test('evenly spaced points give the uniform Catmull-Rom handles', () => {
    const c = [0, 0, 0, 0];
    // collinear, evenly spaced: the handles sit at the thirds of the segment
    crControls(0, 0, 1, 0, 2, 0, 3, 0, c);
    assert.deepEqual(
      c.map((v) => Math.round(v * 1e9) / 1e9),
      [4 / 3, 0, 5 / 3, 0].map((v) => Math.round(v * 1e9) / 1e9),
    );
    // a unit square corner path (every distance 1): the uniform handles P1 + (P2 - P0) / 6, P2 - (P3 - P1) / 6
    crControls(-1, 0, 0, 0, 0, 1, -1, 1, c);
    assert.ok(Math.abs(c[0] - (0 + (0 - -1) / 6)) < 1e-9);
    assert.ok(Math.abs(c[1] - (0 + (1 - 0) / 6)) < 1e-9);
    assert.ok(Math.abs(c[2] - (0 - (-1 - 0) / 6)) < 1e-9);
    assert.ok(Math.abs(c[3] - (1 - (1 - 0) / 6)) < 1e-9);
  });

  test('a neighbour on top of its end point gives a straight third-length handle', () => {
    const c = [0, 0, 0, 0];
    crControls(0, 0, 0, 0, 3, 0, 3, 0, c);
    assert.deepEqual(c, [1, 0, 2, 0]);
  });

  test('uneven spacing stays finite and keeps the handles near their segment', () => {
    const r = rng(7);
    const c = [0, 0, 0, 0];
    for (let k = 0; k < 2000; k++) {
      const p = Array.from({ length: 8 }, () => (r() - 0.5) * (r() < 0.2 ? 0.001 : 40));
      crControls(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], c);
      assert.ok(c.every(Number.isFinite));
      const seg = Math.hypot(p[4] - p[2], p[5] - p[3]);
      assert.ok(Math.hypot(c[0] - p[2], c[1] - p[3]) <= (2 / 3) * seg + 1e-6, 'first handle within 2/3 of the segment');
      assert.ok(Math.hypot(c[2] - p[4], c[3] - p[5]) <= (2 / 3) * seg + 1e-6, 'second handle within 2/3 of the segment');
    }
  });
});

describe('centerline: committed strokes', () => {
  test('a single point is a dot (stroke) or a circle (pressure)', () => {
    // the final part is the lone move; the tip draws the dot
    assert.deepEqual(inkCommands([5, 6, 0.5], PEN), [
      [0, 5, 6],
      [0, 5, 6],
      [1, 5 + DOT_LEN, 6],
    ]);
    const c = inkCommands([5, 6, 0.5], PRESSURE);
    assert.equal(c[0][0], 0);
    assert.equal(c.filter((k) => k[0] === 3).length, 4);
    assert.deepEqual(c[c.length - 1], [5]);
    // repeats of one point are still one dot
    assert.deepEqual(inkCommands([5, 6, 0.5, 5, 6, 0.5, 5, 6, 0.5], PEN), inkCommands([5, 6, 0.5], PEN));
  });

  test('two points are one straight line', () => {
    assert.deepEqual(inkCommands([0, 0, 0.5, 10, 0, 0.5], PEN), [
      [0, 0, 0],
      [0, 0, 0],
      [1, 10, 0],
    ]);
  });

  test('stroke mode: a cubic through every point, the last interval a chord', () => {
    const pts = genStroke(3, 30, 2, 0.6);
    const cmds = inkCommands(pts, PEN);
    assert.ok(allFinite(cmds));
    const cubics = cmds.filter((c) => c[0] === 4);
    assert.equal(cubics.length, 28);
    for (let j = 0; j < 28; j++) {
      assert.equal(cubics[j][5], pts[(j + 1) * 3]);
      assert.equal(cubics[j][6], pts[(j + 1) * 3 + 1]);
    }
    const last = cmds[cmds.length - 1];
    assert.deepEqual(last, [1, pts[29 * 3], pts[29 * 3 + 1]]);
  });

  test('non-finite points are skipped', () => {
    const pts = [0, 0, 0.5, NaN, 1, 0.5, 5, 0, 0.5, 10, Infinity, 0.5, 10, 0, 0.5];
    const cmds = inkCommands(pts, PEN);
    assert.ok(allFinite(cmds));
    assert.deepEqual(cmds, inkCommands([0, 0, 0.5, 5, 0, 0.5, 10, 0, 0.5], PEN));
  });

  test('pressure mode: every contour is closed and wound the same way', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const pts = genStroke(seed, 60, 0.3 + seed * 0.1, 1.2);
      const cmds = inkCommands(pts, PRESSURE);
      assert.ok(allFinite(cmds));
      const contours = flatten(cmds);
      assert.ok(contours.length >= 1);
      const signs = new Set(contours.map((c) => Math.sign(signedArea(c))));
      assert.deepEqual([...signs], [Math.sign(signedArea(contours[0]))], `seed ${seed}: one winding`);
      assert.equal(cmds.filter((c) => c[0] === 5).length, contours.length, 'every contour closed');
    }
  });

  test('pressure mode: a circle inside its neighbour is drawn as the bigger circle', () => {
    const cmds = inkCommands([0, 0, 1, 0.2, 0, 0], PRESSURE);
    // one contour (the big circle at the first point), radius 2.25
    const contours = flatten(cmds);
    assert.equal(contours.length, 1);
    for (let i = 0; i < contours[0].length; i += 2) assert.ok(Math.abs(Math.hypot(contours[0][i], contours[0][i + 1]) - 2.25) < 1e-9);
  });

  test('pressure mode: the capsule touches both circles', () => {
    const cmds = inkCommands([0, 0, 0, 10, 0, 1], PRESSURE);
    const [poly] = flatten(cmds, 64);
    let near0 = Infinity;
    let near1 = Infinity;
    for (let i = 0; i < poly.length; i += 2) {
      // every outline point is on circle a or circle b or on a tangent between them
      near0 = Math.min(near0, Math.abs(Math.hypot(poly[i], poly[i + 1]) - 0.75));
      near1 = Math.min(near1, Math.abs(Math.hypot(poly[i] - 10, poly[i + 1]) - 2.25));
    }
    assert.ok(near0 < 1e-9 && near1 < 1e-9);
    // the far ends of both circles are on the outline
    const xs = poly.filter((_, i) => i % 2 === 0);
    assert.ok(Math.abs(Math.min(...xs) - -0.75) < 1e-6);
    assert.ok(Math.abs(Math.max(...xs) - 12.25) < 1e-6);
  });
});

describe('centerline: wet ink', () => {
  /** Replays pts through inkStep in random batches, with a provisional head and predictions. */
  function replay(pts: number[], s: InkStyle, seed: number, withHeads: boolean) {
    const r = rng(seed);
    const st = inkCreate();
    const frozen: number[][] = [];
    const n = pts.length / 3;
    let i = 0;
    let lastTip: number[][] = [];
    const steps: { final: number; frozen: number; tip: number[][] }[] = [];
    while (i < n) {
      i = Math.min(n, i + 1 + Math.floor(r() * 4));
      // the head: the last point is not stored yet half the time
      const final = withHeads && i < n && r() < 0.5 ? i - 1 : i;
      const pred = withHeads && r() < 0.5 ? [pts[(i - 1) * 3] + 0.7, pts[(i - 1) * 3 + 1] - 0.4] : [];
      const res = inkStep(st, pts.slice(0, i * 3), final, s, pred);
      for (const c of res.append) frozen.push(c);
      lastTip = res.tip;
      steps.push({ final, frozen: frozen.length, tip: res.tip });
    }
    // the lift: every point final, no prediction
    const end = inkStep(st, pts, n, s, []);
    for (const c of end.append) frozen.push(c);
    lastTip = end.tip;
    return { frozen, tip: lastTip, steps };
  }

  test('the last wet frame is exactly the committed stroke', () => {
    for (const s of [PEN, PRESSURE, HL]) {
      for (let seed = 1; seed <= 30; seed++) {
        const pts = genStroke(seed, 5 + seed * 7, 0.5 + (seed % 5), 0.2 + (seed % 4) * 0.4);
        const { frozen, tip } = replay(pts, s, seed * 13, true);
        assert.deepEqual([...frozen, ...tip], inkCommands(pts, s), `${s.tool}/${s.pressure} seed ${seed}`);
      }
    }
  });

  test('final commands never change: at every step they are the committed commands of the stored points', () => {
    for (const s of [PEN, PRESSURE]) {
      for (let seed = 1; seed <= 15; seed++) {
        const pts = genStroke(seed, 40, 1.5, 0.8);
        const r = rng(seed);
        const st = inkCreate();
        const frozen: number[][] = [];
        for (let i = 1; i <= 40; i++) {
          const final = r() < 0.5 ? i - 1 : i;
          const res = inkStep(st, pts.slice(0, i * 3), final, s, []);
          for (const c of res.append) frozen.push(c);
          assert.deepEqual(frozen, finalOnly(pts.slice(0, final * 3), s), `seed ${seed} step ${i}`);
        }
      }
    }
  });

  test('the tip starts at most two kept points back (stroke) or at the last kept point (pressure)', () => {
    const pts = genStroke(9, 50, 1, 0.5);
    const st = inkCreate();
    for (let i = 1; i <= 50; i++) {
      const res = inkStep(st, pts.slice(0, i * 3), i - 1, PEN, [1, 1]);
      const m = i - 1;
      const k = Math.max(0, m - 2);
      assert.deepEqual(res.tip[0], [0, pts[k * 3], pts[k * 3 + 1]]);
    }
    const st2 = inkCreate();
    for (let i = 2; i <= 50; i++) {
      const res = inkStep(st2, pts.slice(0, i * 3), i, PRESSURE, []);
      assert.deepEqual(res.tip, [], 'no head, no prediction: the pressure stroke is all final');
    }
  });

  test('the newest interval changes little once the next point arrives (dense Pencil samples)', () => {
    // a 3 pt circle sampled every 0.3 pt (240 Hz at a slow writing speed)
    const pts: number[] = [];
    for (let a = 0; a < Math.PI * 4; a += 0.1) pts.push(100 + 3 * Math.cos(a), 100 + 3 * Math.sin(a), 0.5);
    const st = inkCreate();
    let worst = 0;
    let prevChord: number[] | null = null;
    for (let i = 1; i <= pts.length / 3; i++) {
      const res = inkStep(st, pts.slice(0, i * 3), i, PEN, []);
      if (prevChord && res.append.length) {
        // the chord a -> b of the previous step became this cubic
        const cubic = flatten([[0, prevChord[0], prevChord[1]], res.append[res.append.length - 1]], 32)[0];
        for (let k = 0; k < cubic.length; k += 2) {
          const t = Math.max(0, Math.min(1, ((cubic[k] - prevChord[0]) * (prevChord[2] - prevChord[0]) + (cubic[k + 1] - prevChord[1]) * (prevChord[3] - prevChord[1])) / ((prevChord[2] - prevChord[0]) ** 2 + (prevChord[3] - prevChord[1]) ** 2)));
          const d = Math.hypot(cubic[k] - (prevChord[0] + t * (prevChord[2] - prevChord[0])), cubic[k + 1] - (prevChord[1] + t * (prevChord[3] - prevChord[1])));
          worst = Math.max(worst, d);
        }
      }
      const t0 = res.tip;
      prevChord = t0.length === 2 && t0[1][0] === 1 ? [t0[0][1], t0[0][2], t0[1][1], t0[1][2]] : null;
    }
    assert.ok(worst < 0.01, `worst change ${worst} pt`);
  });

  test('a list that got shorter restarts the stroke', () => {
    const pts = genStroke(4, 20, 1, 0.4);
    const st = inkCreate();
    inkStep(st, pts, 20, PEN, []);
    const res = inkStep(st, pts.slice(0, 45), 10, PEN, []);
    assert.deepEqual(res.append, finalOnly(pts.slice(0, 30), PEN));
  });

  test('tip with no stored point: the head alone is a dot', () => {
    const st = inkCreate();
    const tip = inkTipCmds(st, PEN, [4, 4, 1.5]);
    assert.deepEqual(tip, [
      [0, 4, 4],
      [1, 4 + DOT_LEN, 4],
    ]);
  });
});

describe('centerline: bounds', () => {
  test('the centerline bounds hold every stroke command point', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const pts = genStroke(seed, 3 + seed * 3, 0.5 + (seed % 7), 0.3 + (seed % 3) * 0.7);
      const b = inkCenterBounds(pts, PEN);
      for (const contour of flatten(inkCommands(pts, PEN), 32)) {
        for (let i = 0; i < contour.length; i += 2) {
          assert.ok(contour[i] >= b[0] - 1e-9 && contour[i] <= b[2] + 1e-9 && contour[i + 1] >= b[1] - 1e-9 && contour[i + 1] <= b[3] + 1e-9, `seed ${seed}`);
        }
      }
    }
  });

  test('pressure strokes: the centers inflated by the largest radius hold the outline', () => {
    const pts = genStroke(5, 40, 1, 1);
    const b = inkCenterBounds(pts, PRESSURE);
    const r = inkRadius(PRESSURE, 1);
    for (const contour of flatten(inkCommands(pts, PRESSURE), 32)) {
      for (let i = 0; i < contour.length; i += 2) {
        assert.ok(contour[i] >= b[0] - r - 1e-9 && contour[i] <= b[2] + r + 1e-9 && contour[i + 1] >= b[1] - r - 1e-9 && contour[i + 1] <= b[3] + r + 1e-9);
      }
    }
  });

  test('the quick bounds hold the exact bounds', () => {
    for (const s of [PEN, PRESSURE, HL]) {
      for (let seed = 1; seed <= 40; seed++) {
        const pts = genStroke(seed, 2 + seed * 2, 0.3 + (seed % 9) * 1.5, 0.2 + (seed % 5) * 0.6);
        const b = inkCenterBounds(pts, s);
        const q = inkCenterQuickBounds(pts, s);
        assert.ok(q[0] <= b[0] + 1e-9 && q[1] <= b[1] + 1e-9 && q[2] >= b[2] - 1e-9 && q[3] >= b[3] - 1e-9, `${s.tool}/${s.pressure} seed ${seed}: ${q} vs ${b}`);
      }
    }
    assert.deepEqual(inkCenterQuickBounds([], PEN), [Infinity, Infinity, -Infinity, -Infinity]);
  });

  test('empty and single-point bounds', () => {
    assert.deepEqual(inkCenterBounds([], PEN), [Infinity, Infinity, -Infinity, -Infinity]);
    assert.deepEqual(inkCenterBounds([2, 3, 0.5], PEN), [2, 3, 2 + DOT_LEN, 3]);
    assert.deepEqual(inkCenterBounds([2, 3, 0.5], PRESSURE), [2, 3, 2, 3]);
  });
});
