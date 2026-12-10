import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { courseFolders, orderCourseFolders, SECTION_LIMIT, sections } from '../../../src/notebook/core/library/derive.ts';
import { emptyIndex } from '../../../src/notebook/core/model/index.ts';
import type { IndexEntry, IndexFile } from '../../../src/notebook/core/model/index.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-10T12:00:00.000Z');
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

function entry(id: string, extra?: Partial<IndexEntry>): IndexEntry {
  return {
    id,
    title: id,
    createdAt: ago(10),
    updatedAt: ago(1),
    pageCount: 1,
    recordingCount: 0,
    hasPdf: false,
    cover: { kind: 'paper', paper: { style: 'lined', color: 'white', size: 'a4' } },
    thumbRev: 0,
    contentRev: 1,
    ...extra,
  };
}

const index = (entries: IndexEntry[], extra?: Partial<IndexFile>): IndexFile => ({ ...emptyIndex(), entries, ...extra });

// The 1.0.5 QA: four empty timetable courses filled the 'موادي' row and the folder holding the only
// notebook (no longer in the timetable) was behind 'عرض الكل'.
describe('course folder order', () => {
  const chosen = ['A', 'B', 'C', 'D', 'E'].map((c) => ({ code: c, name: `مادة ${c}` }));

  test('folders with notebooks come first, an orphan one included, then the empty ones in timetable order', () => {
    const f = index([entry('n1', { courseCode: 'OLD' }), entry('n2', { courseCode: 'D', updatedAt: ago(3) })], { courseNames: { OLD: 'مادة قديمة' } });
    const courses = courseFolders(chosen, f);
    const s = sections(f, courses, 'updated');
    assert.equal(s.courses.total, 6);
    assert.deepEqual(
      s.courses.items.map((c) => c.code),
      ['OLD', 'D', 'A', 'B'].slice(0, SECTION_LIMIT),
    );
    assert.equal(s.courses.items[0].inTimetable, false);
  });

  test('with notebooks: newest edit first (deleted notebooks and notebooks in my folders do not count)', () => {
    const f = index(
      [
        entry('b1', { courseCode: 'B', updatedAt: ago(5) }),
        entry('c1', { courseCode: 'C', updatedAt: ago(2) }),
        entry('b2', { courseCode: 'B', updatedAt: ago(1), deletedAt: ago(1) }),
        entry('e1', { courseCode: 'E', updatedAt: ago(0), folderId: 'mine' }),
      ],
      { folders: [{ id: 'mine', name: 'مجلدي', createdAt: ago(9), order: 0 }] },
    );
    const ordered = orderCourseFolders(courseFolders(chosen, f), f, 'updated');
    assert.deepEqual(
      ordered.map((c) => c.code),
      ['C', 'B', 'A', 'D', 'E'],
    );
  });

  test("the 'name' sort keeps folders with notebooks first, each group by name", () => {
    const f = index([entry('d1', { courseCode: 'D' }), entry('b1', { courseCode: 'B' })]);
    const named = [
      { code: 'A', name: 'ج' },
      { code: 'B', name: 'ب' },
      { code: 'C', name: 'أ' },
      { code: 'D', name: 'د' },
    ];
    assert.deepEqual(
      orderCourseFolders(courseFolders(named, f), f, 'name').map((c) => c.code),
      ['B', 'D', 'C', 'A'],
    );
  });
});
