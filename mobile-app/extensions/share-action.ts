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
import { extractCoursesFromDom, fillSectionTimes } from '../../src/content/extractCourses';
import { universityAtHost } from '../src/lib/portal/universities';

/** The app's import screen. `h` changes on every hand-off, so a screen already open reloads (iPad Split View). */
const appLink = () => `qustudent://import-shared?h=${Date.now()}`;

interface RunArgs {
  completionFunction: (result: Record<string, unknown>) => void;
}

class ImportAction {
  run(args: RunArgs) {
    // Only the universities' portals (QU's stu-gate and the others on the same system).
    if (!universityAtHost(location.hostname)) {
      args.completionFunction({ count: 0, reason: 'site' });
      return;
    }
    try {
      const courses: Parameters<typeof fillSectionTimes>[0] = extractCoursesFromDom(document);
      if (courses.length === 0) {
        args.completionFunction({ count: 0, reason: 'empty' });
        return;
      }
      const send = (list: unknown[]) => args.completionFunction({ count: list.length, courses: JSON.stringify(list) });
      // King Saud's portal leaves the times out of its rows: ask for them first (elsewhere there is nothing to ask).
      if (!courses.some((c) => c.__details)) {
        send(courses);
        return;
      }
      fillSectionTimes(courses).then(
        (r) => send(r.courses),
        () => send(courses),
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
        ? 'افتح صفحة «المقررات المطروحة» في البوابة الأكاديمية لجامعتك بعد تسجيل الدخول، ثم اختر «استيراد إلى QU Student» مرة أخرى.'
        : args?.reason === 'empty'
          ? 'لم نجد مقررات في هذه الصفحة. افتح «المقررات المطروحة وفق الخطة» وانتظر ظهور الجدول، ثم حاول مرة أخرى.'
          : 'تعذّر إرسال المقررات إلى التطبيق. حدّث الصفحة ثم حاول مرة أخرى.',
    );
  }
}

// Safari looks for this global.
(window as unknown as { ExtensionPreprocessingJS: ImportAction }).ExtensionPreprocessingJS = new ImportAction();
