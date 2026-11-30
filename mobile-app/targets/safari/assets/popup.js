/**
 * Toolbar popup: asks the page (content.js) how many sections it shows and offers to import
 * them; elsewhere it explains where to go.
 */
/** The app's import screen. `h` changes on every hand-off, so a screen already open reloads (iPad Split View). */
const appLink = () => `qustudent://import-shared?h=${Date.now()}`;
const COURSES_PAGE = 'https://stu-gate.qu.edu.sa/qu/ui/student/offeredCourses/index/offeredCoursesIndex.faces';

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
    await browser.tabs.create({ url: COURSES_PAGE });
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
