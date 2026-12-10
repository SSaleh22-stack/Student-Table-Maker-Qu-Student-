import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { countedPagesBlankEnd, isNextPage, pageNumbering } from '../../../src/notebook/core/pages/autoPage.ts';

// The 1.0.5 QA: the pages panel's title said '3 صفحات' while it listed 4 numbered pages (the empty page
// the editor adds after the last written one), and the page counter said 'x / 4'. One rule now: that
// empty page is never counted, and where it shows it is 'صفحة جديدة', not a number.
describe('page numbering with the empty page at the end', () => {
  test('the empty last page is the uncounted next page, and only it', () => {
    assert.equal(isNextPage(3, 4, true), true);
    assert.equal(isNextPage(2, 4, true), false);
    assert.equal(isNextPage(3, 4, false), false, 'a written last page is counted');
    assert.equal(isNextPage(0, 1, true), false, 'a one-page notebook always counts its page');
  });

  test('the counter total matches the count everywhere else', () => {
    assert.deepEqual(pageNumbering(1, 4, true), { n: 2, total: 3, next: false });
    assert.equal(pageNumbering(1, 4, true).total, countedPagesBlankEnd(4, true));
    assert.deepEqual(pageNumbering(3, 4, true), { n: 4, total: 3, next: true });
    assert.deepEqual(pageNumbering(3, 4, false), { n: 4, total: 4, next: false });
    assert.deepEqual(pageNumbering(0, 2, true), { n: 1, total: 1, next: false });
    assert.deepEqual(pageNumbering(1, 2, true), { n: 2, total: 1, next: true });
  });

  test('a number never goes past the total', () => {
    for (const [count, blank] of [
      [1, true],
      [1, false],
      [3, true],
      [3, false],
      [6, true],
    ] as const) {
      for (let i = -1; i <= count; i++) {
        const p = pageNumbering(i, count, blank);
        if (!p.next) assert.ok(p.n >= 1 && p.n <= p.total, `${i} of ${count} (${blank})`);
      }
    }
    assert.deepEqual(pageNumbering(0, 0, false), { n: 0, total: 0, next: false });
  });
});
