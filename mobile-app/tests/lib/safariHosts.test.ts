import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import {
  importsTimetable,
  offeredCoursesUrl,
  portalHostOf,
  universityAtHost,
  universityDomainOf,
  UNIVERSITIES,
  universityById,
} from '../../src/lib/portal/universities.ts';
import { hostsInManifest } from '../../src/lib/portal/extensionHosts.ts';

const asset = (name: string) => readFileSync(new URL(`../../targets/safari/assets/${name}`, import.meta.url), 'utf8');
const hosts = UNIVERSITIES.map(portalHostOf);
/**
 * The portals the Safari extension reads: not Al Baha's, whose registered timetable is imported in
 * the app only (the student's choice of ways, 17 December 2026).
 */
const SAFARI_UNIVERSITIES = UNIVERSITIES.filter((u) => !importsTimetable(u));
const safariHosts = SAFARI_UNIVERSITIES.map(portalHostOf);

describe('the portals of the sign-in import', () => {
  test('host, domain and courses page of a portal', () => {
    const ksu = universityById('ksu')!;
    assert.equal(portalHostOf(ksu), 'edugate.ksu.edu.sa');
    assert.equal(universityDomainOf(ksu), 'ksu.edu.sa');
    assert.equal(offeredCoursesUrl(ksu), 'https://edugate.ksu.edu.sa/ksu/ui/student/offeredCourses/index/offeredCoursesIndex.faces');
    assert.equal(
      offeredCoursesUrl(universityById('qu')!),
      'https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
    );
    assert.equal(universityDomainOf(universityById('psau')!), 'psau.edu.sa');
  });

  test('finds a university by its portal host only', () => {
    assert.equal(universityAtHost('EDUGATE.KSU.EDU.SA')?.id, 'ksu');
    assert.equal(universityAtHost('stu-gate.qu.edu.sa')?.id, 'qu');
    assert.equal(universityAtHost('ksu.edu.sa'), undefined);
    assert.equal(universityAtHost('edugate.ksu.edu.sa.evil.example'), undefined);
  });

  test('every portal is a distinct host under .edu.sa', () => {
    assert.equal(new Set(hosts).size, hosts.length);
    for (const h of hosts) assert.match(h, /^[a-z0-9.-]+\.edu\.sa$/);
  });
});

describe('the Safari extension lists every portal but Al Baha’s (keep in step with universities.ts)', () => {
  const manifest = JSON.parse(asset('manifest.json')) as {
    content_scripts: { matches: string[] }[];
    host_permissions: string[];
  };
  const patterns = safariHosts.map((h) => `*://${h}/*`).sort();

  test('manifest: content script and host permissions', () => {
    assert.deepEqual([...manifest.content_scripts[0].matches].sort(), patterns);
    assert.deepEqual([...manifest.host_permissions].sort(), patterns);
  });

  test('background.js takes courses from those hosts only', () => {
    const listed = [...asset('background.js').matchAll(/^ {2}'([a-z0-9.-]+)',$/gm)].map((m) => m[1]);
    assert.deepEqual(listed.sort(), [...safariHosts].sort());
  });

  test('popup.js opens each portal’s courses page, QU’s first', () => {
    const pages = [...asset('popup.js').matchAll(/^ {2}'([a-z0-9.-]+)': '([^']+)',$/gm)].map((m) => [m[1], m[2]]);
    assert.deepEqual(
      pages,
      SAFARI_UNIVERSITIES.map((u) => [portalHostOf(u), offeredCoursesUrl(u)]),
    );
  });
});

describe('reading the installed extension’s portals (lib/portal/safariSupport.ts)', () => {
  test('this build’s extension: every portal', () => {
    assert.deepEqual(hostsInManifest(asset('manifest.json')).sort(), [...safariHosts].sort());
  });

  test('the extension in builds before it: QU’s stu-gate only', () => {
    const older = JSON.stringify({
      content_scripts: [{ js: ['content.js'], matches: ['https://stu-gate.qu.edu.sa/*'], run_at: 'document_idle' }],
      host_permissions: ['https://stu-gate.qu.edu.sa/*'],
    });
    assert.deepEqual(hostsInManifest(older), ['stu-gate.qu.edu.sa']);
  });

  test('nothing from a file that isn’t a manifest', () => {
    assert.deepEqual(hostsInManifest('not json'), []);
    assert.deepEqual(hostsInManifest('null'), []);
    assert.deepEqual(hostsInManifest('{"content_scripts":[{"matches":["<all_urls>"]}]}'), []);
  });
});
