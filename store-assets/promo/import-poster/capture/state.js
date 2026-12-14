// Sample timetable for the poster's iPad screen (the app's own sample data, 5 courses, no conflict).
const C = (id, code, name, section, hours, days, s, e, status, classType, activity, location, instructor, exam) => {
  const c = { id: `sample-${code}-${section}`, code, name, section, hours, days, startTime: s, endTime: e, status, activity };
  if (classType) c.classType = classType;
  if (location) c.location = location;
  if (instructor) c.instructor = instructor;
  if (exam) c.finalExam = { day: '', startTime: '', endTime: '', date: exam };
  return c;
};
const courses = [
  C(0, 'CS101', 'مقدمة في علوم الحاسب', '01', '3', ['Sun', 'Tue'], '08:00', '09:30', 'open', 'theoretical', 'نظري', 'مبنى 5 · 201', 'د. أحمد علي', '2'),
  C(0, 'CS101', 'مقدمة في علوم الحاسب', '51', '0', ['Mon'], '14:00', '15:40', 'open', 'practical', 'عملي', 'معمل 5 · 103', 'أ. سعد العتيبي'),
  C(0, 'CS101', 'مقدمة في علوم الحاسب', '02', '3', ['Mon', 'Wed'], '08:00', '09:30', 'open', 'theoretical', 'نظري', 'مبنى 5 · 204', 'د. أحمد علي', '2'),
  C(0, 'CS101', 'مقدمة في علوم الحاسب', '52', '0', ['Thu'], '08:00', '09:40', 'open', 'practical', 'عملي', 'معمل 5 · 104', 'أ. سعد العتيبي'),
  C(0, 'CS101', 'مقدمة في علوم الحاسب', '03', '3', ['Sun', 'Tue'], '10:00', '11:30', 'open', 'theoretical', 'نظري', 'مبنى 5 · 110', 'د. محمد حسن', '2'),
  C(0, 'CS101', 'مقدمة في علوم الحاسب', '53', '0', ['Wed'], '08:00', '09:40', 'open', 'practical', 'عملي', 'معمل 5 · 105', 'أ. سعد العتيبي'),
  C(0, 'MATH201', 'التفاضل والتكامل 2', '03', '3', ['Sun', 'Wed'], '10:00', '11:30', 'open', 'theoretical', 'نظري', 'مبنى 3 · 105', 'د. سارة الأحمد', '4'),
  C(0, 'MATH201', 'التفاضل والتكامل 2', '04', '3', ['Mon', 'Thu'], '12:00', '13:30', 'open', 'theoretical', 'نظري', 'مبنى 3 · 105', 'د. سارة الأحمد', '4'),
  C(0, 'STAT201', 'الاحتمالات والإحصاء', '01', '3', ['Sun', 'Wed'], '10:00', '11:30', 'open', 'theoretical', 'نظري', 'مبنى 3 · 210', 'د. ليلى سعد', '3'),
  C(0, 'STAT201', 'الاحتمالات والإحصاء', '02', '3', ['Mon', 'Thu'], '12:00', '13:30', 'closed', 'theoretical', 'نظري', 'مبنى 3 · 210', 'د. ليلى سعد'),
  C(0, 'ISL101', 'الثقافة الإسلامية 1', '01', '2', ['Mon', 'Thu'], '10:00', '11:00', 'open', 'theoretical', 'نظري', 'مبنى 1 · 12', 'د. عبدالله صالح', '1'),
  C(0, 'PHYS101', 'الفيزياء العامة 1', '07', '4', ['Mon', 'Wed'], '12:00', '13:30', 'open', 'theoretical', 'نظري', 'مبنى 7 · 110', 'د. خالد فهد', '3'),
  C(0, 'PHYS101', 'الفيزياء العامة 1', '71', '0', ['Tue'], '14:00', '15:40', 'open', 'exercise', 'تدريب', 'مبنى 7 · 008', 'أ. نايف الحربي'),
  C(0, 'PHYS101', 'الفيزياء العامة 1', '08', '4', ['Sun', 'Tue'], '12:00', '13:30', 'open', 'theoretical', 'نظري', 'مبنى 7 · 112', 'د. خالد فهد', '3'),
  C(0, 'PHYS101', 'الفيزياء العامة 1', '72', '0', ['Sun'], '14:00', '15:40', 'open', 'exercise', 'تدريب', 'مبنى 7 · 009', 'أ. نايف الحربي'),
  C(0, 'ENG101', 'مهارات اللغة الإنجليزية', '01', '3', ['Mon', 'Wed'], '14:00', '15:30', 'open', 'theoretical', 'نظري', 'مبنى 2 · 014', 'د. جون سميث', '5'),
  C(0, 'ENG101', 'مهارات اللغة الإنجليزية', '02', '3', ['Sun', 'Thu'], '14:00', '15:30', 'open', 'theoretical', 'نظري', 'مبنى 2 · 014', 'د. جون سميث', '5'),
  C(0, 'ENG101', 'مهارات اللغة الإنجليزية', '03', '3', ['Tue'], '12:00', '13:30', 'open', 'theoretical', 'نظري', 'مبنى 2 · 016', 'د. جون سميث', '5'),
  { id: 'sample-GP499-01', code: 'GP499', name: 'مشروع التخرج', section: '01', hours: '3', days: [], startTime: '', endTime: '', status: 'open', activity: 'مشروع' },
];
const app = {
  version: 1,
  courses,
  chosenIds: ['sample-CS101-01', 'sample-CS101-51', 'sample-MATH201-03', 'sample-ISL101-01', 'sample-PHYS101-07', 'sample-PHYS101-71', 'sample-ENG101-02'],
  importedAt: '2026-12-14T15:11:50.493Z',
  gpa: { scale: 5, prevGpa: '', prevHours: '', grades: {}, manual: [] },
  absence: { studyWeeks: 15, maxPercent: 25, absent: {}, weeklyOverride: {}, manual: [] },
  settings: { showTodayCard: false, lectureFollowUp: false, lectureAlert: false },
  watches: [],
};
const tourNames = ['home', 'tasks', 'timetable', 'import', 'importPortal', 'importGuest', 'builder', 'builderResults', 'watch', 'watchPick', 'swap', 'swapAdd', 'swapMine', 'gpa', 'absence', 'calendar', 'summary', 'export', 'addCourse', 'qeeem', 'reviews', 'blackboard', 'tutorials', 'more'];
module.exports = {
  'qu-student:v1': JSON.stringify(app),
  'qu-student:app-tours:v1': JSON.stringify(Object.fromEntries(tourNames.map((n) => [n, 'done']))),
  'qu-student:tasks:v1': JSON.stringify({ version: 1, tasks: [], links: {} }),
};
