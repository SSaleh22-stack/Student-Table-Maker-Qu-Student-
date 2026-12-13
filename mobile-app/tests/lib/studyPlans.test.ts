import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  ELECTIVES,
  findProgram,
  levelOrder,
  normalizeName,
  pickTrack,
  planCode,
  readPlanRows,
  readStuGatePlan,
  readWebsitePlan,
  type Program,
} from '../../src/lib/portal/plans.ts';

const row = (code: string, name: string, hours: string) =>
  `<tr><td data-label="الرمز">${code}</td><td data-label="الاسم">${name}</td><td data-label="الساعات">${hours}</td><td data-label="نظري">2</td><td data-label="عملي">0</td><td data-label="المتطلب"></td><td data-label="التصنيف">متطلبات تخصص</td></tr>`;
const level = (title: string, rows: string) =>
  `<details class="accordion"><summary><span class="accordion-title-text">${title}</span><span class="accordion-icon"><svg></svg></span></summary><div style="padding: 10px 0;"><table class="course-table"><thead><tr><th>الرمز</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
const electives = (rows: string) => `<h4 style="margin-top:30px;">المقررات الاختيارية</h4><table class="course-table"><thead><tr><th>الرمز</th></tr></thead><tbody>${rows}</tbody></table>`;
const track = (name: string, body: string) =>
  `<details class="accordion"><summary><span class="accordion-title-text"><strong>${name}</strong></span></summary><div style="padding:15px;"><div class="track-info"><strong>اسم البرنامج:</strong> هندسة كهربائية<br><strong>اسم المسار:</strong> ${name}<br><strong>الرمز:</strong> 48EE</div><div class="accordion"><h4>المقررات الإجبارية</h4>${body}</div></div></details>`;

describe('the college website plan', () => {
  test('levels and electives, codes without spaces', () => {
    const html = `<h4>المسارات</h4><ul><li>x</li></ul><h4>الفرص الوظيفية</h4>
      ${level('المستوى الخامس', row('CS  211', 'مفاهيم الخوارزميات', '3') + row('IC  102', 'الإسلام وبناء المجتمع', '2'))}
      ${level('المستوى  السادس', row('CS  214', 'تراكيب البيانات', '3'))}
      ${electives(row('CS  471', 'موضوعات مختارة', '3'))}`;
    const tracks = readWebsitePlan(html);
    assert.equal(tracks.length, 1);
    assert.deepEqual(tracks[0].courses, [
      { code: 'CS211', name: 'مفاهيم الخوارزميات', hours: '3', level: 'المستوى الخامس' },
      { code: 'IC102', name: 'الإسلام وبناء المجتمع', hours: '2', level: 'المستوى الخامس' },
      { code: 'CS214', name: 'تراكيب البيانات', hours: '3', level: 'المستوى السادس' },
      { code: 'CS471', name: 'موضوعات مختارة', hours: '3', level: ELECTIVES },
    ]);
  });

  test('tracks: the one the major names, else all of them once', () => {
    const html =
      track('هندسة كهربائية &#8211; مسار هندسة القوى الكهربائية', level('المستوى الأول', row('EE 201', 'دوائر', '3') + row('MATH106', 'تفاضل', '3'))) +
      track('هندسة كهربائية &#8211; مسار هندسة الإلكترونيات والاتصالات', level('المستوى الأول', row('EE 251', 'إلكترونيات', '3') + row('MATH106', 'تفاضل', '3')));
    const tracks = readWebsitePlan(html);
    assert.deepEqual(tracks.map((t) => t.name), ['هندسة كهربائية – مسار هندسة القوى الكهربائية', 'هندسة كهربائية – مسار هندسة الإلكترونيات والاتصالات']);
    assert.deepEqual(pickTrack(tracks, 'هندسة كهربائية - مسار هندسة القوى الكهربائية').map((c) => c.code), ['EE201', 'MATH106']);
    assert.deepEqual(pickTrack(tracks, 'هندسة كهربائية').map((c) => c.code), ['EE201', 'MATH106', 'EE251']);
  });

  test('a page without a plan', () => {
    assert.deepEqual(readWebsitePlan('<h4>الفرص الوظيفية</h4><p>…</p>'), []);
  });
});

describe('matching a stu-gate major to a website program', () => {
  const programs: Program[] = [
    { title: 'بكالوريوس علوم الحاسب', link: 'https://www.qu.edu.sa/colleges/coc/programs/bachelor-of-science-in-computer-science/', degree: 'بكالوريوس' },
    { title: 'بكالوريوس العلوم في الفيزياء', link: 'https://www.qu.edu.sa/colleges/cos/programs/bachelor-of-science-in-physics/', degree: 'بكالوريوس' },
    { title: 'بكالوريوس علوم الرياضة والنشاط البدني', link: 'https://www.qu.edu.sa/colleges/coe/programs/sports/', degree: 'بكالوريوس' },
    { title: 'بكالوريوس العلوم في الهندسة الكهربائية', link: 'https://www.qu.edu.sa/colleges/qec/programs/bachelor-of-electrical-engineering/', degree: 'بكالوريوس' },
    { title: 'ماجستير علوم الحاسب', link: 'https://www.qu.edu.sa/colleges/coc/programs/master-cs/', degree: 'ماجستير' },
  ];
  test('by name, by track, by alias, by degree', () => {
    assert.equal(findProgram(programs, 'علوم الحاسب', 'بكالوريوس')?.link, programs[0].link);
    assert.equal(findProgram(programs, 'فيزياء', 'بكالوريوس')?.link, programs[1].link);
    assert.equal(findProgram(programs, 'علوم الرياضة والنشاط البدني - مسار النشاط البدني', 'بكالوريوس')?.link, programs[2].link);
    assert.equal(findProgram(programs, 'هندسة كهربائية - مسار هندسة القوى الكهربائية', 'بكالوريوس')?.link, programs[3].link);
    assert.equal(findProgram(programs, 'علوم الحاسب', 'ماجستير')?.link, programs[4].link);
    assert.equal(findProgram(programs, 'حاسب - غير محدد', 'بكالوريوس'), null);
  });
  test('spelling normalized', () => {
    assert.equal(normalizeName('الإحصاء  والإكتوارية – مسار'), 'الاحصاء والاكتواريه - مسار');
  });
});

describe('stu-gate plan pages', () => {
  const list = `<table id="gpSrc"><tbody>
<tr><td><span class="d">بكالوريوس</span></td><td><a href="#" onclick="mojarra.jsfcljs(document.getElementById('main'),{'gpSrc:0:j_id_id51':'gpSrc:0:j_id_id51'},'');return false" class="gpLink">
<input type="hidden" name="gpSrc:0:j_id_id52" value="1" /><input type="hidden" name="gpSrc:0:j_id_id53" value="411" /></a></td></tr>
<tr><td><span class="d">بكالوريوس</span></td><td><a href="#" onclick="mojarra.jsfcljs(document.getElementById('main'),{'gpSrc:1:j_id_id51':'gpSrc:1:j_id_id51'},'');return false" class="gpLink">
<input type="hidden" name="gpSrc:1:j_id_id52" value="1" /><input type="hidden" name="gpSrc:1:j_id_id53" value="461" /></a></td></tr>
</tbody></table>`;

  test('plan rows: the link to post and the edition', () => {
    const rows = readPlanRows(list);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].link, 'gpSrc:1:j_id_id51');
    assert.equal(rows[1].edition, 461);
    assert.equal(rows[0].fields['gpSrc:1:j_id_id53'], '461');
    assert.deepEqual(readPlanRows('<table id="gpSrc"><tbody><tr><td><span class="d">---</span></td></tr></tbody></table>'), []);
  });

  test('plan details: one course per code, activity out of the name, hours from any row', () => {
    const html = `<div id="gpSrc">
<div class="gpR"><span class="c">IC  101</span><span class="n">المدخل إلى الثقافة الإسلامية(نظري)</span><span class="h">2</span><span class="l">المستوى الأول</span></div>
<div class="gpR"><span class="c">STAT1001</span><span class="n">مقدمة في الأحصاء(عملي)</span><span class="h">-</span><span class="l">المستوى الأول</span></div>
<div class="gpR"><span class="c">STAT1001</span><span class="n">مقدمة في الأحصاء(نظري)</span><span class="h">3</span><span class="l">المستوى الأول</span></div>
<div class="gpR"><span class="c">ARAB103</span><span class="n">التحرير العربي(نظري)</span><span class="h">2</span><span class="l">المستوى الثاني</span></div></div>`;
    assert.deepEqual(readStuGatePlan(html), [
      { code: 'IC101', name: 'المدخل إلى الثقافة الإسلامية', hours: '2', level: 'المستوى الأول' },
      { code: 'STAT1001', name: 'مقدمة في الأحصاء', hours: '3', level: 'المستوى الأول' },
      { code: 'ARAB103', name: 'التحرير العربي', hours: '2', level: 'المستوى الثاني' },
    ]);
  });
});

test('levels sort by their number', () => {
  assert.equal(levelOrder('المستوى الأول'), 1);
  assert.equal(levelOrder('المستوى  التاسع'), 9);
  assert.equal(levelOrder('المستوى الثاني عشر'), 12);
  assert.equal(levelOrder('المستوى 7'), 7);
  assert.equal(levelOrder(ELECTIVES), 99);
  assert.equal(planCode(' cs  211 '), 'CS211');
});
