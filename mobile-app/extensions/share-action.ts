/**
 * Share-sheet action "استيراد إلى QU Student" (iPhone / iPad, Safari): its JavaScript
 * preprocessing file. Safari runs run() inside the page the student is looking at (where they
 * signed in themselves) and hands the result to ActionRequestHandler.swift, which leaves the
 * sections in the App Group. finalize() then runs in the page with the handler's answer: it opens
 * qustudent://import-shared, or explains what to do.
 *
 * Bundled with the course extractor into targets/share-import/index.js by
 * scripts/build-extractor.mjs. Run `npm run build:extractor` after changing it.
 */
import { extractCoursesFromDom } from '../../src/content/extractCourses';

const PORTAL_HOST = 'stu-gate.qu.edu.sa';
/** The app's import screen. `h` changes on every hand-off, so a screen already open reloads (iPad Split View). */
const appLink = () => `qustudent://import-shared?h=${Date.now()}`;

interface RunArgs {
  completionFunction: (result: Record<string, unknown>) => void;
}

class ImportAction {
  run(args: RunArgs) {
    if (location.hostname !== PORTAL_HOST) {
      args.completionFunction({ count: 0, reason: 'site' });
      return;
    }
    try {
      const courses = extractCoursesFromDom(document);
      args.completionFunction(
        courses.length > 0 ? { count: courses.length, courses: JSON.stringify(courses) } : { count: 0, reason: 'empty' },
      );
    } catch {
      args.completionFunction({ count: 0, reason: 'error' });
    }
  }

  finalize(args?: { ok?: boolean; reason?: string }) {
    if (args?.ok) {
      window.location.href = appLink();
      return;
    }
    alert(
      args?.reason === 'site'
        ? 'افتح صفحة «المقررات المطروحة وفق الخطة» في البوابة الأكاديمية (stu-gate.qu.edu.sa) بعد تسجيل الدخول، ثم اختر «استيراد إلى QU Student» مرة أخرى.'
        : args?.reason === 'empty'
          ? 'لم نجد مقررات في هذه الصفحة. افتح «المقررات المطروحة وفق الخطة» وانتظر ظهور الجدول، ثم حاول مرة أخرى.'
          : 'تعذّر إرسال المقررات إلى التطبيق. حدّث الصفحة ثم حاول مرة أخرى.',
    );
  }
}

// Safari looks for this global.
(window as unknown as { ExtensionPreprocessingJS: ImportAction }).ExtensionPreprocessingJS = new ImportAction();
