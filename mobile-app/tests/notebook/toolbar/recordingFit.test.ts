import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { BAR, barLength, fitButtonSize } from '../../../src/notebook/core/toolbar/dock.ts';

// The 1.0.5 QA (Galaxy S25 Ultra, 411 pt wide): the recording pill made the phone bar wider than the
// screen. The phone pill is about 114 pt; with the recordings button beside it about 154 pt.
const PHONE = 411;
const PILL = 114;
const PILL_AND_LIST = PILL + 4 + 36;

describe('a phone bar while recording', () => {
  test('without undo and redo the bar is two buttons and a separator shorter', () => {
    const b = 34;
    const gaps = 3 * BAR.gap;
    assert.equal(barLength('compact', { button: b }) - barLength('compact', { button: b, undo: false }), 2 * b + BAR.separator + gaps);
    assert.equal(barLength('compact', { undo: true }), barLength('compact'));
  });

  test('the pill alone fits by shrinking the buttons, undo and redo stay', () => {
    assert.ok(barLength('compact', { recordSlot: PILL }) > PHONE, 'it did not fit at full size');
    assert.ok(barLength('compact', { button: BAR.minButton, recordSlot: PILL }) <= PHONE);
    const b = fitButtonSize(PHONE, 'compact', { recordSlot: PILL });
    assert.ok(barLength('compact', { button: b, recordSlot: PILL }) <= PHONE);
  });

  test('with the recordings button too, it fits once undo and redo are left out', () => {
    assert.ok(barLength('compact', { button: BAR.minButton, recordSlot: PILL_AND_LIST }) > PHONE);
    const b = fitButtonSize(PHONE, 'compact', { recordSlot: PILL_AND_LIST, undo: false });
    assert.equal(b, BAR.compactButton);
    assert.ok(barLength('compact', { button: b, recordSlot: PILL_AND_LIST, undo: false }) <= PHONE);
  });

  test('a 360 pt phone fits the pill without undo and redo', () => {
    assert.ok(barLength('compact', { button: BAR.minButton, recordSlot: PILL }) > 360);
    assert.ok(barLength('compact', { button: fitButtonSize(360, 'compact', { recordSlot: PILL, undo: false }), recordSlot: PILL, undo: false }) <= 360);
  });
});
