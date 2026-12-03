import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { anchoredBoxX } from '../../../src/notebook/core/text/anchor.ts';

describe('anchoredBoxX', () => {
  test('Arabic: the right edge is at the tap', () => {
    assert.equal(anchoredBoxX(400, 240, true), 160);
  });

  test('English: the left edge is at the tap', () => {
    assert.equal(anchoredBoxX(400, 240, false), 400);
  });

  test('the box stays on the page', () => {
    // A tap near the left edge in Arabic, and near the right edge in English
    assert.equal(anchoredBoxX(100, 240, true, 595), 0);
    assert.equal(anchoredBoxX(500, 240, false, 595), 355);
  });

  test('a page narrower than the box keeps it at the left edge', () => {
    assert.equal(anchoredBoxX(100, 240, false, 200), 0);
  });
});
