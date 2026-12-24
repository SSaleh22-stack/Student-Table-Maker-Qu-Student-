import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { loadPlanVersions, mergeQuVersions, plansToShow, trackLabel, type PlanVersion } from '../../src/lib/portal/planVersions.ts';
import { ELECTIVES, readPlanRows, readWebsiteTracks, type PlanCourse, type StuGateEdition, type WebsiteTrack } from '../../src/lib/portal/plans.ts';
import { PLAN_UNIVERSITIES, QU_ID, universityById } from '../../src/lib/portal/universities.ts';
import { cleanStudyPlan, opensAfter, planLevels, searchLevels, shownVersion } from '../../src/lib/studyPlan.ts';

const course = (code: string, level = 'المستوى الأول', more: object = {}): PlanCourse => ({ code, name: code, hours: '3', level, ...more });
const track = (name: string, version: string, courses = [course('CS101')]): WebsiteTrack => ({ name, version, total: 128, required: 110, elective: 18, courses });
const edition = (n: number, collegeId: string, more: Partial<StuGateEdition> = {}): StuGateEdition => ({
  edition: n,
  collegeId,
  college: `كلية ${collegeId}`,
  from: 'الفصل الأول 1441',
  hours: 152,
  courses: [course('IC101')],
  ...more,
});

/* Trimmed from the History program page (December 2026). */
const cell = (label: string, text: string) => `<td data-label="${label}">${text}</td>`;
const line = (c: string[]) =>
  `<tr>${['الرمز', 'الاسم', 'الساعات', 'نظري', 'عملي', 'المتطلب', 'التصنيف'].map((l, i) => cell(l, c[i])).join('')}</tr>`;
const levelHtml = (title: string, rows: string) =>
  `<details class="accordion"><summary><span class="accordion-title-text">${title}</span></summary><table class="course-table"><tbody>${rows}</tbody></table></details>`;
const pageHtml = `<div class="track-info"><strong>اسم البرنامج:</strong> التاريخ<br><strong>الرمز:</strong> 2HIST<br><strong>رقم الإصدار:</strong> 371<br><strong>إجمالي الساعات:</strong> 128<br><strong>إجباري:</strong> 110<br><strong>اختياري:</strong> 18</div>
${levelHtml('المستوى الأول', line(['HIST121', 'السيرة النبوية (1)', '2', '2', '0', '', 'متطلبات جامعة']))}
${levelHtml('المستوى الثاني', line(['HIST122', 'السيرة النبوية (2)', '2', '2', '0', 'HIST121', 'متطلبات تخصص']) + line(['COE 121', 'التصميم المنطقي', '3', '2', '2', 'COE 122، CSC111', '']))}
<h4>المقررات الاختيارية</h4><table class="course-table"><tbody>${line(['HIST 471', 'موضوعات', '2', '2', '0', '', ''])}</tbody></table>`;

describe('the program page, in full', () => {
  test('version, hours, theory and lab, prerequisites', () => {
    const [t] = readWebsiteTracks(pageHtml);
    assert.deepEqual([t.version, t.total, t.required, t.elective], ['371', 128, 110, 18]);
    assert.deepEqual(
      t.courses.map((c) => [c.code, c.theory, c.lab, c.requires]),
      [
        ['HIST121', '2', '0', undefined],
        ['HIST122', '2', '0', ['HIST121']],
        ['COE121', '2', '2', ['COE122', 'CSC111']],
        ['HIST471', '2', '0', undefined],
      ],
    );
  });

  test('stu-gate rows give the first term and the hours', () => {
    const html = `<table id="gpSrc"><tbody><tr><td><span class="d">بكالوريوس</span></td><td><span class="s">الفصل الأول 1441</span></td><td><span class="h">152</span></td><td><a onclick="mojarra.jsfcljs(document.getElementById('main'),{'gpSrc:0:a':'gpSrc:0:a'},'')"><input type="hidden" name="gpSrc:0:b" value="411" /></a></td></tr></tbody></table>`;
    const [r] = readPlanRows(html);
    assert.deepEqual([r.edition, r.from, r.hours], [411, 'الفصل الأول 1441', 152]);
  });
});

describe('QU’s two sources in one list', () => {
  const ids = (v: PlanVersion[]) => v.map((x) => `${x.source} ${x.number}`);

  test('the same version is shown once, with the website’s courses', () => {
    const v = mergeQuVersions([track('الشريعة', '411')], [edition(411, 'old')], { major: 'الشريعة', collegeId: 'old' });
    assert.deepEqual(ids(v), ['website 411']);
    assert.equal(v[0].from, 'الفصل الأول 1441');
    assert.equal(v[0].prerequisites, true);
  });

  test('the picked college’s version first, another college’s last', () => {
    const editions = [edition(441, 'new')];
    assert.deepEqual(ids(mergeQuVersions([track('التاريخ', '371')], editions, { major: 'التاريخ', collegeId: 'new' })), ['stu-gate 441', 'website 371']);
    const old = mergeQuVersions([track('التاريخ', '371')], editions, { major: 'التاريخ', collegeId: 'old' });
    assert.deepEqual(ids(old), ['website 371', 'stu-gate 441']);
    assert.equal(old[1].prerequisites, false);
    assert.equal(old[1].college, 'كلية new');
  });

  test('tracks: the named one only, else each on its own', () => {
    const tracks = [track('هندسة كهربائية – مسار هندسة القوى الكهربائية', '341'), track('هندسة كهربائية – مسار هندسة الإلكترونيات والاتصالات', '341')];
    const one = mergeQuVersions(tracks, [], { major: 'هندسة كهربائية - مسار هندسة القوى الكهربائية', collegeId: '' });
    assert.deepEqual(one.map((v) => v.track), [undefined]);
    const both = mergeQuVersions(tracks, [], { major: 'هندسة كهربائية', collegeId: '' });
    assert.deepEqual(both.map((v) => v.track), ['مسار هندسة القوى الكهربائية', 'مسار هندسة الإلكترونيات والاتصالات']);
    assert.equal(new Set(both.map((v) => v.id)).size, 2);
    assert.equal(shownVersion({ versions: both, versionId: null }), null);
    assert.equal(shownVersion({ versions: both, versionId: both[1].id }), both[1]);
  });

  test('stu-gate’s electives, listed in its first level, are told apart by the website’s', () => {
    const website = track('التاريخ', '371', [course('HIST121', 'المستوى الأول', { requires: ['IC101'], theory: '3' }), course('HIST471', ELECTIVES), course('HIST472', ELECTIVES)]);
    const listed = edition(441, 'new', { hours: 6, courses: [course('HIST121'), course('HIST471'), course('HIST472')] });
    const [v] = mergeQuVersions([website], [listed], { major: 'التاريخ', collegeId: 'new' });
    assert.deepEqual(v.courses.map((c) => c.level), ['المستوى الأول', ELECTIVES, ELECTIVES]);
    assert.deepEqual([v.total, v.required, v.elective, v.mixedElectives], [6, 3, 3, undefined]);
    // The same courses as the website's, so what it says about them holds.
    assert.equal(v.prerequisites, true);
    assert.deepEqual([v.courses[0].requires, v.courses[0].theory], [['IC101'], '3']);
  });

  test('without a website page the electives stay mixed in, and the levels say no hours', () => {
    const [v] = mergeQuVersions([], [edition(301, 'a', { hours: 6, courses: [course('Q101'), course('Q102'), course('Q103')] })], { major: 'القراءات', collegeId: 'a' });
    assert.equal(v.mixedElectives, true);
    assert.equal(v.prerequisites, false);
    assert.deepEqual(planLevels(v).map((l) => l.hours), [null]);
  });

  test('a course the website doesn’t have: nothing is said about prerequisites', () => {
    const [v] = mergeQuVersions([track('التاريخ', '371')], [edition(441, 'new', { courses: [course('CS101'), course('X999')] })], { major: 'التاريخ', collegeId: 'new' });
    assert.equal(v.prerequisites, false);
  });

  test('one plan for a major with two versions: the one of the student’s college', () => {
    const tracks = [track('التاريخ', '371')];
    const plan = (collegeId: string) => plansToShow(mergeQuVersions(tracks, [edition(441, 'new')], { major: 'التاريخ', collegeId })).map((v) => v.number);
    assert.deepEqual(plan('new'), ['441']);
    assert.deepEqual(plan('old'), ['371']);
    assert.deepEqual(plansToShow([]), []);
  });

  test('tracks: each is kept, without stu-gate’s part before them', () => {
    const tracks = [track('هندسة كهربائية – مسار القوى', '341'), track('هندسة كهربائية – مسار الإلكترونيات', '341')];
    const plans = (hours: number) => plansToShow(mergeQuVersions(tracks, [edition(441, 'e', { hours })], { major: 'هندسة كهربائية', collegeId: 'e' })).map((v) => v.track ?? v.number);
    assert.deepEqual(plans(104), ['مسار القوى', 'مسار الإلكترونيات']);
    // A whole plan there is the major's own.
    assert.deepEqual(plans(139), ['441']);
  });

  test('a track’s label', () => {
    assert.equal(trackLabel('مسار – علم الاجتماع'), 'علم الاجتماع');
    assert.equal(trackLabel('اللغة الإنجليزية والأدب'), 'اللغة الإنجليزية والأدب');
  });

  test('no internet is a failure, not a missing plan', async () => {
    const down = (() => Promise.reject(new TypeError('Network request failed'))) as unknown as typeof fetch;
    await assert.rejects(
      loadPlanVersions(universityById(QU_ID)!, { campus: '1', degree: '1', collegeId: '1', major: 'التاريخ' }, { degreeLabel: 'بكالوريوس', collegeName: '' }, down),
      (e: { kind?: string }) => e.kind === 'network',
    );
  });
});

describe('what the page shows', () => {
  const courses = [
    course('CS471', ELECTIVES),
    course('CS182', 'المستوى الثاني', { name: 'برمجة الحاسب (3)', requires: ['CS181'], hours: '4' }),
    course('CS181', 'المستوى الأول', { name: 'برمجة الحاسب (2)' }),
    course('IC101', 'المستوى الأول', { name: 'المدخل إلى الثقافة الإسلامية', hours: undefined }),
  ];

  test('levels in order with their hours; the electives last, without a total', () => {
    assert.deepEqual(
      planLevels({ courses }).map((l) => [l.level, l.courses.length, l.hours]),
      [
        ['المستوى الأول', 2, 3],
        ['المستوى الثاني', 1, 4],
        [ELECTIVES, 1, null],
      ],
    );
  });

  test('search by code, with or without its space, and by name in any spelling', () => {
    const found = (q: string) => searchLevels(planLevels({ courses }), q).flatMap((l) => l.courses.map((c) => c.code));
    assert.deepEqual(found('cs 18'), ['CS181', 'CS182']);
    assert.deepEqual(found('الثقافه الاسلاميه'), ['IC101']);
    assert.deepEqual(found('لا شيء'), []);
    assert.equal(found('  ').length, 4);
  });

  test('what a course opens', () => {
    assert.deepEqual(opensAfter(courses, 'CS181').map((c) => c.code), ['CS182']);
    assert.deepEqual(opensAfter(courses, 'IC101'), []);
  });

});

describe('the plan kept on the phone', () => {
  const versions = mergeQuVersions([track('التاريخ', '371')], [], { major: 'التاريخ', collegeId: '2' });
  const saved = { uni: QU_ID, campus: '1', degree: '1', collegeId: '2', major: 'التاريخ', versions, versionId: versions[0].id, savedAt: 5 };

  test('comes back as it was saved', () => {
    const p = cleanStudyPlan(JSON.parse(JSON.stringify(saved)))!;
    assert.equal(p.versions[0].courses[0].code, 'CS101');
    assert.equal(p.majorLabel, 'التاريخ');
    assert.equal(shownVersion(p)?.id, versions[0].id);
  });

  test('anything else is dropped', () => {
    for (const bad of [null, 'x', {}, { ...saved, uni: 'gone' }, { ...saved, versions: [] }, { ...saved, versions: [{ id: 'a', courses: [{}] }] }]) {
      assert.equal(cleanStudyPlan(bad), null);
    }
  });

  test('a plan that changed after a new read is shown, whatever was chosen before', () => {
    assert.equal(shownVersion({ versions, versionId: 'website:999::' }), versions[0]);
  });

  test('two versions kept by an earlier build become one', () => {
    const two = mergeQuVersions([track('التاريخ', '371')], [edition(441, 'new')], { major: 'التاريخ', collegeId: 'new' });
    const p = cleanStudyPlan({ ...saved, versions: two, versionId: two[1].id })!;
    assert.deepEqual([p.versions.length, shownVersion(p)?.number], [1, '441']);
  });
});

test('the universities offered are ones whose plans can be read', () => {
  assert.deepEqual(PLAN_UNIVERSITIES.map((u) => u.id).sort(), ['fayha', 'iu', 'psu', 'qu']);
});
