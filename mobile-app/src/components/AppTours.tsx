/**
 * The app's first-time tours, drawn with the notebook's tour overlay (spotlight + card, التالي /
 * تخطي الجولة). Every feature screen has one, shown the first time it opens (Dec 14 decision):
 *
 * - home: import, then the timetable (first launch, after the opening animation)
 * - tasks: the day's summary, the filters, the new-task button
 * - timetable: pick sections, the week, the totals, the options (a phone and a wide variant)
 * - import (the ways in), importPortal (sign in here), importGuest (no sign-in)
 * - builder and builderResults (اقترح لي جدولاً)
 * - watch (the list) and watchPick (choosing what to watch)
 * - swap, swapAdd, swapMine (تبديل الشعب)
 * - gpa, absence, calendar, studyPlan, summary, export, addCourse, qeeem, reviews, blackboard, tutorials, more
 *
 * A screen renders <FeatureTour name=… /> where its targets are on screen (after its data has
 * loaded), and marks the targets with useTourTarget(TOUR_TARGETS.…). Steps whose target is not on
 * screen are dropped (core/tours/steps.ts: a target scrolled out of view counts as missing).
 * Finishing or skipping saves the flag (src/lib/appTours.ts); a tour that found nothing tries again
 * the next time it mounts. Only one tour shows at a time (notebook/tours/tourState.ts).
 */
import { useIsFocused } from 'expo-router';

import { setAppTourFlag, useAppTour, type AppTourName } from '@/lib/appTours';
import { tr } from '@/lib/i18n';
import { TOUR_TARGETS, type TourTargetId } from '@/notebook/contracts/tours';
import type { TourStepDef } from '@/notebook/tours/stepText';
import { TourOverlay, type TourResult } from '@/notebook/tours/TourOverlay';

/** One step on one target. Text is read at render time, so a language switch shows the other one. */
function step(
  target: TourTargetId,
  title: [ar: string, en: string],
  body: [ar: string, en: string],
  o: { prefer?: 'above' | 'below'; radius?: number; pad?: number } = {},
): TourStepDef {
  return {
    key: target,
    targets: [target],
    title: () => tr(...title),
    body: () => tr(...body),
    prefer: o.prefer ?? 'below',
    pad: o.pad ?? 8,
    radius: o.radius ?? 18,
  };
}

const T = TOUR_TARGETS;

const HOME_STEPS: readonly TourStepDef[] = [
  step(
    T.appImport,
    ['استورد مقرراتك', 'Import your courses'],
    [
      'ابدأ من هنا: سجّل الدخول إلى بوابة MyQU داخل التطبيق، وستُجلب المقررات المطروحة لك تلقائياً.',
      'Start here: sign in to the MyQU portal inside the app and your offered courses come in automatically.',
    ],
    { radius: 22 },
  ),
  step(
    T.appTimetable,
    ['اصنع جدولك', 'Build your timetable'],
    [
      'اختر شعبة لكل مقرر وشاهد جدولك يتكوّن مباشرة، مع تنبيه عند تعارض المواعيد. يمكنك تصديره صورة أو PDF.',
      'Pick a section for each course and watch your timetable build live, with a warning when times clash. Export it as an image or PDF.',
    ],
    { radius: 22 },
  ),
];

const TASKS_STEPS: readonly TourStepDef[] = [
  step(
    T.tasksSummary,
    ['يومك في لمحة', 'Your day at a glance'],
    ['كم أنجزت من مهام اليوم، ومتى يرنّ التذكير القادم.', "How many of today's tasks are done, and when the next reminder rings."],
    { radius: 20 },
  ),
  step(T.tasksFilters, ['صفِّ المهام', 'Filter your tasks'], ['الكل، أو مهام اليوم، أو القادمة، أو المنجزة.', 'All, today, upcoming or done.'], {
    radius: 999,
  }),
  step(
    T.tasksNew,
    ['أضف مهمة', 'Add a task'],
    [
      'عنوان فقط يكفي. أضف موعداً إن أردت، وتذكيراً بإشعار، وكرّرها يومياً أو أسبوعياً، واربطها بمقرر.',
      'A title is enough. Add a date if you like, a reminder, a daily or weekly repeat, and link it to a course.',
    ],
    { prefer: 'above', radius: 999 },
  ),
];

/** The timetable's steps after the first (where the courses are differs by layout). */
const TIMETABLE_REST: readonly TourStepDef[] = [
  step(
    T.ttGrid,
    ['جدولك الأسبوعي', 'Your week'],
    [
      'اضغط على أي محاضرة لترى القاعة والمدرّس وفترة الاختبار. وإن تعارضت شعبتان نبّهناك تحت الجدول.',
      'Tap any class to see its room, instructor and exam period. If two sections clash, we tell you under the timetable.',
    ],
  ),
  step(T.ttTotals, ['مجموعك', 'Your totals'], ['عدد مقرراتك وساعاتك، وهل في جدولك تعارض.', 'How many courses and hours you have, and whether anything clashes.'], {
    radius: 14,
  }),
  step(
    T.ttActions,
    ['المزيد من الخيارات', 'More options'],
    [
      'من هنا: الاستيراد من جديد، و«اقترح لي جدولاً»، وإضافة مقرر يدوياً، والملخص، والتصدير، وحذف الجدول.',
      'From here: import again, “Suggest a timetable”, add a course by hand, the summary, export, or delete the timetable.',
    ],
    { radius: 14 },
  ),
];

/** Phone: the course chips and section cards under the timetable. */
const TIMETABLE_PHONE_STEPS: readonly TourStepDef[] = [
  step(
    T.ttCourses,
    ['اختر شعبك', 'Pick your sections'],
    [
      'اختر مقرراً، ثم اضغط على بطاقة شعبة لتراها في الجدول، واضغط «إضافة» لإضافتها.',
      'Choose a course, tap a section card to see it on the timetable, then tap “Add” to add it.',
    ],
    { prefer: 'above' },
  ),
  ...TIMETABLE_REST,
];

/** iPad and a phone held sideways: the course list beside the timetable. */
export const TIMETABLE_WIDE_STEPS: readonly TourStepDef[] = [
  step(
    T.ttCourses,
    ['اختر شعبك', 'Pick your sections'],
    [
      'اضغط على شعبة لإضافتها إلى جدولك، واضغط عليها مرة أخرى لإزالتها. صفِّ الشعب أو ابحث بالرمز أو الاسم أو المدرّس.',
      'Tap a section to add it to your timetable, and tap it again to remove it. Filter the sections, or search by code, name or instructor.',
    ],
  ),
  ...TIMETABLE_REST,
];

const IMPORT_STEPS: readonly TourStepDef[] = [
  step(
    T.impSignIn,
    ['الأسهل: سجّل الدخول هنا', 'Easiest: sign in here'],
    [
      'تفتح بوابة الجامعة داخل التطبيق، تسجّل دخولك، ثم تضغط «استخراج المقررات».',
      'The university portal opens inside the app: sign in, then tap “Extract courses”.',
    ],
    { radius: 14 },
  ),
  // iPhone and iPad only (Android has no «من Chrome» any more): the step is skipped where the row is missing.
  step(
    T.impBrowser,
    ['من Safari', 'From Safari'],
    [
      'تسجّل دخولك في متصفحك أنت، ثم ترسل صفحة المقررات إلى التطبيق بخطوات نوضّحها لك.',
      'You sign in on your own browser, then send the courses page to the app, step by step.',
    ],
    { radius: 14 },
  ),
  step(
    T.impGuest,
    ['بدون تسجيل الدخول', 'Without signing in'],
    [
      'اختر المقر والتخصص والفصل، ونجلب المقررات المطروحة من موقع الجامعة مباشرة.',
      'Choose the campus, major and term, and we bring the offered courses straight from the university website.',
    ],
    { radius: 14 },
  ),
];

const IMPORT_RELOAD_STEP = step(
  T.impReload,
  ['إعادة التحميل', 'Reload'],
  ['إن توقّفت الصفحة أو لم تكتمل، أعد تحميلها من هنا.', 'If the page stops or doesn’t finish loading, reload it here.'],
  { radius: 14 },
);

const IMPORT_PORTAL_STEPS: readonly TourStepDef[] = [
  step(
    T.impSteps,
    ['ثلاث خطوات', 'Three steps'],
    [
      'سجّل دخولك، ثم افتح «المقررات المطروحة»، ثم اضغط «استخراج المقررات». يوضّح لك هذا الشريط في أي خطوة أنت.',
      'Sign in, open “Offered courses”, then tap “Extract courses”. This bar shows which step you’re on.',
    ],
    // The bar runs edge to edge: no padding, or the highlight is cut off at the sides.
    { radius: 14, pad: 0 },
  ),
  IMPORT_RELOAD_STEP,
];

/**
 * Al Baha (Banner): the sign-in way reads the student's registered timetable, so these cards name
 * its page and button (lib/portal/universities.ts importsTimetable). The same tours ('import',
 * 'importPortal') and flags: app/import.tsx passes them as `steps`. Not «الأسهل»: it is the only way
 * there, tagged «تجريبي».
 */
export const IMPORT_TIMETABLE_STEPS: readonly TourStepDef[] = [
  step(
    T.impSignIn,
    ['سجّل الدخول هنا', 'Sign in here'],
    [
      'تفتح بوابة الجامعة داخل التطبيق، تسجّل دخولك وتفتح جدولك الدراسي، ثم تضغط «استيراد الجدول».',
      'The university portal opens inside the app: sign in, open your timetable, then tap “Import the timetable”.',
    ],
    { radius: 14 },
  ),
];

export const IMPORT_PORTAL_TIMETABLE_STEPS: readonly TourStepDef[] = [
  step(
    T.impSteps,
    ['ثلاث خطوات', 'Three steps'],
    [
      'سجّل دخولك، ثم افتح جدولك الدراسي من قائمة البوابة، ثم اضغط «استيراد الجدول». يوضّح لك هذا الشريط في أي خطوة أنت.',
      'Sign in, open your timetable from the portal’s menu, then tap “Import the timetable”. This bar shows which step you’re on.',
    ],
    { radius: 14, pad: 0 },
  ),
  IMPORT_RELOAD_STEP,
];

const IMPORT_GUEST_STEPS: readonly TourStepDef[] = [
  step(
    T.guestFields,
    ['اختر تخصصك', 'Choose your major'],
    [
      'المقر، ثم الدرجة العلمية، ثم التخصص، ثم الفصل. كل خانة تفتح قائمة تختار منها.',
      'The campus, then the degree, the major and the term. Each field opens a list to choose from.',
    ],
  ),
  step(
    T.guestGet,
    ['جلب المقررات', 'Get the courses'],
    [
      'ثم اضغط هنا، وبعدها تختار مقرراتك من الخطة الدراسية أو تستوردها كلها.',
      'Then tap here; next you pick your courses from the study plan, or import them all.',
    ],
    { prefer: 'above', radius: 14 },
  ),
];

const BUILDER_STEPS: readonly TourStepDef[] = [
  step(
    T.bldCourses,
    ['اختر المقررات', 'Pick the courses'],
    [
      'علّم المقررات التي تريدها في جدولك. وبعد اختيار مقرر يمكنك «قفل شعبة» لتثبيت شعبة تريدها.',
      'Tick the courses you want in your timetable. Once a course is picked, “Lock a section” keeps a section you want.',
    ],
  ),
  step(
    T.bldSuggest,
    ['اقترح الجداول', 'Suggest timetables'],
    [
      'مرّر للأسفل لتحدّد الحد الأعلى للساعات، والأوقات التي لا تناسبك، وتفضيلاتك. ثم اضغط هنا لنرتّب لك أفضل الجداول بلا تعارض.',
      'Scroll down to set the most credit hours, the times that don’t work for you, and your preferences. Then tap here for the best clash-free timetables.',
    ],
    { prefer: 'above', radius: 14 },
  ),
];

const BUILDER_RESULTS_STEPS: readonly TourStepDef[] = [
  step(
    T.resSort,
    ['رتّب الجداول', 'Sort the timetables'],
    [
      'الأنسب لتفضيلاتك، أو أقل أيام، أو أقل انتظار، أو بداية متأخرة، أو نهاية مبكرة.',
      'Best match, fewest days, least waiting, latest start or earliest finish.',
    ],
    { radius: 14 },
  ),
  step(T.resPager, ['تنقّل بين الجداول', 'Browse the timetables'], ['«السابق» و«التالي» لرؤية كل جدول مقترح.', '“Previous” and “Next” show each suggested timetable.'], {
    radius: 14,
  }),
  step(
    T.resGrid,
    ['لماذا هذا الجدول', 'Why this timetable'],
    ['مزاياه هنا، وتحت الجدول شعبه بأرقامها.', 'What’s good about it is here; its sections are listed under the timetable.'],
  ),
  step(
    T.resUse,
    ['استخدم هذا الجدول', 'Use this timetable'],
    [
      'يضع شعب هذا الجدول في جدولك. إن كان لديك جدول نسألك قبل استبداله.',
      'Puts this timetable’s sections in yours. If you already have one, we ask before replacing it.',
    ],
    { prefer: 'above', radius: 14 },
  ),
];

const WATCH_STEPS: readonly TourStepDef[] = [
  step(
    T.watchSource,
    ['ما نراقبه', 'What we watch'],
    [
      'نقرأ شعب هذا التخصص والفصل من موقع الجامعة كل بضع دقائق. «تغيير» لاختيار تخصص آخر.',
      'We read this major and term’s sections from the university website every few minutes. “Change” picks another major.',
    ],
  ),
  step(
    T.watchFirst,
    ['حالة الشعب', 'Section status'],
    [
      'مفتوحة أو مغلقة الآن، ونرسل لك إشعاراً عند التغيّر حتى والتطبيق مغلق. اضغط عليها لتغيير التنبيهات أو إيقاف المراقبة.',
      'Open or closed right now, with a notification when that changes, even with the app closed. Tap it to change the alerts or stop watching.',
    ],
  ),
  step(T.watchAdd, ['راقب المزيد', 'Watch more'], ['اختر مقررات أو شعباً أخرى من هذا التخصص.', 'Pick more courses or sections of this major.'], {
    radius: 14,
  }),
];

const WATCH_PICK_STEPS: readonly TourStepDef[] = [
  // Levels start closed, so the course steps below only show when one is open (or with no levels).
  step(
    T.wpickLevel,
    ['المستويات', 'Levels'],
    [
      'اضغط على المستوى لعرض مقرراته، ثم اضغط على مقرر لمراقبة كل شعبه أو افتحه واختر شعبة واحدة. ومربّع المستوى يراقب كل مقرراته.',
      'Tap a level to show its courses, then tap a course to watch all its sections, or open it and pick one section. The level’s box watches all its courses.',
    ],
    { radius: 12, pad: 4 },
  ),
  step(T.wpickCourse, ['مقرر كامل', 'A whole course'], ['اضغط على المقرر لمراقبة كل شعبه.', 'Tap a course to watch all its sections.'], { radius: 14 }),
  step(
    T.wpickSections,
    ['أو شعبة واحدة', 'Or one section'],
    ['افتح المقرر من هنا واختر الشعبة التي تهمّك.', 'Open the course here and pick the section you care about.'],
    { radius: 14 },
  ),
  // The button reads «حفظ» until something is ticked, then «مراقبة (n)».
  step(
    T.wpickSave,
    ['ثم «مراقبة»', 'Then “Watch”'],
    [
      'بعد أن تختار يصبح هذا الزر «مراقبة»: اضغطه واختر ما ننبّهك عنده.',
      'Once you pick, this button becomes “Watch”: tap it and choose what to be alerted about.',
    ],
    { prefer: 'above', radius: 14 },
  ),
];

const SWAP_STEPS: readonly TourStepDef[] = [
  step(
    T.swapAdd,
    ['أضف طلبك', 'Add your request'],
    [
      'الشعبة التي تريدها، وشعبتك الحالية، ورقم واتساب ليتواصل معك الطلاب.',
      'The section you want, your current section, and a WhatsApp number so students can reach you.',
    ],
    { radius: 14 },
  ),
  step(
    T.swapMine,
    ['طلباتي', 'Mine'],
    [
      'هنا طلباتك وكم طلباً يناسب كلاً منها، ومنها «تم التبديل» أو «حذف».',
      'Your requests and how many suit each one, with “Swapped” or “Delete”.',
    ],
    { radius: 14 },
  ),
  step(
    T.swapSearch,
    ['ابحث وصفِّ', 'Search and filter'],
    [
      'ابحث برمز المقرر أو رقم الشعبة، أو صفِّ الطلبات حسب الكلية والمقرر.',
      'Search by course code or section, or filter the requests by college and course.',
    ],
    { radius: 14 },
  ),
  step(
    T.swapChips,
    ['تناسبني', 'For me'],
    [
      '«تناسبني» تعرض الطلبات التي تناسب طلباتك فقط، مثل من يعرض الشعبة التي تريدها.',
      '“For me” shows only the requests that suit yours, like someone offering the section you want.',
    ],
    { radius: 14 },
  ),
  step(
    T.swapCard,
    ['تواصل مع صاحب الطلب', 'Reach the student'],
    [
      'اضغط «واتساب» لمراسلته برسالة جاهزة، و«إبلاغ» إن كان الطلب وهمياً.',
      'Tap “WhatsApp” to message them with a ready text, or “Report” if the request is fake.',
    ],
  ),
];

const SWAP_ADD_STEPS: readonly TourStepDef[] = [
  step(
    T.saddWhere,
    ['أين', 'Where'],
    [
      'اختر الدرجة والكلية والتخصص لتختار من شعب مقرراته، أو أدخل الشعبة يدوياً.',
      'Choose the degree, college and major to pick from its sections, or type the section by hand.',
    ],
  ),
  step(
    T.saddSections,
    ['الشعب', 'Sections'],
    [
      'الشعبة التي تريدها مطلوبة، وشعبتك الحالية اختيارية: اتركها فارغة إن لم تكن مسجّلاً في المقرر.',
      'The section you want is required. Your current section is optional: leave it empty if you aren’t registered in the course.',
    ],
  ),
  step(
    T.saddPost,
    ['نشر الطلب', 'Post the request'],
    [
      'يظهر طلبك لطلاب مقرك، ونخبرك عندما يعرض أحد الشعبة التي تريدها.',
      'Your campus’s students see it, and we tell you when someone offers the section you want.',
    ],
    { prefer: 'above', radius: 14 },
  ),
];

const SWAP_MINE_STEPS: readonly TourStepDef[] = [
  step(
    T.smineCard,
    ['طلبك', 'Your request'],
    [
      'يظهر عليه كم طلباً يناسبه، فاضغط لتراها. وبعد التبديل اضغط «تم التبديل» ليختفي عن الجميع، أو «حذف» لحذفه نهائياً.',
      'It shows how many requests suit it: tap to see them. After you swap, tap “Swapped” to hide it from everyone, or “Delete” to remove it for good.',
    ],
  ),
];

const GPA_STEPS: readonly TourStepDef[] = [
  step(T.gpaScale, ['نظام المعدل', 'GPA scale'], ['اختر «من 5» أو «من 4» حسب جامعتك.', 'Choose “Out of 5” or “Out of 4” for your university.'], {
    radius: 14,
  }),
  step(
    T.gpaPrev,
    ['معدلك السابق', 'Your previous GPA'],
    [
      'أدخل معدلك التراكمي وعدد ساعاتك السابقة، لنحسب معدلك الجديد.',
      'Enter your cumulative GPA and previous credit hours, and we work out the new one.',
    ],
  ),
  step(
    T.gpaCourses,
    ['درجات هذا الفصل', 'This term’s grades'],
    [
      'مقررات جدولك هنا: اضغط على خانة الدرجة واختر درجتك. ويمكنك إضافة أي مقرر يدوياً.',
      'Your timetable’s courses are here: tap the grade box and pick your grade. You can add any course by hand too.',
    ],
  ),
  step(
    T.gpaResult,
    ['النتيجة', 'The result'],
    ['معدل الفصل والمعدل التراكمي الجديد، ويتغيّران مع كل درجة تختارها.', 'Your term GPA and new cumulative GPA, updated with every grade you pick.'],
  ),
];

const ABSENCE_STEPS: readonly TourStepDef[] = [
  step(
    T.absSettings,
    ['إعدادات الغياب', 'Absence settings'],
    ['عدد أسابيع الدراسة ونسبة الغياب المسموحة في جامعتك.', 'The number of study weeks and the allowed absence percentage at your university.'],
    { radius: 14 },
  ),
  step(T.absCounts, ['حالة مقرراتك', 'Your courses’ status'], ['اضغط على حالة لعرض مقرراتها فقط.', 'Tap a status to show only its courses.'], {
    radius: 14,
  }),
  step(
    T.absFirst,
    ['سجّل غيابك', 'Log your absences'],
    [
      'زِد ساعات الغياب لكل مقرر، ونخبرك كم بقي لك قبل الحرمان.',
      'Add your hours absent for each course, and we tell you how much is left before the limit.',
    ],
  ),
];

const CALENDAR_STEPS: readonly TourStepDef[] = [
  step(
    T.calUniversity,
    ['جامعتك', 'Your university'],
    ['نعرض تقويمها في كل مرة. «تغيير» لاختيار جامعة أو كلية أخرى.', 'We show its calendar every time. “Change” picks another university or college.'],
    { radius: 18 },
  ),
  step(T.calKind, ['المرحلة', 'Level'], ['تقويم المرحلة الجامعية أو الدراسات العليا.', 'The undergraduate or graduate studies calendar.'], { radius: 14 }),
  step(T.calHero, ['القادم', 'Coming up'], ['أقرب حدث، وكم يوماً بقي عليه.', 'The next event, and how many days are left.']),
  step(
    T.calClosing,
    ['مواعيد تُغلق', 'Closing soon'],
    ['ما هو مفتوح الآن ومتى يُغلق، حتى لا يفوتك.', 'What’s open now and when it closes, so you don’t miss it.'],
  ),
  step(
    T.calUpcoming,
    ['القادمة', 'Upcoming'],
    ['الأحداث القادمة بالترتيب. اسحب الصفحة للأسفل لتحديثها.', 'The coming events in order. Pull the page down to refresh it.'],
  ),
];

const STUDY_PLAN_STEPS: readonly TourStepDef[] = [
  step(
    T.planLevel,
    ['خطتك حسب المستوى', 'Your plan by level'],
    [
      'اضغط على المستوى لترى مقرراته، ثم على أي مقرر لترى ساعاته ومتطلبه السابق والمقررات التي يفتحها.',
      'Tap a level to see its courses, then any course for its hours, what it needs first and what it opens.',
    ],
  ),
  step(T.planSearch, ['ابحث في الخطة', 'Search the plan'], ['ابحث باسم المقرر أو رمزه في كل المستويات.', 'Search every level by course name or code.'], { radius: 14 }),
  step(
    T.planVersion,
    ['أكثر من خطة', 'More than one plan'],
    ['لتخصصك أكثر من خطة منشورة. اضغط هنا لاختيار ما يطابق خطتك.', 'Your major has more than one published plan. Tap here to choose the one that matches yours.'],
    { radius: 16 },
  ),
];

const SUMMARY_STEPS: readonly TourStepDef[] = [
  step(T.sumStats, ['جدولك بالأرقام', 'Your timetable in numbers'], ['عدد المقررات والساعات المعتمدة والتعارضات.', 'Courses, credit hours and clashes.']),
  step(T.sumList, ['كل مقرر', 'Every course'], ['الشعبة والمواعيد والقاعة وفترة الاختبار لكل مقرر.', 'Each course’s section, times, room and exam period.']),
  step(T.sumExport, ['تصدير ومشاركة', 'Export and share'], ['احفظ جدولك صورة أو PDF أو شاركه.', 'Save your timetable as an image or PDF, or share it.'], {
    prefer: 'above',
    radius: 14,
  }),
];

const EXPORT_STEPS: readonly TourStepDef[] = [
  step(T.expPreview, ['معاينة', 'Preview'], ['هكذا تبدو صورة جدولك.', 'This is what your timetable image looks like.']),
  step(
    T.expOptions,
    ['اختر طريقة التصدير', 'Choose how to export'],
    [
      'صورة، أو PDF، أو Excel، أو طباعة، أو نص لواتساب، أو نسخ أرقام الشعب للتسجيل في البوابة.',
      'An image, PDF, Excel, print, text for WhatsApp, or the section numbers to register on the portal.',
    ],
  ),
  step(
    T.expCalendar,
    ['إضافة إلى التقويم', 'Add to calendar'],
    ['كل محاضرة موعد أسبوعي في تقويم جهازك، مع تنبيه قبلها إن أردت.', 'Every class becomes a weekly event in your device’s calendar, with a reminder if you like.'],
  ),
];

const ADD_COURSE_STEPS: readonly TourStepDef[] = [
  step(T.addDetails, ['بيانات المقرر', 'Course details'], ['الرمز والاسم فقط مطلوبان، والباقي اختياري.', 'Only the code and name are required; the rest is optional.']),
  step(
    T.addTimes,
    ['المواعيد', 'Class times'],
    [
      'اختر الأيام ووقت البداية والنهاية والقاعة. «إضافة موعد آخر» لموعد مختلف.',
      'Pick the days, the start and end time and the room. “Add another time” for a different time.',
    ],
  ),
  step(
    T.addSave,
    ['إضافة المقرر', 'Add course'],
    [
      'يبقى النموذج مفتوحاً لمقرر آخر، وتظهر المقررات التي أضفتها أسفل الصفحة لتعديلها أو حذفها.',
      'The form stays open for another course, and the ones you add are listed below, to edit or delete.',
    ],
    { prefer: 'above', radius: 14 },
  ),
];

const QEEEM_STEPS: readonly TourStepDef[] = [
  step(T.qeeemTitle, ['قيم', 'Qeeem'], ['تقييمات الطلاب للدكاترة من موقع قيم، داخل التطبيق.', 'Students’ ratings of professors from the Qeeem website, inside the app.']),
  step(
    T.qeeemChips,
    ['دكاترتك', 'Your professors'],
    ['دكاترة جدولك هذا الفصل: اضغط على اسم لترى تقييماته.', 'This term’s professors from your timetable: tap a name to see their ratings.'],
    { radius: 14 },
  ),
];

const REVIEWS_STEPS: readonly TourStepDef[] = [
  step(
    T.revHowTo,
    ['تقييم المقررات بضغطة', 'Evaluations in one tap'],
    [
      'اتبع هذه الخطوات، ثم اضغط «فتح صفحة التقييم» أسفل الصفحة. «ملء التقييم تلقائياً» يملأ الأسئلة بالخيار الذي تختاره، وتراجعها وترسلها بنفسك.',
      'Follow these steps, then tap “Open the evaluation page” at the bottom. “Auto fill” answers the questions with the choice you pick; you check and submit them yourself.',
    ],
  ),
  step(T.revOpen, ['فتح صفحة التقييم', 'Open the evaluation page'], ['ابدأ من هنا.', 'Start here.'], { prefer: 'above', radius: 14 }),
];

const BLACKBOARD_STEPS: readonly TourStepDef[] = [
  step(
    T.bbCalendar,
    ['تقويم Blackboard', 'Blackboard calendar'],
    [
      'انسخ رابط تقويمك من Blackboard والصقه هنا، فتُضاف الواجبات والاختبارات إلى مهامك تلقائياً.',
      'Copy your calendar link from Blackboard and paste it here: homework and tests are added to your tasks on their own.',
    ],
  ),
  step(
    T.bbOutlook,
    ['بريد الجامعة', 'University mail'],
    [
      'سجّل الدخول ببريدك الجامعي، فنقرأ رسائل Blackboard ونضيف مواعيد الواجبات والاختبارات إلى مهامك.',
      'Sign in with your university mail: we read the emails Blackboard sends and add homework and test dates to your tasks.',
    ],
  ),
];

const TUTORIALS_STEPS: readonly TourStepDef[] = [
  step(T.tutDevices, ['اختر جهازك', 'Choose your device'], ['الجوال أو الآيباد: لكلٍّ منهما مقاطع شرح خاصة به.', 'Phone or iPad: each has its own how-to videos.'], { radius: 14 }),
];

const MORE_STEPS: readonly TourStepDef[] = [
  step(
    T.morePortal,
    ['بيانات البوابة', 'Portal data'],
    ['متى استوردت مقرراتك آخر مرة. «تحديث» يستوردها من جديد.', 'When you last imported your courses. “Refresh” imports them again.'],
  ),
  step(
    T.moreTools,
    ['أدوات', 'Tools'],
    ['الملخص والتقويم والتصدير والحاسبات وغيرها.', 'The summary, the calendar, export, the calculators and more.'],
  ),
  step(
    T.moreSettings,
    ['الإعدادات', 'Settings'],
    [
      // The iPad has no next class card: keep this general.
      'تنبيهات المحاضرات وغيرها. ولإعادة جولات التعريف: «المساعدة» أسفل الصفحة.',
      'Lecture alerts and more. To see these tours again: Help, further down.',
    ],
  ),
];

const STEPS: Record<AppTourName, readonly TourStepDef[]> = {
  home: HOME_STEPS,
  tasks: TASKS_STEPS,
  timetable: TIMETABLE_PHONE_STEPS,
  import: IMPORT_STEPS,
  importPortal: IMPORT_PORTAL_STEPS,
  importGuest: IMPORT_GUEST_STEPS,
  builder: BUILDER_STEPS,
  builderResults: BUILDER_RESULTS_STEPS,
  watch: WATCH_STEPS,
  watchPick: WATCH_PICK_STEPS,
  swap: SWAP_STEPS,
  swapAdd: SWAP_ADD_STEPS,
  swapMine: SWAP_MINE_STEPS,
  gpa: GPA_STEPS,
  absence: ABSENCE_STEPS,
  calendar: CALENDAR_STEPS,
  studyPlan: STUDY_PLAN_STEPS,
  summary: SUMMARY_STEPS,
  export: EXPORT_STEPS,
  addCourse: ADD_COURSE_STEPS,
  qeeem: QEEEM_STEPS,
  reviews: REVIEWS_STEPS,
  blackboard: BLACKBOARD_STEPS,
  tutorials: TUTORIALS_STEPS,
  more: MORE_STEPS,
};

/** Tabs show at once; a pushed screen slides in first, so its targets are measured once it settled. */
const TAB_TOURS: ReadonlySet<AppTourName> = new Set(['home', 'tasks', 'timetable', 'qeeem', 'more']);

/**
 * The tour of one screen, shown once (until «إعادة جولات التعريف»). `steps` replaces the screen's
 * usual steps (the timetable's wide layout); keep it a constant, a new array restarts the wait.
 */
export function FeatureTour({ name, steps }: { name: AppTourName; steps?: readonly TourStepDef[] }) {
  const due = useAppTour(name);
  const focused = useIsFocused();
  if (!due) return null;
  const onFinish = (result: TourResult) => {
    if (result === 'none') return;
    setAppTourFlag(name, result === 'done' ? 'done' : 'skipped');
  };
  return (
    <TourOverlay steps={steps ?? STEPS[name]} onFinish={onFinish} active={focused} delayMs={TAB_TOURS.has(name) ? 300 : 650} />
  );
}

/** Home tab: import courses, then build the timetable. */
export function HomeTour() {
  return <FeatureTour name="home" />;
}

/** Tasks tab, first visit. */
export function TasksTour() {
  return <FeatureTour name="tasks" />;
}
