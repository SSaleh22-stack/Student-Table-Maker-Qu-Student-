import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  changeNote,
  changeTitle,
  cleanSource,
  cleanWatches,
  findChanges,
  keepWatches,
  MAX_WATCHED,
  sourceKey,
  splitShown,
  watchKey,
  withStatuses,
  type Watch,
  type WatchEvent,
} from '../../src/lib/sectionWatch.ts';
import type { Course } from '../../src/lib/types.ts';

const sec = (code: string, section: string, status: Course['status'], patch: Partial<Course> = {}): Course => ({
  id: `${code}-${section}-${Math.random().toString(36).slice(2, 6)}`,
  code,
  name: code,
  section,
  days: ['Sun'],
  startTime: '08:00',
  endTime: '09:00',
  status,
  activity: 'نظري',
  ...patch,
});

const course = (code: string, events: WatchEvent[] = ['opened']): Watch => ({ code, events });
const one = (s: Course, events: WatchEvent[] = ['opened']): Watch => ({ code: s.code, section: watchKey(s), events });

/** The opened sections, as the bell used to report them (every course watched for openings). */
const opened = (before: Course[], now: Course[], codes: string[]) =>
  findChanges(before, now, codes.map((c) => course(c))).map((c) => c.section);

const t = (ar: string) => ar;

describe('findChanges: openings (a course watched for them)', () => {
  test('a watched section that was closed and is open now', () => {
    const before = [sec('CS101', '51', 'closed'), sec('CS101', '52', 'open')];
    const now = [sec('CS101', '51', 'open'), sec('CS101', '52', 'open')];
    assert.deepEqual(opened(before, now, ['CS101']).map((c) => c.section), ['51']);
  });

  test('ignores courses that are not watched', () => {
    const before = [sec('CS101', '51', 'closed'), sec('MATH101', '10', 'closed')];
    const now = [sec('CS101', '51', 'open'), sec('MATH101', '10', 'open')];
    assert.deepEqual(opened(before, now, ['MATH101']).map((c) => c.code), ['MATH101']);
  });

  test('matches by number and activity, not by the row id', () => {
    const before = [sec('CS101', '51', 'closed', { id: 'CS101-51-3' })];
    const now = [sec('CS101', '51', 'open', { id: 'CS101-51-9' })];
    assert.equal(opened(before, now, ['CS101']).length, 1);
  });

  test('a lab and a lecture with the same number are different sections', () => {
    const before = [sec('CS101', '51', 'open'), sec('CS101', '51', 'closed', { activity: 'عملي' })];
    const now = [sec('CS101', '51', 'open'), sec('CS101', '51', 'open', { activity: 'عملي' })];
    assert.deepEqual(opened(before, now, ['CS101']).map((c) => c.activity), ['عملي']);
  });

  test('the same code written another way still counts', () => {
    const before = [sec('MATH.204', '1', 'closed')];
    const now = [sec('MATH 204', '1', 'open')];
    assert.equal(opened(before, now, ['MATH204']).length, 1);
  });

  test('a new open section of a known course is an opening', () => {
    const before = [sec('CS101', '51', 'closed')];
    const now = [sec('CS101', '51', 'closed'), sec('CS101', '55', 'open')];
    assert.deepEqual(opened(before, now, ['CS101']).map((c) => c.section), ['55']);
  });

  test('a course the earlier read did not have is not announced', () => {
    assert.equal(opened([], [sec('CS101', '51', 'open')], ['CS101']).length, 0);
  });

  test('nothing when still closed, or open both times, or an unknown status', () => {
    const before = [sec('CS101', '51', 'closed'), sec('CS101', '52', 'open'), sec('CS101', '53', undefined)];
    const now = [sec('CS101', '51', 'closed'), sec('CS101', '52', 'open'), sec('CS101', '53', 'open')];
    assert.equal(opened(before, now, ['CS101']).length, 0);
  });

  test('a duplicated row is announced once', () => {
    const before = [sec('CS101', '51', 'closed')];
    const now = [sec('CS101', '51', 'open'), sec('CS101', '51', 'open')];
    assert.equal(opened(before, now, ['CS101']).length, 1);
  });
});

describe('findChanges: what the student chose', () => {
  const before = [sec('CS101', '51', 'closed'), sec('CS101', '52', 'open'), sec('CS101', '53', 'open'), sec('CS101', '54', 'open')];
  const now = [
    sec('CS101', '51', 'open'),
    sec('CS101', '52', 'closed'),
    // 53 is gone, 54 moved to another time, 56 is new
    sec('CS101', '54', 'open', { startTime: '10:00', endTime: '11:00' }),
    sec('CS101', '56', 'closed'),
  ];
  const events = (watches: Watch[]) => findChanges(before, now, watches).map((c) => `${c.event}:${c.section.section}`);

  test('every kind of change, when all are chosen', () => {
    assert.deepEqual(events([course('CS101', ['opened', 'closed', 'added', 'removed', 'changed'])]), [
      'opened:51',
      'closed:52',
      'changed:54',
      'added:56',
      'removed:53',
    ]);
  });

  test('only what was chosen', () => {
    assert.deepEqual(events([course('CS101', ['closed', 'removed'])]), ['closed:52', 'removed:53']);
    assert.deepEqual(events([course('CS101', ['changed'])]), ['changed:54']);
  });

  test('one section watched on its own: only that section', () => {
    assert.deepEqual(events([one(sec('CS101', '52', 'open'), ['opened', 'closed'])]), ['closed:52']);
    assert.deepEqual(events([one(sec('CS101', '53', 'open'), ['removed'])]), ['removed:53']);
    assert.deepEqual(events([one(sec('CS101', '51', 'closed'), ['closed'])]), []);
    assert.deepEqual(events([one(sec('CS101', '54', 'open'), ['changed'])]), ['changed:54']);
    assert.deepEqual(events([one(sec('CS101', '51', 'closed'), ['changed'])]), []);
  });

  test('a section watched on its own and through its course is told once, with both choices', () => {
    const watches = [course('CS101', ['closed']), one(sec('CS101', '51', 'closed'), ['opened'])];
    assert.deepEqual(events(watches), ['opened:51', 'closed:52']);
  });

  test('a new section that comes in open is "added" first, an opening for those who only want openings', () => {
    const b = [sec('CS101', '51', 'closed')];
    const n = [sec('CS101', '51', 'closed'), sec('CS101', '55', 'open')];
    assert.deepEqual(findChanges(b, n, [course('CS101', ['opened', 'added'])]).map((c) => c.event), ['added']);
    assert.deepEqual(findChanges(b, n, [course('CS101', ['opened'])]).map((c) => c.event), ['opened']);
  });

  test('a course missing from the page is not "removed" section by section', () => {
    const b = [sec('CS101', '51', 'open'), sec('CS101', '52', 'open')];
    assert.deepEqual(findChanges(b, [sec('MATH101', '1', 'open')], [course('CS101', ['removed'])]), []);
  });

  test('a time or instructor change says what changed', () => {
    const b = [sec('CS101', '51', 'open', { instructor: 'أ. سعد' })];
    const time = findChanges(b, [sec('CS101', '51', 'open', { instructor: 'أ. سعد', days: ['Mon'] })], [course('CS101', ['changed'])]);
    assert.equal(changeNote(time[0], t), 'تغيّر الموعد');
    const who = findChanges(b, [sec('CS101', '51', 'open', { instructor: 'د. علي' })], [course('CS101', ['changed'])]);
    assert.equal(changeNote(who[0], t), 'تغيّر المدرّس');
    // The same meetings listed in another order, or extra spaces in the name, are no change.
    const same = findChanges(
      [sec('CS101', '51', 'open', { days: ['Sun', 'Tue'], instructor: 'أ.  سعد' })],
      [sec('CS101', '51', 'open', { days: ['Tue', 'Sun'], instructor: 'أ. سعد ' })],
      [course('CS101', ['changed'])],
    );
    assert.deepEqual(same, []);
  });

  test('titles', () => {
    const s = sec('CS101', '51', 'open');
    assert.equal(changeTitle({ event: 'opened', section: s }, t), 'فُتحت شعبة في CS 101');
    assert.equal(changeTitle({ event: 'removed', section: s }, (_ar, en) => en), 'A section was removed from CS 101');
  });

  test('more than three: two, then one that counts the rest', () => {
    assert.deepEqual(splitShown([1, 2, 3]), { shown: [1, 2, 3], rest: [] });
    assert.deepEqual(splitShown([1, 2, 3, 4]), { shown: [1, 2], rest: [3, 4] });
  });
});

describe('withStatuses', () => {
  test('copies the new status onto the saved section, keeping its id', () => {
    const saved = [sec('CS101', '51', 'closed', { id: 'keep-me' })];
    const next = withStatuses(saved, [sec('CS101', '51', 'open')]);
    assert.equal(next[0].status, 'open');
    assert.equal(next[0].id, 'keep-me');
  });

  test('returns the same array when nothing changed', () => {
    const saved = [sec('CS101', '51', 'closed')];
    assert.equal(withStatuses(saved, [sec('CS101', '51', 'closed')]), saved);
    assert.equal(withStatuses(saved, []), saved);
  });
});

describe('cleanWatches and keepWatches', () => {
  test('older saves (a list of codes) become "tell me when a section opens"', () => {
    assert.deepEqual(cleanWatches(['CS101']), [{ code: 'CS101', events: ['opened'] }]);
  });

  test('drops unknown events, empty watches and duplicates; a section bell has no "added"', () => {
    const key = watchKey(sec('CS101', '51', 'closed'));
    assert.deepEqual(
      cleanWatches([
        { code: 'CS101', events: ['opened', 'bogus'] },
        { code: 'CS 101', events: ['closed'] },
        { code: 'CS101', section: key, events: ['added', 'changed', 'closed'] },
        { code: 'CS101', section: key, events: ['added'] },
        { code: 'MATH101', events: [] },
        { code: 5, events: ['opened'] },
        null,
      ]),
      [
        { code: 'CS101', events: ['opened'] },
        { code: 'CS101', section: key, events: ['closed', 'changed'] },
      ],
    );
  });

  test('keeps watches of offered courses, no more than the limit', () => {
    const courses = Array.from({ length: MAX_WATCHED + 5 }, (_, i) => sec(`C${i}`, '1', 'closed'));
    assert.deepEqual(keepWatches(['C1', 'GONE', 'C2'], courses).map((w) => w.code), ['C1', 'C2']);
    assert.equal(keepWatches(courses.map((c) => c.code), courses).length, MAX_WATCHED);
  });
});

describe('the page the watch reads', () => {
  const source = { campus: '1', degree: '1', collegeId: '35', major: 'علوم الحاسب', term: '482', majorLabel: 'الحاسب · علوم الحاسب', termLabel: 'الفصل الثاني 1448' };

  test('its key names the major and the term, not the labels', () => {
    assert.equal(sourceKey(source), '1|1|35|علوم الحاسب|482');
    assert.notEqual(sourceKey(source), sourceKey({ ...source, term: '481' }));
    const relabeled = { ...source, majorLabel: 'غيره' };
    assert.equal(sourceKey(source), sourceKey(relabeled));
  });

  test('checked as saved or sent: the latest term and an empty college are fine; anything else is refused', () => {
    assert.deepEqual(cleanSource(source), source);
    assert.deepEqual(cleanSource({ ...source, term: '', collegeId: '', termLabel: '' }), { campus: '1', degree: '1', collegeId: '', major: 'علوم الحاسب', term: '', majorLabel: 'الحاسب · علوم الحاسب' });
    assert.equal(cleanSource({ ...source, major: '' }), null);
    assert.equal(cleanSource({ ...source, campus: 7 }), null);
    assert.equal(cleanSource({ ...source, major: 'x'.repeat(201) }), null);
    assert.equal(cleanSource(null), null);
    assert.equal(cleanSource('1|1'), null);
  });
});

describe('watches made on the watch page', () => {
  test('keep the course name (for the page), within reason', () => {
    const [a, b] = cleanWatches([
      { code: 'CS 214', name: ' تراكيب البيانات ', events: ['opened'] },
      { code: 'IC 103', name: 'x'.repeat(121), events: ['opened'] },
    ]);
    assert.equal(a.name, 'تراكيب البيانات');
    assert.equal(b.name, undefined);
  });
});
