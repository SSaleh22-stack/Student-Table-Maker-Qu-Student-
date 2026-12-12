import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  columnsOf,
  decodeWindows1256,
  fieldsOf,
  FIXED_TERM,
  indexFields,
  levelName,
  loadClassicCourses,
  loadClassicLists,
  loadClassicMajors,
  loadClassicPlan,
  newestParts,
  optionsOf,
  parseExamDate,
  readClassicSections,
  readMajorsTree,
  readPlanCourses,
  readPlanParts,
  readSectionDetails,
  readTree,
  searchLinkOf,
  termLabelOf,
  withoutCode,
} from '../../src/lib/portal/edugate.ts';
import { GuestError, parseSlots, withSessionId } from '../../src/lib/portal/guest.ts';
import { loadLists } from '../../src/lib/portal/offered.ts';
import { ELECTIVES, levelOrder } from '../../src/lib/portal/plans.ts';
import { examKeyOf, isDatedExam } from '../../src/lib/sectionTimes.ts';
import type { Course } from '../../src/lib/types.ts';

/* Fixtures trimmed from the portals' public pages (December 2026). */

const page = (form: string, { head = '', ctx = 'ksu' } = {}) => `<html><head>${head}</head><body>
<form id="headerForm" name="headerForm" method="post" action="/${ctx}/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces"><input type="hidden" name="javax.faces.ViewState" id="j_id_id0:javax.faces.ViewState:0" value="0:0" /></form>
<form id="menuForm" name="menuForm" method="post" action="/${ctx}/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces"><input type="hidden" name="javax.faces.ViewState" id="j_id_id0:javax.faces.ViewState:1" value="0:1" /></form>
${form}
</body></html>`;

/** KSU's tree page: the index field is "myForm:indexs", departments between colleges and majors. */
const ksuSetIndex = `<script type="text/javascript">
    function setIndex(index) {
        document.getElementById("myForm:indexs").value = index;
        document.getElementById("myForm:commandLink").onclick();
    }
</script>`;
const ksuTree = (vs = '1:2') =>
  page(
    `<form id="myForm" name="myForm" method="post" action="/ksu/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces" enctype="application/x-www-form-urlencoded">
<input type="hidden" name="myForm" value="myForm" />
<input id="myForm:indexs" type="hidden" name="myForm:indexs" />
<span class="fontText">المقر</span><select id="myForm:select2" name="myForm:select2" size="1" title="المقر" onchange="submit();">	<option value="1" selected="selected">الرياض- طلاب</option>
	<option value="11">الرياض- طالبات</option>
</select><span class="fontText">الدرجة العلمية</span><select id="myForm:select1" name="myForm:select1" size="1" title="الدرجة العلمية" onchange="submit();">	<option value="6">المشارك</option>
	<option value="4" selected="selected">البكالوريوس</option>
</select>
    <script type="text/javascript">
        tree = new dTree('tree', 'Ar');
        tree.add(0, -1, 'المقررات المطروحة');
        tree.add(12, 0, 'إدارة الأعمال', '');
        tree.add(109, 0, 'علوم الحاسب والمعلومات', '');
        tree.add(114, 12, 'التسويق', '');
        tree.add(179, 114, 'MRKN-التسويق', "javascript:setIndex('0_0_0');");
        tree.add(115, 12, 'المالية', '');
        tree.add(180, 115, 'IMNN-المالية', "javascript:setIndex('0_1_0');");
        tree.add(181, 115, 'IMN1-مسار المالية العام', "javascript:setIndex('0_1_1');");
        tree.add(200, 109, 'علوم الحاسب', '');
        tree.add(301, 200, 'CSN-علوم الحاسب', "javascript:setIndex('1_0_0');");
        document.write(tree);
    </script>
<a id="myForm:commandLink" href="#" onclick="mojarra.jsfcljs(document.getElementById('myForm'),{'myForm:commandLink':'myForm:commandLink'},'');return false"></a>
<input type="hidden" name="javax.faces.ViewState" id="j_id_id0:javax.faces.ViewState:2" value="${vs}" autocomplete="off" />
</form>`,
    { head: ksuSetIndex },
  );

/** Tabuk's tree: two levels, numeric indexes in single quotes, no option marked. */
const utTree = page(
  `<form id="myForm" name="myForm" method="post" action="/ut/ui/guest/timetable/index/scheduleTreeCoursesIndex.faces;jsessionid=AbC!1!2!7102!-1" enctype="application/x-www-form-urlencoded">
<input id="myForm:index" type="hidden" name="myForm:index" />
<select id="myForm:select2" name="myForm:select2" size="1" onchange="submit();">	<option value="-500" selected="selected">------------------</option>
	<option value="2">تبوك - طلاب</option>
</select>
<select id="myForm:select1" name="myForm:select1" size="1" onchange="submit();">	<option value="2">البكالوريوس</option>
</select>
<script type="text/javascript">
tree.add(0,-1,'المقررات المطروحة');
tree.add(29,0,'كلية الحاسبات وتقنية المعلومات','');
tree.add(31,29,'علوم الحاسب','javascript:setIndex(16);');
tree.add(32,29,'تقنية المعلومات','javascript:setIndex(15);');
</script>
<input type="hidden" name="javax.faces.ViewState" id="j_id_id0:javax.faces.ViewState:2" value="5:6" autocomplete="off" />
</form>`,
  {
    ctx: 'ut',
    head: `<script>function setIndex(index) {
        document.getElementById("myForm:index").value = index;
        document.getElementById("myForm:commandLink").onclick();
    }</script>`,
  },
);

/** KSU's major page after the search: no times in the rows, a campus code each. */
const ksuSections = (vs = '3:4') =>
  page(
    `<form id="myForm" name="myForm" method="post" action="/ksu/ui/guest/timetable/index/scheduleCoursesIndex.faces" enctype="application/x-www-form-urlencoded">
<input type="hidden" name="myForm" value="myForm" />
<span id="regSemester">الفصل الثاني  1448/1449</span>
<span class="fontText">رمز المقرر</span><input id="myForm:courseCodeId" type="text" name="myForm:courseCodeId" value="" title="رمز المقرر" /><span class="fontText">اسم المقرر</span><input id="myForm:courseNameId" type="text" name="myForm:courseNameId" value="" title="اسم المقرر" />
<select id="myForm:tableItem" name="myForm:tableItem" size="1">	<option value="0">الكل</option>
	<option value="1">إنتظام</option>
</select>
<select id="myForm:sectionStatusItem" name="myForm:sectionStatusItem" size="1">	<option value="-1">الكل</option>
	<option value="0">مفتوحة</option>
</select>
<a id="myForm:searchTimeCmd" href="#" onclick="mojarra.jsfcljs(document.getElementById('myForm'),{'myForm:searchTimeCmd':'myForm:searchTimeCmd'},'');return false"></a>
<a href="#" title="رجوع" onclick="mojarra.jsfcljs(document.getElementById('myForm'),{'myForm:j_id_id185':'myForm:j_id_id185'},'');return false" class="backButton"></a>
<table id="myForm:timetable" border="0" cellpadding="1" cellspacing="1" width="100%">
<thead>
<tr>
<th class="HEADING" scope="col">رمز المقرر</th>
<th class="HEADING" scope="col">اسم المقرر</th>
<th class="HEADING" scope="col">الشعبة&nbsp;</th>
<th class="HEADING" scope="col">&nbsp;النشاط&nbsp;</th>
<th class="HEADING" scope="col">&nbsp;الساعات&nbsp;</th>
<th class="HEADING" scope="col">&nbsp;الجنس&nbsp;</th>
<th class="HEADING" scope="col">&nbsp;الحالة&nbsp;</th>
<th class="HEADING" scope="col">التفاصيل</th>
</tr>
</thead>
<tbody>
<tr class="ROW1">
<td>101 عرب</td>
<td>المهارات اللغوية</td>
<td>2033</td>
<td>محاضرة</td>
<td>2</td>
<td>ذكر</td>
<td><span style="color:">مفتوحة</span></td>
<td><a href="" onclick="javascript:showToolTipDilaog(event,'0');return false;">التفاصيل<input id="myForm:timetable:0:campusDet" type="hidden" name="myForm:timetable:0:campusDet" value="1" /></a></td>
</tr>
<tr class="ROW2">
<td>101 عرب</td>
<td>المهارات اللغوية</td>
<td>3234</td>
<td>محاضرة</td>
<td>2</td>
<td>ذكر</td>
<td><span style="color:red">مغلقة</span></td>
<td><a href="" onclick="javascript:showToolTipDilaog(event,'1');return false;">التفاصيل<input id="myForm:timetable:1:campusDet" type="hidden" name="myForm:timetable:1:campusDet" value="1" /></a></td>
</tr>
</tbody>
</table>
<input type="hidden" name="javax.faces.ViewState" id="j_id_id0:javax.faces.ViewState:2" value="${vs}" autocomplete="off" />
</form>`,
    { head: ksuSetIndex },
  );

/** IU's rows: no headers, times and instructor as hidden inputs. */
const iuRows = `<table id="myForm:timetable" class="rowFlow" border="1">
<thead><tr><th class="HEADING" scope="col">
</th><th class="HEADING" scope="col"></th><th class="HEADING" scope="col"></th><th class="HEADING" scope="col"></th><th class="HEADING" scope="col"></th><th class="HEADING" scope="col"></th><th class="HEADING" scope="col"></th><th class="HEADING" scope="col"></th></tr></thead>
<tbody>
<tr class="ROW1">
<td>إنجل 3111</td>
<td>لغة انجليزية (1)</td>
<td>1751</td>
<td>نظري</td>
<td>3</td>
<td>ذكر</td>
<td><span style="color:">مفتوحة</span></td>
<td><a href="" onclick="javascript:showToolTip(event,'0');return false;">التفاصيل<input id="myForm:timetable:0:instructor" type="hidden" name="myForm:timetable:0:instructor" value="لم يحدد من الكلية" /><input id="myForm:timetable:0:section" type="hidden" name="myForm:timetable:0:section" value=" 1 2 3 4 5 @t 01:00 م - 01:50 م @r SCI 104 @n  1 2 3 4 5 @t 02:00 م - 02:50 م @r SCI 104" /></a></td>
</tr>
<tr class="ROW2">
<td>---</td><td>---</td><td>---</td><td>---</td><td></td><td>---</td><td><span style="color:">---</span></td>
<td><a href="" onclick="javascript:showToolTip(event,'');return false;"><input id="myForm:timetable:1:instructor" type="hidden" name="myForm:timetable:1:instructor" value="---" /><input id="myForm:timetable:1:section" type="hidden" name="myForm:timetable:1:section" value="---" /></a></td>
</tr>
</tbody></table>`;

/** PSU's rows: a sequence column, Arabic day letters, the final exam's date. */
const psuRows = `<table id="myForm:timetable" border="0">
<thead><tr><th class="HEADING">رمز المقرر</th><th class="HEADING">اسم المقرر</th><th class="HEADING">الشعبة</th><th class="HEADING">التسلسل</th><th class="HEADING">النشاط</th><th class="HEADING">الساعات</th><th class="HEADING">الجنس</th><th class="HEADING">الحالة</th><th class="HEADING">التفاصيل</th></tr></thead>
<tbody>
<tr class="ROW1">
<td>MATH001</td>
<td>الرياضيات التحضيري-1</td>
<td>1331</td>
<td><span id="myForm:timetable:4:sectionTxt">8</span></td>
<td>محاضرات</td>
<td>4</td>
<td>ذكر</td>
<td><span style="color:red">مغلقة</span></td>
<td><a href="" onclick="javascript:showToolTipDilaog(event,'4');return false;">التفاصيل<input id="myForm:timetable:4:instructor" type="hidden" name="myForm:timetable:4:instructor" value="أ. عمار لاشين" /><input id="myForm:timetable:4:section" type="hidden" name="myForm:timetable:4:section" value=" ح ثن ر @t 10:00 ص - 10:50 ص @r E-142 @n  ثل @t 10:00 ص - 10:50 ص @r ONLINE" /><input id="myForm:timetable:4:finalExamDate" type="hidden" name="myForm:timetable:4:finalExamDate" value="29-04-2027  02:00 م" /></a></td>
</tr>
</tbody></table>`;

/** Al Fayha's rows: English, AM/PM, "Seq." twice (section, then sequence). */
const fayhaRows = `<table id="myForm:timetable" border="0">
<thead><tr><th class="HEADING">Course Code</th><th class="HEADING">Course Name</th><th class="HEADING">Seq.</th><th class="HEADING">Seq.</th><th class="HEADING">Activity</th><th class="HEADING">Credit Hours</th><th class="HEADING">Gender</th><th class="HEADING">Status</th><th class="HEADING">Details</th></tr></thead>
<tbody>
<tr class="ROW1">
<td>PHSC 001</td>
<td>Preparatory Physical Science</td>
<td>16</td>
<td><span id="myForm:timetable:4:sectionTxt">1</span></td>
<td>Lecture</td>
<td>2</td>
<td>Male</td>
<td><span style="color:red">Closed</span></td>
<td><a href="" onclick="javascript:showToolTipDilaog(event,'4');return false;">Details<input id="myForm:timetable:4:instructor" type="hidden" name="myForm:timetable:4:instructor" value="Mr. Mohammed  Karim" /><input id="myForm:timetable:4:section" type="hidden" name="myForm:timetable:4:section" value=" 2 @t 08:00 AM - 08:50 AM @r 2008 @n  1 @t 06:00 PM - 06:50 PM @r 2008" /><input id="myForm:timetable:4:finalExamDate" type="hidden" name="myForm:timetable:4:finalExamDate" value="" /></a></td>
</tr>
</tbody></table>`;

/* ── Reading the pages ── */

describe('the older portals’ pages', () => {
  test('lists: the placeholder option is left out', () => {
    assert.deepEqual(
      optionsOf(utTree, 'myForm:select2').map((o) => o.value),
      ['2'],
    );
    assert.deepEqual(
      optionsOf(ksuTree(), 'myForm:select1').map((o) => o.label),
      ['المشارك', 'البكالوريوس'],
    );
  });

  test('setIndex names the index field and the link it clicks', () => {
    assert.deepEqual(indexFields(ksuTree(), 'myForm'), { index: 'myForm:indexs', link: 'myForm:commandLink' });
    assert.deepEqual(indexFields(utTree, 'myForm'), { index: 'myForm:index', link: 'myForm:commandLink' });
    assert.deepEqual(indexFields('<html></html>', 'myForm'), { index: 'myForm:index', link: 'myForm:commandLink' });
  });

  test('the tree: both quote styles, majors under their college (also through a department)', () => {
    const nodes = readTree(ksuTree());
    assert.equal(nodes.find((n) => n.id === '179')?.index, '0_0_0');
    assert.equal(readTree(utTree).find((n) => n.id === '31')?.index, '16');

    const ksu = readMajorsTree(ksuTree());
    assert.deepEqual(
      ksu.colleges.map((c) => c.name),
      ['إدارة الأعمال', 'علوم الحاسب والمعلومات'],
    );
    assert.deepEqual(
      ksu.majors.map((m) => [m.collegeId, m.index, m.name, m.label]),
      [
        ['12', '0_0_0', 'MRKN-التسويق', 'التسويق'],
        ['12', '0_1_0', 'IMNN-المالية', 'المالية'],
        ['12', '0_1_1', 'IMN1-مسار المالية العام', 'مسار المالية العام'],
        ['109', '1_0_0', 'CSN-علوم الحاسب', 'علوم الحاسب'],
      ],
    );
    const ut = readMajorsTree(utTree);
    assert.deepEqual(
      ut.majors.map((m) => [m.collegeId, m.index, m.name, m.label]),
      [
        ['29', '16', 'علوم الحاسب', undefined],
        ['29', '15', 'تقنية المعلومات', undefined],
      ],
    );
  });

  test('a major name without its code, unless two would read the same', () => {
    assert.equal(withoutCode('CS-1-علوم الحاسب'), 'علوم الحاسب');
    assert.equal(withoutCode('1-3-101-Office Management'), 'Office Management');
    assert.equal(withoutCode('1 -1-103-Civil Engineering'), 'Civil Engineering');
    assert.equal(withoutCode('CSE-Computer Science & Engineering'), 'Computer Science & Engineering');
    assert.equal(withoutCode('علوم الحاسب'), 'علوم الحاسب');
    assert.equal(withoutCode('B.Sc-Nursing'), 'B.Sc-Nursing');
    const twins = readMajorsTree(`tree.add(0,-1,'x');tree.add(1,0,'c','');tree.add(2,1,'A1-المالية','javascript:setIndex(0);');tree.add(3,1,'A2-المالية','javascript:setIndex(1);');`);
    assert.deepEqual(
      twins.majors.map((m) => m.label),
      [undefined, undefined],
    );
  });

  test('the term a portal without a term list names', () => {
    assert.equal(termLabelOf(ksuSections()), 'الفصل الثاني 1448/1449');
    assert.equal(termLabelOf('<span id="headerForm:currentSemester">الفصل الأول 1448/1449هـ</span>'), 'الفصل الأول 1448/1449هـ');
    assert.equal(termLabelOf('<div class="semester">\n  <span>الفصل الأول 48/49</span>\n</div>'), 'الفصل الأول 48/49');
    assert.equal(termLabelOf('<span id="regSemester"></span>'), '');
  });

  test('the search link and the fields a visitor sends', () => {
    const ksu = ksuSections();
    assert.equal(searchLinkOf(ksu), 'myForm:searchTimeCmd');
    assert.equal(
      searchLinkOf(`<input type="text" name="myForm:j_id_id68" value="" /><a href="#" onclick="mojarra.jsfcljs(document.getElementById('myForm'),{'myForm:j_id_id71':'myForm:j_id_id71'},'');return false"><img src="/ut/images/search.gif" /></a>`),
      'myForm:j_id_id71',
    );
    assert.equal(searchLinkOf('<a href="#" onclick="mojarra.jsfcljs(f,{\'b\':\'b\'},\'\')">رجوع</a>'), null);
    assert.deepEqual(fieldsOf(ksu), {
      'myForm:tableItem': '0',
      'myForm:sectionStatusItem': '-1',
      'myForm:courseCodeId': '',
      'myForm:courseNameId': '',
    });
  });

  test('columns: by their headers, else the usual order', () => {
    assert.deepEqual(columnsOf(['Course Code', 'Course Name', 'Seq.', 'Activity(Section)', 'Credit Hours', 'Gender', 'Status', 'Details'], []), [
      'code',
      'name',
      'section',
      'activity',
      'hours',
      'gender',
      'status',
      'details',
    ]);
    assert.deepEqual(columnsOf(['', '', '', '', '', '', '', ''], ['a', 'b', 'c', '<span id="myForm:timetable:0:sectionTxt">1</span>']).slice(0, 5), [
      'code',
      'name',
      'section',
      'seq',
      'activity',
    ]);
  });

  test('KSU: sections without times, with what their details need', () => {
    const rows = readClassicSections(ksuSections(), 'الرياض- طلاب');
    assert.equal(rows.length, 2);
    const [a, b] = rows;
    assert.deepEqual(
      { ...a.course },
      {
        id: '101عرب-2033-0',
        code: '101 عرب',
        name: 'المهارات اللغوية',
        section: '2033',
        campus: 'الرياض- طلاب',
        hours: '2',
        days: [],
        startTime: '',
        endTime: '',
        location: undefined,
        timeSlots: undefined,
        instructor: undefined,
        finalExam: undefined,
        status: 'open',
        classType: 'theoretical',
        activity: 'محاضرة',
        order: 0,
      },
    );
    assert.deepEqual(a.details, { row: '0', campus: '1' });
    assert.equal(b.course.status, 'closed');
    assert.deepEqual(b.details, { row: '1', campus: '1' });
  });

  test('IU: times and instructor in the row, no headers; the template row of "---" is skipped', () => {
    const rows = readClassicSections(iuRows);
    assert.equal(rows.length, 1);
    const c = rows[0].course;
    assert.equal(c.code, 'إنجل 3111');
    assert.equal(c.section, '1751');
    assert.equal(c.instructor, undefined); // «لم يحدد من الكلية»
    assert.deepEqual(c.days, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu']);
    assert.equal(c.startTime, '13:00');
    assert.equal(c.endTime, '13:50');
    assert.equal(c.location, 'SCI 104');
    assert.equal(c.timeSlots?.length, 2);
    assert.equal(rows[0].details, undefined);
  });

  test('PSU: a sequence column, day letters, and the final exam’s date', () => {
    const [{ course: c }] = readClassicSections(psuRows);
    assert.equal(c.section, '1331');
    assert.equal(c.activity, 'محاضرات');
    assert.equal(c.hours, '4');
    assert.equal(c.status, 'closed');
    assert.equal(c.instructor, 'أ. عمار لاشين');
    assert.deepEqual(c.days, ['Sun', 'Mon', 'Tue', 'Wed']);
    assert.deepEqual(c.timeSlots, [
      { days: ['Sun', 'Mon', 'Wed'], startTime: '10:00', endTime: '10:50', location: 'E-142' },
      { days: ['Tue'], startTime: '10:00', endTime: '10:50', location: 'ONLINE' },
    ]);
    assert.deepEqual(c.finalExam, { day: 'Thu', date: '2027-04-29', startTime: '14:00', endTime: '' });
  });

  test('Al Fayha: English headers and AM/PM', () => {
    const [{ course: c }] = readClassicSections(fayhaRows, 'Male Campus');
    assert.equal(c.code, 'PHSC 001');
    assert.equal(c.section, '16');
    assert.equal(c.activity, 'Lecture');
    assert.equal(c.classType, 'theoretical');
    assert.equal(c.hours, '2');
    assert.equal(c.status, 'closed');
    assert.equal(c.instructor, 'Mr. Mohammed Karim');
    assert.deepEqual(
      c.timeSlots?.map((s) => [s.days.join(), s.startTime, s.endTime]),
      [
        ['Mon', '08:00', '08:50'],
        ['Sun', '18:00', '18:50'],
      ],
    );
    assert.equal(c.finalExam, undefined);
  });

  test('time strings: day letters, AM/PM, and a period given only at the end', () => {
    assert.deepEqual(parseSlots(' ح خ @t 08:00 ص - 09:40 ص @r A1'), [{ days: ['Sun', 'Thu'], startTime: '08:00', endTime: '09:40', location: 'A1' }]);
    assert.deepEqual(parseSlots(' 2 @t 12:00 PM - 01:15 PM'), [{ days: ['Mon'], startTime: '12:00', endTime: '13:15', location: undefined }]);
    assert.deepEqual(parseSlots(' 3 @t 10:00 - 11:50 ص'), [{ days: ['Tue'], startTime: '10:00', endTime: '11:50', location: undefined }]);
    assert.deepEqual(parseSlots('---'), []);
  });

  test('exam dates in the portals’ two orders', () => {
    assert.deepEqual(parseExamDate('29-04-2027  02:00 م'), { date: '2027-04-29', startTime: '14:00' });
    assert.deepEqual(parseExamDate('1449-01-09'), { date: '1449-01-09', startTime: '' });
    assert.deepEqual(parseExamDate('5/1/2027 09:30 AM'), { date: '2027-01-05', startTime: '09:30' });
    assert.equal(parseExamDate('---'), null);
  });

  test('KSU’s section details', () => {
    const text = `<table><tr><td>إدارة الأعمال</td></tr></table>#__#لم يحدد من الكلية#__#2#__#01:00 م - 03:00 م#__#1449-01-09#__#3 @t 10:00 ص - 11:50 ص @r 0146 32 G A 085`;
    assert.deepEqual(readSectionDetails(text), {
      instructor: undefined,
      slots: [{ days: ['Tue'], startTime: '10:00', endTime: '11:50', location: '0146 32 G A 085' }],
      exam: { day: 'Mon', date: '1449-01-09', startTime: '13:00', endTime: '15:00' },
    });
    assert.deepEqual(readSectionDetails('x#__#د. سارة#__##__##__##__#'), { instructor: 'د. سارة', slots: [], exam: undefined });
    assert.equal(readSectionDetails('<html>login</html>'), null);
  });

  test('windows-1256 decodes as the standard table', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    assert.equal(decodeWindows1256(bytes), new TextDecoder('windows-1256').decode(bytes));
  });
});

describe('study plans on the older portals', () => {
  const partRow = (i: number, edition: string, hours: string, category: string, kind: string) => `<tr class="ROW${(i % 2) + 1}">
<td>بكالوريوس</td><td>رئيسي</td><td>${edition}</td><td>${hours}</td><td>ساعات</td><td>${category}</td><td>${kind}</td>
<td><script type="text/javascript" src="/psu/javax.faces.resource/jsf.js.faces?ln=javax.faces"></script><a href="#" onclick="mojarra.jsfcljs(document.getElementById('j_id_id68'),{'j_id_id68:j_id_id69:${i}:j_id_id101':'j_id_id68:j_id_id69:${i}:j_id_id101'},'');return false" class="btn"><input type="hidden" name="j_id_id68:j_id_id69:${i}:j_id_id102" value="3" /><input type="hidden" name="j_id_id68:j_id_id69:${i}:j_id_id103" value="${i}" />التفاصيل</a></td>
</tr>`;
  const partsForm = `<form id="j_id_id68" name="j_id_id68" method="post" action="/psu/ui/guest/major_plans/index/plansIndex.faces">
<table>${partRow(0, 'الفصل الدراسي الأول (2012/2013)', '12', 'متطلبات قديمة', 'إجبارية')}${partRow(1, 'الفصل الدراسي الأول (2023/2024)', '30', 'متطلبات التخصص', 'إجبارية')}${partRow(2, 'الفصل الدراسي الأول (2023/2024)', '9', 'متطلبات حرة', 'إختيارية')}</table>
<a href="#" title="رجوع" onclick="mojarra.jsfcljs(document.getElementById('j_id_id68'),{'j_id_id68:j_id_id108':'j_id_id68:j_id_id108'},'');return false" class="backButton"></a>
<input type="hidden" name="javax.faces.ViewState" id="j_id_id0:javax.faces.ViewState:2" value="9:9" autocomplete="off" />
</form>`;
  const detailsPage = (rows: string[][]) => `<table><thead><tr><th class="HEADING">رمز المقرر</th><th class="HEADING">اسم المقرر</th><th class="HEADING">الساعات</th><th class="HEADING">المستوى</th></tr></thead><tbody>
${rows.map((r, i) => `<tr class="ROW${(i % 2) + 1}">${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('\n')}</tbody></table>`;

  test('a plan’s parts, and only its newest edition', () => {
    const parts = readPlanParts(partsForm);
    assert.equal(parts.length, 3);
    assert.deepEqual(
      parts.map((p) => [p.category, p.elective, p.link]),
      [
        ['متطلبات قديمة', false, 'j_id_id68:j_id_id69:0:j_id_id101'],
        ['متطلبات التخصص', false, 'j_id_id68:j_id_id69:1:j_id_id101'],
        ['متطلبات حرة', true, 'j_id_id68:j_id_id69:2:j_id_id101'],
      ],
    );
    assert.deepEqual(parts[1].fields, { 'j_id_id68:j_id_id69:1:j_id_id102': '3', 'j_id_id68:j_id_id69:1:j_id_id103': '1' });
    assert.deepEqual(
      newestParts(parts).map((p) => p.category),
      ['متطلبات التخصص', 'متطلبات حرة'],
    );
  });

  test('a part’s courses: levels named as QU’s, electives together, the activity dropped from the name', () => {
    const html = detailsPage([
      ['إنجل 3111', 'لغة انجليزية (1)(نظري)', '3', 'الأول'],
      ['MATH001', 'الرياضيات التحضيري-1(محاضرات)', '4', 'تحضيري ثاني'],
      ['CS 201', 'Data Structures(Lecture)', '3', 'Second'],
      ['---', '', '', ''],
    ]);
    assert.deepEqual(readPlanCourses(html, { category: 'متطلبات التخصص', elective: false }), [
      { code: 'إنجل3111', name: 'لغة انجليزية (1)', hours: '3', level: 'المستوى الأول' },
      { code: 'MATH001', name: 'الرياضيات التحضيري-1', hours: '4', level: 'تحضيري ثاني' },
      { code: 'CS201', name: 'Data Structures', hours: '3', level: 'المستوى الثاني' },
    ]);
    assert.deepEqual(
      readPlanCourses(html, { category: 'متطلبات حرة', elective: true }).map((c) => c.level),
      [ELECTIVES, ELECTIVES, ELECTIVES],
    );
    assert.deepEqual(
      readPlanCourses(detailsPage([['ARAB 101', 'العربية', '2', '']]), { category: 'متطلبات الجامعة', elective: false }).map((c) => c.level),
      ['متطلبات الجامعة'],
    );
  });

  test('level names and their order (preparatory first)', () => {
    assert.equal(levelName('3'), 'المستوى 3');
    assert.equal(levelName('أول'), 'المستوى الأول');
    assert.equal(levelName('Eighth'), 'المستوى الثامن');
    assert.equal(levelName('Level 2'), 'Level 2');
    assert.equal(levelName('المستوى الخامس'), 'المستوى الخامس');
    const levels = ['المستوى الثاني', 'تحضيري ثالث', 'متطلبات الجامعة', 'المستوى الأول', 'تحضيري ثاني'];
    assert.deepEqual(
      [...levels].sort((a, b) => levelOrder(a) - levelOrder(b)),
      ['تحضيري ثاني', 'تحضيري ثالث', 'المستوى الأول', 'المستوى الثاني', 'متطلبات الجامعة'],
    );
  });
});

describe('dated exams', () => {
  const course = (exam?: { date?: string; startTime?: string }): Course => ({
    id: 'x',
    code: 'X1',
    name: 'x',
    section: '1',
    days: [],
    startTime: '',
    endTime: '',
    ...(exam ? { finalExam: { day: '', startTime: exam.startTime ?? '', endTime: '', date: exam.date } } : {}),
  });

  test('QU’s period stays the key; a date goes with its start time', () => {
    assert.equal(isDatedExam(course({ date: '2' }).finalExam), false);
    assert.equal(isDatedExam(course({ date: '1449-01-09' }).finalExam), true);
    assert.equal(examKeyOf(course({ date: '2' })), '2');
    assert.equal(examKeyOf(course({ date: '1449-01-09', startTime: '13:00' })), '1449-01-09 13:00');
    assert.equal(examKeyOf(course({ date: '2027-04-29' })), '2027-04-29');
    assert.equal(examKeyOf(course()), null);
  });
});

/* ── Talking to a portal (a fake one) ── */

/** Text as windows-1256 bytes (KSU's servlet answers in it). */
const BYTE_OF = new Map([...decodeWindows1256(Uint8Array.from({ length: 256 }, (_, i) => i))].map((ch, i) => [ch, i]));
const encode1256 = (text: string): Uint8Array => Uint8Array.from([...text].map((ch) => BYTE_OF.get(ch) ?? 63));

interface Seen {
  method: string;
  url: string;
  body: string;
  cookie: string;
}

/**
 * A fake KSU: the tree, the major's page and its search, and the section details. It hands out
 * JSESSIONID on the first page and checks every later request names it (in the cookie and in the
 * address), as the real load balancers need.
 */
function fakeKsu({ details = (row: string) => `x#__#د. منى#__#2#__#01:00 م - 03:00 م#__#1449-01-09#__#${Number(row) + 1} @t 08:00 ص - 09:50 ص @r R${row}` } = {}) {
  const seen: Seen[] = [];
  let sessions = 0;
  let step = 0;
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const cookie = headers.Cookie ?? '';
    seen.push({ method: init?.method ?? 'GET', url, body: String(init?.body ?? ''), cookie });
    const res = (body: string, extra: Record<string, string> = {}, type = 'text/html;charset=UTF-8') =>
      new Response(body, { status: 200, headers: { 'Content-Type': type, ...extra } });
    if (!cookie.includes('JSESSIONID=')) {
      sessions++;
      step = 0;
      return res(ksuTree(`t${sessions}`), { 'Set-Cookie': `JSESSIONID=s${sessions}!1!2!7102!-1; path=/; HttpOnly` });
    }
    const session = cookie.match(/JSESSIONID=([^;]+)/)![1];
    assert.ok(url.includes(`;jsessionid=${session}`), `the address names the session: ${url}`);
    if (url.includes('ajaxGetSectionAllocationsServlet')) {
      const row = new URL(url.replace(/;jsessionid=[^?]*/, '')).searchParams.get('courseIndex')!;
      return new Response(encode1256(details(row)), { status: 200, headers: { 'Content-Type': 'text/html; charset=windows-1256' } });
    }
    if (init?.method !== 'POST') return res(ksuTree(`g${++step}`));
    const body = new URLSearchParams(String(init?.body));
    if (body.has('myForm:searchTimeCmd')) return res(ksuSections(`s${++step}`));
    if (body.get('myForm:indexs')) return res(ksuSections(`m${++step}`).replace(/<table id="myForm:timetable"[\s\S]*<\/table>/, ''));
    return res(ksuTree(`p${++step}`));
  }) as typeof fetch;
  return { fetchImpl, seen, sessions: () => sessions };
}

describe('reading an older portal', () => {
  const base = 'https://edugate.ksu.edu.sa/ksu';

  test('lists, majors, a major’s sections and their times in one session; the session in every address', async () => {
    const ksu = fakeKsu();
    const lists = await loadClassicLists(base, ksu.fetchImpl);
    assert.deepEqual(
      lists.campuses.map((c) => c.value),
      ['1', '11'],
    );
    const { majors } = await loadClassicMajors(base, '1', '4', ksu.fetchImpl);
    assert.equal(majors.length, 4);
    const pick = { campus: '1', degree: '4', collegeId: '12', major: 'MRKN-التسويق', term: '' };
    const steps: number[] = [];
    const r = await loadClassicCourses(base, pick, { campusLabel: 'الرياض- طلاب', onStep: (s) => steps.push(s), fetchImpl: ksu.fetchImpl });
    assert.deepEqual(steps, [1, 2, 3]);
    assert.deepEqual(r.terms, [{ value: FIXED_TERM, label: 'الفصل الثاني 1448/1449' }]);
    assert.equal(r.term, FIXED_TERM);
    assert.equal(r.courses.length, 2);
    assert.ok(r.readTimes);
    // The major was opened by its index, and its search posted with every filter at «الكل».
    const open = ksu.seen.find((s) => s.body.includes('myForm%3Aindexs=0_0_0'));
    assert.ok(open?.body.includes('myForm%3AcommandLink=myForm%3AcommandLink'));
    const search = ksu.seen.find((s) => s.body.includes('myForm%3AsearchTimeCmd'));
    assert.ok(search?.body.includes('myForm%3AsectionStatusItem=-1'));

    const progress: string[] = [];
    const kept = { ...r.courses[0], id: 'mine', code: 'CS 101', section: '9', days: ['Sun'], startTime: '08:00', endTime: '09:00' };
    const timed = await r.readTimes!([r.courses[1], kept], (d, n) => progress.push(`${d}/${n}`));
    assert.equal(timed.missing, 0);
    assert.deepEqual(progress, ['1/1']);
    assert.deepEqual(timed.courses[0].days, ['Mon']);
    assert.equal(timed.courses[0].location, 'R1');
    assert.equal(timed.courses[0].instructor, 'د. منى');
    assert.deepEqual(timed.courses[0].finalExam, { day: 'Mon', date: '1449-01-09', startTime: '13:00', endTime: '15:00' });
    assert.equal(timed.courses[1], kept, 'a timetable section passes through');
    // One session for all of it.
    assert.equal(ksu.sessions(), 1);
  });

  test('times after another search: the major is searched again first', async () => {
    const ksu = fakeKsu();
    const pick = { campus: '1', degree: '4', collegeId: '12', major: 'MRKN-التسويق', term: '' };
    const r = await loadClassicCourses(base, pick, { fetchImpl: ksu.fetchImpl });
    await loadClassicCourses(base, { ...pick, major: 'IMNN-المالية' }, { fetchImpl: ksu.fetchImpl });
    const before = ksu.seen.length;
    const timed = await r.readTimes!([r.courses[0]]);
    assert.equal(timed.missing, 0);
    const after = ksu.seen.slice(before);
    assert.ok(after.some((s) => s.body.includes('myForm%3Aindexs=0_0_0')), 'the marketing major is opened again');
    assert.ok(after.findIndex((s) => s.body.includes('searchTimeCmd')) < after.findIndex((s) => s.url.includes('ajaxGetSection')));
  });

  test('details that can’t be read are counted, not invented', async () => {
    const ksu = fakeKsu({ details: () => '<html>error</html>' });
    const r = await loadClassicCourses(base, { campus: '1', degree: '4', collegeId: '12', major: 'MRKN-التسويق', term: '' }, { fetchImpl: ksu.fetchImpl });
    const timed = await r.readTimes!(r.courses);
    assert.equal(timed.missing, 2);
    assert.deepEqual(timed.courses, r.courses);
  });

  test('a major no longer listed; a page closed to guests; no plan then', async () => {
    const ksu = fakeKsu();
    await assert.rejects(
      loadClassicCourses(base, { campus: '1', degree: '4', collegeId: '12', major: 'غير موجود', term: '' }, { fetchImpl: ksu.fetchImpl }),
      (e: unknown) => e instanceof GuestError && e.kind === 'noMajor',
    );
    const closed = (async () => {
      const r = new Response('<html><form id="loginForm" action="/x"><input type="hidden" name="javax.faces.ViewState" value="1:1"/></form></html>', { status: 200 });
      Object.defineProperty(r, 'url', { value: 'https://edugate.ksu.edu.sa/ksu//ui/login/accessDenied.faces;jsessionid=x' });
      return r;
    }) as unknown as typeof fetch;
    await assert.rejects(loadClassicLists(base, closed), (e: unknown) => e instanceof GuestError && e.kind === 'closed');
    assert.equal(await loadClassicPlan(base, { campus: '1', degree: '4', major: 'x', collegeName: '' }, closed), null);
  });

  test('an unreadable answer is read once more before it fails', async () => {
    let calls = 0;
    const flaky = (async () => {
      calls++;
      if (calls === 1) return new Response('Server error', { status: 500 });
      return new Response(utTree, { status: 200, headers: { 'Set-Cookie': 'JSESSIONID=z!1!2; path=/' } });
    }) as unknown as typeof fetch;
    const uni = { id: 'ut', name: 'جامعة تبوك', nameEn: 'University of Tabuk', base: 'https://myut.ut.edu.sa/ut', layout: 'classic' as const };
    const lists = await loadLists(uni, flaky);
    assert.equal(calls, 2);
    assert.deepEqual(
      lists.campuses.map((c) => c.label),
      ['تبوك - طلاب'],
    );
  });
});

test('the session in an address', () => {
  assert.equal(withSessionId('https://a.sa/x/p.faces', 's1!2'), 'https://a.sa/x/p.faces;jsessionid=s1!2');
  assert.equal(withSessionId('https://a.sa/x/p.faces;jsessionid=old?a=1', 's2'), 'https://a.sa/x/p.faces;jsessionid=s2?a=1');
  assert.equal(withSessionId('https://a.sa/x/servlet?courseIndex=3', 's3'), 'https://a.sa/x/servlet;jsessionid=s3?courseIndex=3');
  assert.equal(withSessionId('https://a.sa/x/p.faces', undefined), 'https://a.sa/x/p.faces');
});
