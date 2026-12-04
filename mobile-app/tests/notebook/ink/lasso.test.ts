import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { boxInLasso, boxPolygon, fractionInside, itemInLasso, selectByBox, selectByLasso } from '../../../src/notebook/core/ink/lasso.ts';
import type { ImageItem, PageItem, ShapeItem, StrokeItem, TextItem } from '../../../src/notebook/core/model/types.ts';

const stroke = (id: string, pts: number[]): StrokeItem => ({ id, kind: 'stroke', tool: 'pen', color: '#000000', width: 2, pressure: false, pts });
/** A horizontal stroke of 10 points from x0 to x0 + 90 at y. */
const row = (id: string, x0: number, y: number): StrokeItem => {
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) pts.push(x0 + i * 10, y, 0.5);
  return stroke(id, pts);
};
const LASSO = [0, 0, 100, 0, 100, 100, 0, 100];

describe('lasso rules', () => {
  test('strokes need at least half of their points inside', () => {
    assert.equal(fractionInside(LASSO, row('a', 5, 50).pts, 3), 1);
    assert.equal(itemInLasso(LASSO, row('half', 55, 50)), true); // 55..95 inside = 5 of 10
    assert.equal(itemInLasso(LASSO, row('less', 65, 50)), false); // 4 of 10
    assert.equal(itemInLasso(LASSO, stroke('dot', [50, 50, 0.5])), true);
  });

  test('boxed items need the center inside or 3 corners inside', () => {
    const img = (x: number, y: number, w: number, h: number, rot = 0): ImageItem => ({ id: 'i', kind: 'image', fileId: 'f', box: { x, y, w, h, rot }, crop: null });
    assert.equal(itemInLasso(LASSO, img(90, 90, 30, 30)), false); // 1 corner, center outside
    assert.equal(itemInLasso(LASSO, img(70, 70, 50, 50)), true); // center (95, 95) inside
    // a concave lasso holding 3 corners but not the center
    const lshape = [0, 0, 100, 0, 100, 40, 40, 40, 40, 100, 0, 100];
    const b = { x: 10, y: 10, w: 80, h: 80, rot: 0 };
    assert.equal(boxInLasso(lshape, b), true);
    const text: TextItem = { id: 't', kind: 'text', box: { x: 60, y: 60, w: 80, h: 80, rot: 0 }, text: 'x', size: 16, color: '#000000', bold: false };
    assert.equal(itemInLasso(LASSO, text), false);
  });

  test('point shapes count by length, box shapes by the box rule', () => {
    const lineShape: ShapeItem = { id: 'l', kind: 'shape', shape: 'line', color: '#000000', width: 2, fill: null, pts: [10, 50, 180, 50] };
    assert.equal(itemInLasso(LASSO, lineShape), true); // 45 of 86 samples inside
    const longer: ShapeItem = { ...lineShape, pts: [10, 50, 210, 50] };
    assert.equal(itemInLasso(LASSO, longer), false);
    const rect: ShapeItem = { id: 'r', kind: 'shape', shape: 'rect', color: '#000000', width: 2, fill: null, box: { x: 20, y: 20, w: 30, h: 30, rot: 0.4 } };
    assert.equal(itemInLasso(LASSO, rect), true);
    const tri: ShapeItem = { id: 'tr', kind: 'shape', shape: 'triangle', color: '#000000', width: 2, fill: null, pts: [10, 10, 90, 10, 50, 90] };
    assert.equal(itemInLasso(LASSO, tri), true);
  });

  test('selectByLasso keeps item order and needs a polygon', () => {
    const items: PageItem[] = [row('out', 300, 300), row('in1', 5, 10), row('in2', 5, 90)];
    assert.deepEqual(selectByLasso(items, LASSO), ['in1', 'in2']);
    assert.deepEqual(selectByLasso(items, [0, 0, 100, 100]), []);
  });
});

describe('box select', () => {
  const img = (id: string, x: number, y: number, w: number, h: number): ImageItem => ({ id, kind: 'image', fileId: 'f', box: { x, y, w, h, rot: 0 }, crop: null });

  test('boxPolygon gives the same rectangle whichever way the box is dragged', () => {
    const want = [10, 20, 110, 20, 110, 220, 10, 220];
    assert.deepEqual(boxPolygon(10, 20, 110, 220), want);
    assert.deepEqual(boxPolygon(110, 220, 10, 20), want);
    assert.deepEqual(boxPolygon(110, 20, 10, 220), want);
    assert.deepEqual(boxPolygon(10, 220, 110, 20), want);
  });

  test('takes what is inside the box and leaves what it only crosses', () => {
    const items: PageItem[] = [
      row('inside', 5, 50), // all 10 points inside
      row('pokesOut', 45, 60), // 45..95 inside, 105..135 outside: 6 of 10 inside
      row('crosses', 65, 70), // 65..95 inside: 4 of 10
      row('above', 5, -20), // the line above: outside
      img('imgIn', 20, 20, 30, 30),
      img('imgCorner', 90, 90, 40, 40), // only one corner inside
      img('imgMostly', 60, 60, 50, 50), // center (85, 85) inside
    ];
    assert.deepEqual(selectByBox(items, 0, 0, 100, 100), ['inside', 'pokesOut', 'imgIn', 'imgMostly']);
  });

  test('shapes and text follow the lasso rules inside the box', () => {
    const lineIn: ShapeItem = { id: 'lineIn', kind: 'shape', shape: 'line', color: '#000000', width: 2, fill: null, pts: [10, 10, 90, 90] };
    const lineAcross: ShapeItem = { id: 'lineAcross', kind: 'shape', shape: 'line', color: '#000000', width: 2, fill: null, pts: [-100, 50, 150, 50] };
    const rect: ShapeItem = { id: 'rect', kind: 'shape', shape: 'rect', color: '#000000', width: 2, fill: null, box: { x: 30, y: 30, w: 30, h: 20, rot: 0.6 } };
    const text: TextItem = { id: 'text', kind: 'text', box: { x: 10, y: 70, w: 60, h: 20, rot: 0 }, text: 'x', size: 16, color: '#000000', bold: false };
    const items: PageItem[] = [lineIn, lineAcross, rect, text];
    assert.deepEqual(selectByBox(items, 100, 100, 0, 0), ['lineIn', 'rect', 'text']);
  });

  test('a box with no width or height selects nothing', () => {
    const items: PageItem[] = [row('a', 5, 50)];
    assert.deepEqual(selectByBox(items, 0, 50, 100, 50), []);
    assert.deepEqual(selectByBox(items, 40, 0, 40, 100), []);
    assert.deepEqual(selectByBox(items, 5, 50, 5, 50), []);
    assert.deepEqual(selectByBox(items, 0, 0, Number.NaN, 100), []);
  });
});
