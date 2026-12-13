import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { BACKUP_URL, isFresh, loadBackupCourses, loadBackupDirectory, MAX_AGE_MS } from '../../src/lib/portal/backup.ts';

const DAY = 24 * 3600_000;
const pick = { campus: '1', degree: '1', collegeId: '35', major: 'علوم الحاسب', term: '482' };
const section = { id: 'CS211-1-0', code: 'CS211', name: 'مفاهيم الخوارزميات', section: '1', days: ['Sun'], startTime: '08:00', endTime: '09:40' };

/** A fake server: answers with `body` (status 200 unless given) and records the URLs asked for. */
function server(body: unknown, status = 200) {
  const urls: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    urls.push(url);
    assert.equal(init?.credentials, 'omit');
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { fetchImpl, urls };
}

describe('the server backup', () => {
  test('a copy is fresh for 14 days', () => {
    const now = Date.now();
    assert.equal(isFresh(now - 3 * DAY, now), true);
    assert.equal(isFresh(now - MAX_AGE_MS - 1000, now), false);
    assert.equal(isFresh('yesterday', now), false);
    assert.equal(isFresh(now + 2 * DAY, now), false);
  });

  test('courses: asks for the major and term, checks the answer', async () => {
    const savedAt = Date.now() - 3 * DAY;
    const s = server({ ok: true, savedAt, terms: [{ value: '482', label: 'الفصل الثاني 1448' }], term: '482', courses: [section, { bad: true }], plan: { source: 'website', courses: [] } });
    const copy = await loadBackupCourses(pick, s.fetchImpl);
    assert.ok(copy);
    assert.equal(copy.savedAt, savedAt);
    assert.equal(copy.term, '482');
    assert.deepEqual(copy.courses, [section]);
    assert.equal(copy.plan?.source, 'website');
    const url = new URL(s.urls[0]);
    assert.equal(url.origin + url.pathname, `${BACKUP_URL}/v1/backup/courses`);
    assert.equal(url.searchParams.get('major'), 'علوم الحاسب');
    assert.equal(url.searchParams.get('college'), '35');
  });

  test('courses: none, too old, server down, empty', async () => {
    assert.equal(await loadBackupCourses(pick, server({ ok: false, error: 'none' }, 404).fetchImpl), null);
    const old = { ok: true, savedAt: Date.now() - 15 * DAY, terms: [], term: '482', courses: [section] };
    assert.equal(await loadBackupCourses(pick, server(old).fetchImpl), null);
    const down = (async () => {
      throw new TypeError('Network request failed');
    }) as typeof fetch;
    assert.equal(await loadBackupCourses(pick, down), null);
    assert.equal(await loadBackupCourses(pick, server({ ok: true, savedAt: Date.now(), terms: [], term: '482', courses: [] }).fetchImpl), null);
  });

  test('directory: lists and majors', async () => {
    const savedAt = Date.now() - DAY;
    const majors = { '1|1': { colleges: [{ id: '35', name: 'الحاسب' }], majors: [{ index: '31', name: 'علوم الحاسب', collegeId: '35' }] } };
    const dir = await loadBackupDirectory(
      server({ ok: true, savedAt, campuses: [{ value: '1', label: 'مقر الجامعة الرئيس طلاب' }], degrees: [{ value: '1', label: 'بكالوريوس' }], majors }).fetchImpl,
    );
    assert.ok(dir);
    assert.equal(dir.majors['1|1'].majors[0].name, 'علوم الحاسب');
    assert.equal(await loadBackupDirectory(server({ ok: true, savedAt, campuses: [], degrees: [] }).fetchImpl), null);
  });
});
