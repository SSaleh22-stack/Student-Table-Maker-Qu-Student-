import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { dockedKeyboard, sameKeyboard } from '../../../src/notebook/core/text/keyboard.ts';

// iPad (10th generation) in landscape: 1180 x 820 points.
const IPAD = { windowW: 1180, screenH: 820 };

describe('dockedKeyboard', () => {
  test('the docked keyboard covers the screen from its top edge down', () => {
    assert.deepEqual(dockedKeyboard({ screenX: 0, screenY: 422, width: 1180, height: 398 }, IPAD), { top: 422, height: 398 });
  });

  test('a hardware keyboard\'s shortcut bar at the bottom counts as docked', () => {
    assert.deepEqual(dockedKeyboard({ screenX: 0, screenY: 765, width: 1180, height: 55 }, IPAD), { top: 765, height: 55 });
  });

  test('the floating iPad keyboard is ignored', () => {
    assert.equal(dockedKeyboard({ screenX: 430, screenY: 300, width: 320, height: 260 }, IPAD), null);
    // ...even when dragged down to the bottom edge
    assert.equal(dockedKeyboard({ screenX: 430, screenY: 560, width: 320, height: 260 }, IPAD), null);
  });

  test('an undocked keyboard (full width, above the bottom) is ignored', () => {
    assert.equal(dockedKeyboard({ screenX: 0, screenY: 200, width: 1180, height: 398 }, IPAD), null);
  });

  test('a zero frame or no frame is no keyboard', () => {
    assert.equal(dockedKeyboard({ screenX: 0, screenY: 0, width: 0, height: 0 }, IPAD), null);
    assert.equal(dockedKeyboard({ screenX: 0, screenY: 820, width: 1180, height: 0 }, IPAD), null);
    assert.equal(dockedKeyboard(null, IPAD), null);
    assert.equal(dockedKeyboard(undefined), null);
  });

  test('in a narrower window (Split View) the full-screen keyboard is still docked', () => {
    assert.deepEqual(dockedKeyboard({ screenX: 0, screenY: 422, width: 1180, height: 398 }, { windowW: 590, screenH: 820 }), { top: 422, height: 398 });
  });

  test('without dock checks (Android) any keyboard with a height counts', () => {
    assert.deepEqual(dockedKeyboard({ screenX: 0, screenY: 500, width: 300, height: 260 }), { top: 500, height: 260 });
  });
});

describe('sameKeyboard', () => {
  test('compares within a point', () => {
    assert.equal(sameKeyboard({ top: 422, height: 398 }, { top: 422.4, height: 398 }), true);
    assert.equal(sameKeyboard({ top: 422, height: 398 }, { top: 300, height: 520 }), false);
    assert.equal(sameKeyboard(null, null), true);
    assert.equal(sameKeyboard(null, { top: 422, height: 398 }), false);
  });
});
