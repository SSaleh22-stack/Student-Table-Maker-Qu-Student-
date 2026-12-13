/**
 * Toolbar popup: asks the page (content.js) how many sections it shows and offers to import
 * them; elsewhere it explains where to go.
 */
/** The app's import screen. `h` changes on every hand-off, so a screen already open reloads (iPad Split View). */
const appLink = () => `qustudent://import-shared?h=${Date.now()}`;
/**
 * Each portal's «المقررات المطروحة» page, by host (src/lib/portal/universities.ts; kept in step by
 * tests/lib/safariHosts.test.ts). QU's first: it opens when the tab is on no portal.
 */
const COURSES_PAGES = {
  'stu-gate.qu.edu.sa': 'https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'eduportal.iu.edu.sa': 'https://eduportal.iu.edu.sa/iu/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'eserve.psau.edu.sa': 'https://eserve.psau.edu.sa/ku/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'edugate.psu.edu.sa': 'https://edugate.psu.edu.sa/psu/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'registration.ub.edu.sa': 'https://registration.ub.edu.sa/bisha/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'myut.ut.edu.sa': 'https://myut.ut.edu.sa/ut/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'edugate.mu.edu.sa': 'https://edugate.mu.edu.sa/mu/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'gate.uom.edu.sa': 'https://gate.uom.edu.sa/qpc/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'portal.um.edu.sa': 'https://portal.um.edu.sa/mcst/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'registration.kku.edu.sa': 'https://registration.kku.edu.sa/kku/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'edugate.ksu.edu.sa': 'https://edugate.ksu.edu.sa/ksu/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'gate.vision.edu.sa': 'https://gate.vision.edu.sa/fc/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'sis.amc.edu.sa': 'https://sis.amc.edu.sa/amc/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'portal.arabeast.edu.sa': 'https://portal.arabeast.edu.sa/aec/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'mygate.gc.edu.sa': 'https://mygate.gc.edu.sa/alghad/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'medgate.inaya.edu.sa': 'https://medgate.inaya.edu.sa/imc/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'edugate.fayha.edu.sa': 'https://edugate.fayha.edu.sa/fpc/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'egate.jicollege.edu.sa': 'https://egate.jicollege.edu.sa/jic/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
  'edugate.rcjy.edu.sa': 'https://edugate.rcjy.edu.sa/jyup/ui/student/offeredCourses/index/offeredCoursesIndex.faces',
};

/** The courses page of the portal the tab is on (QU's elsewhere). */
const coursesPageFor = (url) => {
  try {
    return COURSES_PAGES[new URL(url).hostname] || Object.values(COURSES_PAGES)[0];
  } catch {
    return Object.values(COURSES_PAGES)[0];
  }
};
let coursesPage = Object.values(COURSES_PAGES)[0];

const message = document.getElementById('message');
const importButton = document.getElementById('import');
const openButton = document.getElementById('open');

function notOnCourses(text) {
  message.textContent = text;
  importButton.hidden = true;
  openButton.hidden = false;
}

openButton.addEventListener('click', async () => {
  try {
    await browser.tabs.create({ url: coursesPage });
  } catch {
    // Nothing else to do.
  }
  window.close();
});

async function start() {
  let tab;
  try {
    [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  } catch {
    tab = undefined;
  }
  if (tab && tab.url) coursesPage = coursesPageFor(tab.url);
  if (!tab || tab.id === undefined) {
    notOnCourses('افتح صفحة «المقررات المطروحة وفق الخطة» في البوابة الأكاديمية بعد تسجيل الدخول، ثم اضغط هنا.');
    return;
  }
  let status;
  try {
    status = await browser.tabs.sendMessage(tab.id, { type: 'qu-status' });
  } catch {
    status = undefined;
  }
  if (!status) {
    notOnCourses('افتح صفحة «المقررات المطروحة وفق الخطة» في البوابة الأكاديمية بعد تسجيل الدخول، ثم اضغط هنا. إن كنت فيها فاسمح لإضافة QU Student بالعمل على هذا الموقع.');
    return;
  }
  if (!status.count) {
    notOnCourses('لم نجد مقررات في هذه الصفحة بعد. افتح «المقررات المطروحة وفق الخطة» وانتظر ظهور الجدول.');
    return;
  }
  message.textContent = `وجدنا ${status.count} شعبة في هذه الصفحة. سيفتح التطبيق ويستوردها، وكلمة المرور لا تمر به.`;
  importButton.textContent = `استيراد ${status.count} شعبة`;
  importButton.hidden = false;
  importButton.addEventListener('click', async () => {
    importButton.disabled = true;
    importButton.textContent = 'جارٍ الإرسال…';
    let result;
    try {
      result = await browser.tabs.sendMessage(tab.id, { type: 'qu-run' });
    } catch {
      result = undefined;
    }
    if (result && result.ok) {
      // Opening the app is the student's own tap (Safari then asks "Open in QU Student?").
      message.textContent = `أرسلنا ${result.count} شعبة إلى التطبيق. افتحه لإكمال الاستيراد.`;
      importButton.hidden = true;
      const go = document.createElement('button');
      go.type = 'button';
      go.textContent = 'فتح QU Student';
      go.addEventListener('click', async () => {
        try {
          await browser.tabs.update(tab.id, { url: appLink() });
        } catch {
          window.location.href = appLink();
        }
        window.close();
      });
      importButton.after(go);
      return;
    }
    importButton.disabled = false;
    importButton.textContent = `استيراد ${status.count} شعبة`;
    message.textContent = 'تعذّر الإرسال إلى التطبيق. حدّث الصفحة ثم حاول مرة أخرى.';
  });
}

start();
