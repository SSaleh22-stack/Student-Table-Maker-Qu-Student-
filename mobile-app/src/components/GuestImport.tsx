/**
 * «بدون تسجيل الدخول»: the offered courses of any major, read from a university's public guest
 * page with no sign-in: QU's stu-gate or one of the other universities on the same academic system
 * (lib/portal/universities.ts, read through lib/portal/offered.ts). The university comes from the
 * import's first step (components/UniversityPicker.tsx); here the student picks the campus, degree,
 * major and term in four fields (each opens a list), then «جلب المقررات». They start empty each time.
 *
 * Picking a major already reads its page in the background (that is where the term list comes from),
 * so «جلب المقررات» usually answers at once. QU's guest page has no exam periods, and the result
 * sheet says so; some other universities give exam dates. KSU's list has no lecture times: they are
 * read after «اختر المقررات», for the ticked courses only («قراءة أوقات الشعب»).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { ImportedSheet } from '@/components/ImportedSheet';
import { PlanPicker } from '@/components/PlanPicker';
import { SafeAreaView } from '@/components/SafeAreaView';
import { ChosenUniversity } from '@/components/UniversityPicker';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { Button, IconButton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { isManualCourse } from '@/lib/manualCourses';
import { loadBackupCourses, loadBackupDirectory, type BackupCourses, type BackupDirectory } from '@/lib/portal/backup';
import type { ClassicCourses } from '@/lib/portal/edugate';
import {
  GuestError,
  type GuestCollege,
  type GuestFailure,
  type GuestLists,
  type GuestMajor,
  type GuestOption,
  type GuestPick,
  type GuestStep,
} from '@/lib/portal/guest';
import { loadCourses, loadLists, loadMajorPlan, loadMajors } from '@/lib/portal/offered';
import { normalizeName, planCode, type Plan } from '@/lib/portal/plans';
import { QU_ID, type University } from '@/lib/portal/universities';
import { durationWords, formatTaskDate, formatTime, todayKey } from '@/lib/tasks';
import { row, textStart } from '@/lib/rtl';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { setWatchSource } from '@/lib/watchSource';
import { useAppData } from '@/store/AppData';

type IconName = ComponentProps<typeof Icon>['name'];
type ReadTimes = ClassicCourses['readTimes'];

/** The courses ticked last time, by major (campus|degree|college|major → codes; other universities' keys start with their id) */
const COURSES_KEY = 'qu-student:guest-import-courses';
/** A window this short (a phone on its side) lets the result sheet scroll as a whole. */
const SHORT_WINDOW = 520;
const EMPTY_PICK: GuestPick = { campus: '', degree: '', collegeId: '', major: '', term: '' };

type Load<T> = { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error'; failure: GuestFailure };
/** Sections from the QU Student server's backup copy (lib/portal/backup.ts), not read from QU just now */
interface Saved {
  savedAt: number;
  terms: GuestOption[];
  plan: Plan | null;
}
type Phase =
  | { kind: 'idle' }
  | { kind: 'loading' }
  /** The university couldn't be read; `backup` (QU only): the server's copy to offer instead (ask first) */
  | { kind: 'error'; failure: GuestFailure; backup?: BackupCourses | null }
  | { kind: 'empty'; term: string }
  /** «اختر المقررات»: the term's offered sections, before importing; `readTimes`: KSU's times come after */
  | { kind: 'pick'; all: Course[]; term: string; saved?: Saved; readTimes?: ReadTimes }
  /** KSU: the ticked courses' times being read, one section at a time */
  | { kind: 'times'; done: number; total: number }
  /** KSU: some sections' times couldn't be read */
  | { kind: 'timesFailed'; missing: number; retry: () => void }
  | { kind: 'done'; courses: Course[]; lost: Course[]; all: Course[]; term: string; saved?: Saved; readTimes?: ReadTimes };
type Sheet = 'campus' | 'degree' | 'major' | 'term' | null;

/** "تخصص واحد", "تخصصان", "3 تخصصات", "11 تخصصًا" (as lib/courses.ts counts sections and courses) */
const majorsLabel = (n: number): string => {
  if (n === 1) return tr('تخصص واحد', '1 major');
  if (n === 2) return tr('تخصصان', '2 majors');
  if (n >= 3 && n <= 10) return tr(`${n} تخصصات`, `${n} majors`);
  return tr(`${n} تخصصًا`, `${n} majors`);
};

/** "شعبة واحدة", "شعبتين", "3 شعب", "11 شعبة" */
const sectionsCount = (n: number): string => {
  if (n === 1) return tr('شعبة واحدة', '1 section');
  if (n === 2) return tr('شعبتين', '2 sections');
  if (n >= 3 && n <= 10) return tr(`${n} شعب`, `${n} sections`);
  return tr(`${n} شعبة`, `${n} sections`);
};

const failureOf = (e: unknown): GuestFailure => (e instanceof GuestError ? e.kind : 'portal');

/** «قبل 3 أيام», «قبل ساعتين», «قبل أقل من ساعة» */
const savedAgo = (savedAt: number, now = Date.now()): string => {
  const hours = Math.floor(Math.max(0, now - savedAt) / 3600_000);
  if (hours < 1) return tr('قبل أقل من ساعة', 'less than an hour ago');
  const minutes = hours < 24 ? hours * 60 : Math.floor(hours / 24) * 1440;
  return tr(`قبل ${durationWords(minutes)}`, `${durationWords(minutes)} ago`);
};

/** «الأربعاء، 9 ديسمبر، 4:10 م» («أمس، …» when recent) */
const savedWhen = (savedAt: number): string => {
  const d = new Date(savedAt);
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return tr(`${formatTaskDate(todayKey(d))}، ${formatTime(hhmm)}`, `${formatTaskDate(todayKey(d))}, ${formatTime(hhmm)}`);
};
const keyOf = (uni: string, p: GuestPick) => [uni, p.campus, p.degree, p.collegeId, p.major, p.term].join('|');
const labelOf = (list: GuestOption[] | undefined, value: string) => list?.find((o) => o.value === value)?.label ?? '';

export function failureText(failure: GuestFailure): string {
  if (failure === 'network') {
    return tr('تعذّر الوصول إلى موقع الجامعة. تحقّق من اتصالك بالإنترنت ثم حاول مرة أخرى.', 'Could not reach the university website. Check your internet connection, then try again.');
  }
  if (failure === 'noMajor') {
    return tr('لم يعد هذا التخصص في قائمة الجامعة. اختر تخصصك مرة أخرى.', 'This major is no longer on the university’s list. Choose your major again.');
  }
  if (failure === 'closed') {
    return tr('الجامعة لا تعرض المقررات المطروحة للزوار الآن.', 'The university isn’t showing its offered courses to visitors right now.');
  }
  return tr('تعذّر قراءة صفحة الجامعة. حاول مرة أخرى بعد قليل.', 'Could not read the university’s page. Try again in a moment.');
}

export function GuestImport({ university, onBack, onChangeUniversity }: { university: University; onBack: () => void; onChangeUniversity: () => void }) {
  const { importCourses, courses: current, chosen } = useAppData();
  /** Courses with a section in the timetable: a partial import keeps them (they start ticked) */
  const inTimetable = useMemo(() => new Set(chosen.filter((c) => !isManualCourse(c)).map((c) => planCode(c.code))), [chosen]);
  /** The term's offered sections, plus the current sections of timetable courses this major doesn't offer */
  const withKept = (offered: Course[]): Course[] => {
    const here = new Set(offered.map((c) => planCode(c.code)));
    return [...offered, ...current.filter((c) => !isManualCourse(c) && inTimetable.has(planCode(c.code)) && !here.has(planCode(c.code)))];
  };
  const win = useWindowDimensions();
  /** Picked in the import's first step (components/UniversityPicker.tsx) */
  const uni = university;
  const uniId = university.id;
  const isQu = uniId === QU_ID;
  const [pick, setPick] = useState<GuestPick>(EMPTY_PICK);
  /** The last answers, each for the pick it was read for (a newer pick reads as still loading) */
  const [listsRead, setListsRead] = useState<{ key: string; load: Load<GuestLists> } | null>(null);
  const [majorsRead, setMajorsRead] = useState<{ key: string; load: Load<{ colleges: GuestCollege[]; majors: GuestMajor[] }> } | null>(null);
  const [termsRead, setTermsRead] = useState<{ key: string; load: Load<GuestOption[]> } | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [step, setStep] = useState<GuestStep>(1);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [attempt, setAttempt] = useState(0);
  /** The picked major's study plan (null: none published), for the pick it was read for */
  const [planRead, setPlanRead] = useState<{ key: string; plan: Plan | null } | null>(null);
  const [savedCourses, setSavedCourses] = useState<Record<string, string[]>>({});
  /** The read of the picked major and term, shared by the term list and «جلب المقررات». */
  const reading = useRef<{ key: string; promise: Promise<ClassicCourses> } | null>(null);
  /** False once the screen is left: a times read still running then imports nothing. */
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  /** QU only: the server's backup of the campus, degree and major lists, read once when QU can't be (lib/portal/backup.ts) */
  const backupDir = useRef<Promise<BackupDirectory | null> | null>(null);
  const directory = () => {
    if (!backupDir.current) {
      backupDir.current = loadBackupDirectory().then((d) => {
        if (!d) backupDir.current = null;
        return d;
      });
    }
    return backupDir.current;
  };

  const lists: Load<GuestLists> | null = uni ? (listsRead?.key === uniId ? listsRead.load : { kind: 'loading' }) : null;
  const campusLabel = labelOf(lists?.kind === 'ready' ? lists.value.campuses : undefined, pick.campus);
  const listKey = `${uniId}|${pick.campus}|${pick.degree}`;
  const baseKey = [pick.campus, pick.degree, pick.collegeId, pick.major].join('|');
  const majorKey = `${uniId}|${baseKey}`;
  /** Where the ticked courses are remembered (QU's keys from before other universities came stay as they were) */
  const savedKey = isQu ? baseKey : majorKey;
  const majors: Load<{ colleges: GuestCollege[]; majors: GuestMajor[] }> = majorsRead?.key === listKey ? majorsRead.load : { kind: 'loading' };
  const terms: Load<GuestOption[]> = termsRead?.key === majorKey ? termsRead.load : { kind: 'loading' };
  // A portal without a term list shows one term, sometimes without a name.
  const termList = useMemo(() => {
    const load = termsRead?.key === majorKey ? termsRead.load : null;
    return load?.kind === 'ready' ? load.value.map((t) => (t.label ? t : { ...t, label: tr('الفصل الحالي', 'Current term') })) : undefined;
  }, [termsRead, majorKey]);
  const termLabel = labelOf(termList, pick.term);

  /** Reads the pick's sections once: a second ask for the same pick waits for the same read. */
  const read = useCallback(
    (p: GuestPick): Promise<ClassicCourses> => {
      if (!uni) return Promise.reject(new GuestError('portal'));
      const key = keyOf(uni.id, p);
      if (reading.current?.key === key) return reading.current.promise;
      // In place before the read starts: it reports its first step at once.
      const entry: { key: string; promise: Promise<ClassicCourses> } = { key, promise: Promise.resolve() as never };
      reading.current = entry;
      entry.promise = loadCourses(uni, p, {
        campusLabel: campusLabel || undefined,
        onStep: (s) => {
          if (reading.current === entry || reading.current?.promise === entry.promise) setStep(s);
        },
      });
      entry.promise.then(
        (r) => {
          // An empty term resolves to a real one: the same read answers for it.
          if (reading.current === entry && r.term !== p.term) reading.current = { key: keyOf(uni.id, { ...p, term: r.term }), promise: entry.promise };
        },
        () => {
          if (reading.current === entry) reading.current = null;
        },
      );
      return entry.promise;
    },
    [uni, campusLabel],
  );

  // The courses ticked last time (the five fields always start empty: the student chooses each).
  useEffect(() => {
    AsyncStorage.getItem(COURSES_KEY)
      .then((raw) => raw && setSavedCourses(JSON.parse(raw) as Record<string, string[]>))
      .catch(() => {});
  }, []);

  // The campus and degree lists: the university first; for QU, when it can't be read, the server's backup of them.
  useEffect(() => {
    if (!uni) return;
    let live = true;
    const key = uni.id;
    loadLists(uni)
      .catch(async (e) => {
        const dir = uni.id === QU_ID ? await directory() : null;
        if (!dir) throw e;
        return { campuses: dir.campuses, degrees: dir.degrees };
      })
      .then(
        (value) => live && setListsRead({ key, load: { kind: 'ready', value } }),
        (e) => live && setListsRead({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniId, attempt]);

  // The majors of the campus and degree.
  useEffect(() => {
    if (!uni || !pick.campus || !pick.degree) return;
    let live = true;
    const key = listKey;
    loadMajors(uni, pick.campus, pick.degree)
      .catch(async (e) => {
        const found = uni.id === QU_ID ? (await directory())?.majors[`${pick.campus}|${pick.degree}`] : undefined;
        if (!found) throw e;
        return found;
      })
      .then(
        (value) => {
          if (!live) return;
          setMajorsRead({ key, load: { kind: 'ready', value } });
          // A major this campus and degree don't offer is dropped.
          setPick((p) =>
            p.major && !value.majors.some((m) => m.collegeId === p.collegeId && m.name === p.major) ? { ...p, collegeId: '', major: '', term: '' } : p,
          );
        },
        (e) => live && setMajorsRead({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniId, pick.campus, pick.degree, attempt]);

  // The picked major's terms, for the student to choose from (its page is read now, so «جلب المقررات» is quick).
  useEffect(() => {
    if (!uni || !pick.major) return;
    let live = true;
    const key = majorKey;
    read(pick)
      .catch(async (e) => {
        // QU can't be read: the terms of the server's copy (its sections are only used if the student agrees).
        const backup = uni.id === QU_ID ? await loadBackupCourses(pick) : null;
        if (!backup) throw e;
        return backup;
      })
      .then(
        (r) => {
          if (!live) return;
          setTermsRead({ key, load: { kind: 'ready', value: r.terms } });
        },
        (e) => live && setTermsRead({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
    // The term is chosen from this list, so a new term doesn't read the list again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [majorKey, attempt]);

  const degreeLabel = labelOf(lists?.kind === 'ready' ? lists.value.degrees : undefined, pick.degree);
  const majorsHere = majors.kind === 'ready' ? majors.value : null;
  const collegeName = majorsHere?.colleges.find((c) => c.id === pick.collegeId)?.name ?? '';
  // The picked major's study plan, read in the background (never fails: no plan is null).
  useEffect(() => {
    if (!uni || !pick.major || !degreeLabel) return;
    let live = true;
    const key = majorKey;
    void loadMajorPlan(uni, { campus: pick.campus, degree: pick.degree, collegeId: pick.collegeId, major: pick.major }, { degreeLabel, collegeName }).then(
      (plan) => live && setPlanRead({ key, plan }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [majorKey, degreeLabel]);
  const plan = planRead?.key === majorKey ? planRead.plan : undefined;

  /** Imports the ticked courses (all when none is ticked); for KSU, after reading their times. */
  const importPicked = async (all: Course[], term: string, codes: string[], saved?: Saved, readTimes?: ReadTimes) => {
    const wanted = new Set(codes);
    let courses = codes.length ? all.filter((c) => wanted.has(planCode(c.code))) : all;
    if (readTimes) {
      setPhase({ kind: 'times', done: 0, total: 0 });
      const retry = () => void importPicked(all, term, codes, saved, readTimes);
      try {
        const r = await readTimes(courses, (done, total) => alive.current && setPhase({ kind: 'times', done, total }));
        if (!alive.current) return;
        if (r.missing > 0) {
          setPhase({ kind: 'timesFailed', missing: r.missing, retry });
          return;
        }
        courses = r.courses;
      } catch {
        setPhase({ kind: 'timesFailed', missing: 0, retry });
        return;
      }
    }
    const next = { ...savedCourses, [savedKey]: codes };
    setSavedCourses(next);
    AsyncStorage.setItem(COURSES_KEY, JSON.stringify(next)).catch(() => {});
    // QU: the section watch reads this same page (major and term) from now on.
    if (isQu) {
      setWatchSource({
        campus: pick.campus,
        degree: pick.degree,
        collegeId: pick.collegeId,
        major: pick.major,
        term,
        campusLabel: campusLabel || undefined,
        degreeLabel: degreeLabel || undefined,
        collegeName: collegeName || undefined,
        majorLabel: majorName || undefined,
        termLabel: labelOf(termList, term) || labelOf(saved?.terms, term) || undefined,
      });
    }
    setPhase({ kind: 'done', courses, lost: importCourses(courses), all, term, saved, readTimes });
  };

  /** The server's copy (QU), after the student chose it on the error screen. */
  const takeBackup = (backup: BackupCourses) => {
    setPick((p) => ({ ...p, term: backup.term }));
    setPhase({ kind: 'pick', all: backup.courses, term: backup.term, saved: { savedAt: backup.savedAt, terms: backup.terms, plan: backup.plan } });
  };

  /** «تحديث» on the saved copy: QU again; true when it answered (the picker then shows QU's sections). */
  const refreshFromQu = async (term: string): Promise<boolean> => {
    reading.current = null;
    try {
      const r = await read({ ...pick, term });
      if (!r.courses.length) return false;
      setTermsRead({ key: majorKey, load: { kind: 'ready', value: r.terms } });
      setPick((p) => ({ ...p, term: r.term }));
      setPhase({ kind: 'pick', all: r.courses, term: r.term });
      return true;
    } catch {
      return false;
    }
  };

  const update = (change: Partial<GuestPick>) => {
    setPhase({ kind: 'idle' });
    setPick((p) => {
      const next = { ...p, ...change };
      if (change.campus !== undefined || change.degree !== undefined) Object.assign(next, { collegeId: '', major: '', term: '' });
      if (change.major !== undefined) next.term = '';
      return next;
    });
  };

  const fetchCourses = async (p: GuestPick = pick) => {
    setPhase({ kind: 'loading' });
    setStep(1);
    try {
      const r = await read(p);
      if (r.term !== p.term) setPick((cur) => ({ ...cur, term: r.term }));
      if (r.courses.length === 0) {
        setPhase({ kind: 'empty', term: r.term });
        return;
      }
      setPhase({ kind: 'pick', all: r.courses, term: r.term, readTimes: r.readTimes });
    } catch (e) {
      const failure = failureOf(e);
      if (failure === 'noMajor') {
        setPick((cur) => ({ ...cur, collegeId: '', major: '', term: '' }));
        setPhase({ kind: 'error', failure });
        return;
      }
      // QU can't be read: offer the server's copy (14 days at most), if it has one.
      setPhase({ kind: 'error', failure, backup: isQu ? await loadBackupCourses(p) : null });
    }
  };

  const retry = () => {
    reading.current = null;
    setPhase({ kind: 'idle' });
    setListsRead((r) => (r?.load.kind === 'error' ? null : r));
    setMajorsRead((r) => (r?.load.kind === 'error' ? null : r));
    setTermsRead((r) => (r?.load.kind === 'error' ? null : r));
    setAttempt((n) => n + 1);
  };

  const loading = phase.kind === 'loading' || phase.kind === 'times';
  const listsReady = lists?.kind === 'ready';
  const majorShown = majorsHere?.majors.find((m) => m.collegeId === pick.collegeId && m.name === pick.major);
  const majorName = pick.major ? `${collegeName} · ${majorShown?.label ?? pick.major}`.replace(/^ · /, '') : '';
  /** After an empty term: the other term to try, if there is one */
  const otherTerm = phase.kind === 'empty' ? termList?.find((t) => t.value !== phase.term) : undefined;
  const pageFailure = lists?.kind === 'error' ? lists.failure : majors.kind === 'error' && pick.campus && pick.degree ? majors.failure : null;

  const fieldValue = (load: Load<unknown> | null, value: string, empty: string) =>
    value || (load?.kind === 'loading' ? tr('جارٍ التحميل…', 'Loading…') : empty);

  if (phase.kind === 'pick') {
    const saved = phase.saved;
    return (
      <PlanPicker
        major={majorShown?.label ?? pick.major}
        termLabel={labelOf(termList, phase.term) || labelOf(saved?.terms, phase.term)}
        courses={withKept(phase.all)}
        plan={plan ?? saved?.plan ?? plan}
        initial={savedCourses[savedKey] ?? []}
        inTimetable={inTimetable}
        savedAgo={saved ? savedAgo(saved.savedAt) : undefined}
        onRefresh={saved ? () => refreshFromQu(phase.term) : undefined}
        onBack={() => setPhase({ kind: 'idle' })}
        onImport={(codes) => void importPicked(withKept(phase.all), phase.term, codes, saved, phase.readTimes)}
      />
    );
  }
  const backup = phase.kind === 'error' ? phase.backup : null;
  const failure = phase.kind === 'error' ? phase.failure : pageFailure;
  /** What the result sheet says about exams: QU's guest page has none; another university's may give dates. */
  const examNotice = (courses: Course[]): string =>
    isQu
      ? tr('فترات الاختبار لا تظهر بدون تسجيل الدخول. لإضافتها، استورد مرة أخرى بتسجيل الدخول.', 'Exam periods don’t show without signing in. To add them, import again by signing in.')
      : courses.some((c) => c.finalExam)
        ? ''
        : tr('لا تنشر الجامعة مواعيد الاختبارات في هذه الصفحة.', 'The university doesn’t publish exam dates on this page.');

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[styles.top, { flexDirection: row }]}>
        <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
        <AppText weight="bold" size={15} align="center" style={{ flex: 1 }} accessibilityRole="header">
          {tr('بدون تسجيل الدخول', 'Without signing in')}
        </AppText>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <AppText size={13.5} color={colors.muted} style={styles.side}>
          {tr('اختر تخصصك، ونجلب المقررات المطروحة من موقع الجامعة.', 'Choose your major, and we bring its offered courses from the university website.')}
        </AppText>

        <ChosenUniversity university={university} onChange={onChangeUniversity} />

        <View style={styles.group}>
          <Field
            icon="mapPin"
            label={tr('المقر', 'Campus')}
            value={uni ? fieldValue(lists, campusLabel, tr('اختر المقر', 'Choose the campus')) : tr('اختر الجامعة أولًا', 'Choose the university first')}
            placeholder={!campusLabel}
            disabled={!listsReady || loading}
            onPress={() => setSheet('campus')}
          />
          <View style={styles.divider} />
          <Field
            icon="layers"
            label={tr('الدرجة العلمية', 'Degree')}
            value={uni ? fieldValue(lists, degreeLabel, tr('اختر الدرجة العلمية', 'Choose the degree')) : tr('اختر الجامعة أولًا', 'Choose the university first')}
            placeholder={!degreeLabel}
            disabled={!listsReady || loading}
            onPress={() => setSheet('degree')}
          />
          <View style={styles.divider} />
          <Field
            icon="book"
            label={tr('التخصص', 'Major')}
            value={
              majorName ||
              (!pick.campus || !pick.degree
                ? tr('اختر المقر والدرجة أولًا', 'Choose the campus and degree first')
                : majorsHere
                  ? majorsHere.majors.length
                    ? tr('اختر التخصص', 'Choose the major')
                    : tr('لا توجد تخصصات لهذا المقر والدرجة', 'No majors for this campus and degree')
                  : tr('جارٍ التحميل…', 'Loading…'))
            }
            placeholder={!majorName}
            disabled={!majorsHere?.majors.length || loading}
            onPress={() => setSheet('major')}
          />
          <View style={styles.divider} />
          <Field
            icon="calendar"
            label={tr('الفصل الدراسي', 'Term')}
            value={
              termLabel ||
              (!pick.major
                ? tr('اختر التخصص أولًا', 'Choose the major first')
                : terms.kind === 'error'
                  ? tr('تعذّر تحميل الفصول', 'Could not load the terms')
                  : termList
                    ? tr('اختر الفصل الدراسي', 'Choose the term')
                    : tr('جارٍ التحميل…', 'Loading…'))
            }
            placeholder={!termLabel}
            warn={phase.kind === 'empty'}
            disabled={!termList || loading}
            onPress={() => setSheet('term')}
          />
        </View>

        {phase.kind === 'loading' ? (
          <Progress step={step} termLabel={termLabel} />
        ) : phase.kind === 'times' ? (
          <TimesProgress done={phase.done} total={phase.total} />
        ) : phase.kind === 'timesFailed' ? (
          <Note icon="alert" tone="danger">
            {phase.missing > 0
              ? tr(
                  `تعذّر قراءة أوقات ${sectionsCount(phase.missing)} من موقع الجامعة. حاول مرة أخرى.`,
                  `Could not read the times of ${sectionsCount(phase.missing)} from the university website. Try again.`,
                )
              : tr('تعذّر قراءة أوقات الشعب من موقع الجامعة. حاول مرة أخرى.', 'Could not read the section times from the university website. Try again.')}
          </Note>
        ) : backup ? (
          <>
            <Note icon="wifi" tone="danger">
              {tr('تعذّر الوصول إلى موقع الجامعة الآن.', 'The university website can’t be reached right now.')}
            </Note>
            <View style={[styles.savedCard, { flexDirection: row }]}>
              <Icon name="cloud" size={18} color={colors.accent} />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText size={13.5} weight="semibold">
                  {tr('توجد نسخة محفوظة من مقررات هذا التخصص', 'There’s a saved copy of this major’s courses')}
                </AppText>
                <AppText size={12.5} color={colors.muted}>
                  {tr(`آخر تحديث لها ${savedAgo(backup.savedAt)} · ${savedWhen(backup.savedAt)}`, `Last updated ${savedAgo(backup.savedAt)} · ${savedWhen(backup.savedAt)}`)}
                </AppText>
              </View>
            </View>
          </>
        ) : failure ? (
          <Note icon={failure === 'network' ? 'wifi' : 'alert'} tone="danger">
            {failureText(failure) +
              (isQu && failure !== 'noMajor' && failure !== 'closed'
                ? tr(' ولا توجد نسخة محفوظة لهذا التخصص من آخر 14 يومًا.', ' There’s no saved copy of this major from the last 14 days.')
                : '')}
          </Note>
        ) : phase.kind === 'empty' ? (
          <Note icon="alert" tone="warn">
            {tr(
              `لا توجد مقررات مطروحة لـ${majorShown?.label ?? pick.major} في ${labelOf(termList, phase.term)}.${otherTerm ? ` جرّب ${otherTerm.label}.` : ''}`,
              `No offered courses for ${majorShown?.label ?? pick.major} in ${labelOf(termList, phase.term)}.${otherTerm ? ` Try ${otherTerm.label}.` : ''}`,
            )}
          </Note>
        ) : (
          <Note icon="info">
            {isQu
              ? tr(
                  'بعد الجلب تختار مقرراتك من الخطة الدراسية حسب المستوى، أو تستوردها كلها. فترات الاختبار لا تظهر بدون تسجيل الدخول في جامعة القصيم.',
                  'Next you choose your courses from the study plan by level, or import them all. At Qassim University, exam periods don’t show without signing in.',
                )
              : tr(
                  'بعد الجلب تختار مقرراتك من الخطة الدراسية حسب المستوى إن نشرتها الجامعة، أو تستوردها كلها.',
                  'Next you choose your courses from the study plan by level when the university publishes it, or import them all.',
                )}
          </Note>
        )}
      </ScrollView>

      <View style={styles.bottom}>
        {backup ? (
          <>
            <Button label={tr(`استخدام نسخة ${savedAgo(backup.savedAt)}`, `Use the copy from ${savedAgo(backup.savedAt)}`)} icon="cloud" onPress={() => takeBackup(backup)} />
            <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" variant="outline" onPress={retry} />
          </>
        ) : phase.kind === 'timesFailed' ? (
          <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" onPress={phase.retry} />
        ) : failure ? (
          <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" onPress={retry} />
        ) : otherTerm ? (
          <Button
            label={tr(`جلب مقررات ${otherTerm.label}`, `Get the ${otherTerm.label} courses`)}
            icon="download"
            onPress={() => {
              const next = { ...pick, term: otherTerm.value };
              setPick(next);
              void fetchCourses(next);
            }}
          />
        ) : (
          <Button
            label={
              phase.kind === 'times'
                ? tr('جارٍ قراءة أوقات الشعب…', 'Reading the section times…')
                : loading
                  ? tr('جارٍ جلب المقررات…', 'Getting the courses…')
                  : tr('جلب المقررات', 'Get the courses')
            }
            icon="download"
            loading={loading}
            disabled={!uni || !pick.campus || !pick.degree || !pick.major || !pick.term || !listsReady}
            onPress={() => void fetchCourses()}
          />
        )}
      </View>

      <OptionSheet
        visible={sheet === 'campus'}
        title={tr('المقر', 'Campus')}
        options={listsReady ? lists.value.campuses : []}
        value={pick.campus}
        onPick={(campus) => update({ campus })}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === 'degree'}
        title={tr('الدرجة العلمية', 'Degree')}
        options={listsReady ? lists.value.degrees : []}
        value={pick.degree}
        onPick={(degree) => update({ degree })}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === 'term'}
        title={tr('الفصل الدراسي', 'Term')}
        options={termList ?? []}
        value={pick.term}
        onPick={(term) => update({ term })}
        onClose={() => setSheet(null)}
      />
      <MajorSheet
        visible={sheet === 'major'}
        colleges={majorsHere?.colleges ?? []}
        majors={majorsHere?.majors ?? []}
        collegeId={pick.collegeId}
        major={pick.major}
        onPick={(m) => update({ collegeId: m.collegeId, major: m.name })}
        onClose={() => setSheet(null)}
      />

      {phase.kind === 'done' ? (
        <ImportedSheet
          courses={phase.courses}
          lost={phase.lost}
          lostReason="notPicked"
          short={win.height < SHORT_WINDOW}
          notice={
            (phase.saved
              ? tr(
                  `هذه المقررات من نسخة محفوظة، آخر تحديث لها ${savedAgo(phase.saved.savedAt)}، فقد تكون حالة الشعب تغيّرت. `,
                  `These courses come from a saved copy, last updated ${savedAgo(phase.saved.savedAt)}, so sections may have changed. `,
                )
              : '') + examNotice(phase.courses)
          }
          onDone={() => router.dismissTo('/timetable')}
          onAgain={() => setPhase({ kind: 'pick', all: phase.all, term: phase.term, saved: phase.saved, readTimes: phase.readTimes })}
          againLabel={tr('تغيير المقررات', 'Change the courses')}
        />
      ) : null}
    </SafeAreaView>
  );
}

/** KSU: the ticked courses' times, read one section at a time. */
/** "قراءة أوقات الشعب: 12 من 40", with a bar; also the sign-in import's (app/import.tsx), with its own note. */
export function TimesProgress({ done, total, note }: { done: number; total: number; note?: string }) {
  const share = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <View style={styles.progress} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
        <View style={[styles.stepDot, { backgroundColor: colors.accentSoft }]}>
          <Icon name="refresh" size={13} color={colors.accent} />
        </View>
        <AppText size={13.5} weight="semibold" style={{ flex: 1 }}>
          {total > 0
            ? tr(`قراءة أوقات الشعب: ${done} من ${total}`, `Reading the section times: ${done} of ${total}`)
            : tr('قراءة أوقات الشعب…', 'Reading the section times…')}
        </AppText>
      </View>
      <View style={styles.bar}>
        <View style={[styles.barFill, { width: `${Math.round(share * 100)}%` }]} />
      </View>
      <AppText size={12} color={colors.muted}>
        {note ??
          tr('هذه الجامعة تعطي وقت كل شعبة على حدة، فنقرأ أوقات مقرراتك المختارة فقط.', 'This university gives each section’s time on its own, so we read only your chosen courses’ times.')}
      </AppText>
    </View>
  );
}

export function Field({
  icon,
  label,
  value,
  placeholder,
  warn,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  value: string;
  placeholder?: boolean;
  warn?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.field,
        { flexDirection: row },
        warn && { backgroundColor: colors.warningSoft },
        pressed && { backgroundColor: colors.surfaceMuted },
      ]}>
      <View style={[styles.fieldIcon, warn && { backgroundColor: colors.surface }]}>
        <Icon name={icon} size={18} color={warn ? colors.warning : colors.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText size={11.5} weight="medium" color={colors.faint}>
          {label}
        </AppText>
        <AppText size={14.5} weight="semibold" color={placeholder ? colors.placeholder : colors.text} numberOfLines={2}>
          {value}
        </AppText>
      </View>
      <View style={disabled ? { opacity: 0.4 } : undefined}>
        <Icon name="chevronDown" size={18} color={colors.faint} />
      </View>
    </Pressable>
  );
}

export function Note({ icon, tone, children }: { icon: IconName; tone?: 'warn' | 'danger'; children: string }) {
  const [bg, fg] = tone === 'danger' ? [colors.dangerSoft, colors.danger] : tone === 'warn' ? [colors.warningSoft, colors.warning] : [colors.surfaceMuted, colors.muted];
  return (
    <View style={[styles.note, { flexDirection: row, backgroundColor: bg }]} accessibilityLiveRegion="polite">
      <Icon name={icon} size={16} color={fg} />
      <AppText size={12.5} color={fg} style={{ flex: 1 }}>
        {children}
      </AppText>
    </View>
  );
}

function Progress({ step, termLabel }: { step: GuestStep; termLabel: string }) {
  const steps = [
    tr('فتح صفحة المقررات المطروحة', 'Opening the offered courses page'),
    tr('اختيار المقر والدرجة والتخصص', 'Choosing the campus, degree and major'),
    termLabel ? tr(`قراءة مقررات ${termLabel}`, `Reading the ${termLabel} courses`) : tr('قراءة المقررات', 'Reading the courses'),
  ];
  return (
    <View style={styles.progress} accessibilityLiveRegion="polite">
      {steps.map((text, i) => {
        const done = i + 1 < step;
        const now = i + 1 === step;
        return (
          <View key={i} style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
            <View style={[styles.stepDot, { backgroundColor: done ? colors.successSoft : now ? colors.accentSoft : colors.surfaceMuted }]}>
              {done ? <Icon name="check" size={13} color={colors.success} strokeWidth={3} /> : now ? <Icon name="refresh" size={13} color={colors.accent} /> : null}
            </View>
            <AppText size={13.5} weight={now ? 'semibold' : 'regular'} color={now ? colors.text : colors.muted} style={{ flex: 1 }}>
              {text}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

export function OptionSheet({
  visible,
  title,
  options,
  value,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  options: GuestOption[];
  value: string;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  return (
    <PickerSheet visible={visible} title={title} onClose={onClose} closeLabel={tr('إغلاق', 'Close')}>
      <View style={[styles.list, { marginBottom: 8 }]}>
        {options.map((o, i) => (
          <View key={`${o.value}-${i}`}>
            {i > 0 ? <View style={styles.divider} /> : null}
            <Choice
              label={o.label}
              selected={o.value === value}
              onPress={() => {
                onPick(o.value);
                onClose();
              }}
            />
          </View>
        ))}
      </View>
    </PickerSheet>
  );
}

export function MajorSheet({
  visible,
  colleges,
  majors,
  collegeId,
  major,
  onPick,
  onClose,
}: {
  visible: boolean;
  colleges: GuestCollege[];
  majors: GuestMajor[];
  collegeId: string;
  major: string;
  onPick: (m: GuestMajor) => void;
  onClose: () => void;
}) {
  return (
    <PickerSheet visible={visible} title={tr('اختر التخصص', 'Choose the major')} onClose={onClose} closeLabel={tr('إغلاق', 'Close')}>
      <MajorList colleges={colleges} majors={majors} collegeId={collegeId} major={major} onPick={onPick} onClose={onClose} />
    </PickerSheet>
  );
}

/**
 * The sheet's search and list (mounted while the sheet is open, so each opening starts unfiltered).
 * Each college is a section that opens and closes; only the chosen major's college starts open, and
 * a search opens every college with a match (hiding the rest).
 */
function MajorList({
  colleges,
  majors,
  collegeId,
  major,
  onPick,
  onClose,
}: {
  colleges: GuestCollege[];
  majors: GuestMajor[];
  collegeId: string;
  major: string;
  onPick: (m: GuestMajor) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set(collegeId ? [collegeId] : []));
  const query = normalizeName(q);
  const groups = useMemo(() => {
    return colleges
      .map((c) => ({
        college: c,
        majors: majors.filter(
          (m) =>
            m.collegeId === c.id &&
            (!query || normalizeName(c.name).includes(query) || normalizeName(m.name).includes(query) || normalizeName(m.label ?? '').includes(query)),
        ),
      }))
      .filter((g) => g.majors.length > 0);
  }, [colleges, majors, query]);
  // One college (a small college's own name, or none): its majors without a heading to open first.
  const single = groups.length === 1;
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <View style={[styles.search, { flexDirection: row }]}>
        <Icon name="search" size={18} color={colors.faint} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={tr('ابحث عن كلية أو تخصص', 'Search for a college or major')}
          placeholderTextColor={colors.placeholder}
          style={[styles.searchInput, { textAlign: textStart }]}
          accessibilityLabel={tr('بحث', 'Search')}
          returnKeyType="search"
        />
      </View>
      {groups.length === 0 ? (
        <AppText size={13} color={colors.muted} align="center" style={{ paddingVertical: 24 }}>
          {tr('لا توجد نتائج', 'No results')}
        </AppText>
      ) : (
        <View style={[styles.list, { marginBottom: 8 }]}>
          {groups.map((g, gi) => {
            const expanded = !!query || single || open.has(g.college.id);
            return (
              <View key={g.college.id}>
                <Pressable
                  onPress={() => toggle(g.college.id)}
                  disabled={!!query || single}
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  style={[styles.collegeHead, gi > 0 && styles.collegeGap, { flexDirection: row }]}>
                  <AppText size={13.5} weight="bold" color={colors.muted} style={{ flex: 1 }}>
                    {g.college.name || tr('التخصصات', 'Majors')}
                  </AppText>
                  <AppText size={11.5} color={colors.faint}>
                    {majorsLabel(g.majors.length)}
                  </AppText>
                  {!query && !single ? <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={18} color={colors.faint} /> : null}
                </Pressable>
                {expanded
                  ? g.majors.map((m, i) => (
                      <View key={`${m.collegeId}-${m.index}`}>
                        {i > 0 ? <View style={styles.divider} /> : null}
                        <Choice
                          label={m.label ?? m.name}
                          selected={m.collegeId === collegeId && m.name === major}
                          onPress={() => {
                            onPick(m);
                            onClose();
                          }}
                        />
                      </View>
                    ))
                  : null}
              </View>
            );
          })}
        </View>
      )}
    </>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={({ pressed }) => [
        styles.choice,
        { flexDirection: row },
        selected && { backgroundColor: colors.accentTint },
        pressed && { backgroundColor: colors.surfaceMuted },
      ]}>
      <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={3} /> : null}</View>
      <AppText size={14} weight={selected ? 'semibold' : 'regular'} color={selected ? colors.accentDark : colors.text} style={{ flex: 1 }}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  body: { padding: 16, gap: 14 },
  side: { paddingHorizontal: 6 },
  group: { borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  divider: { height: 1, backgroundColor: colors.border },
  field: { alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  fieldIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.accentTint, alignItems: 'center', justifyContent: 'center' },
  note: { gap: 8, padding: 12, borderRadius: 14, alignItems: 'flex-start' },
  progress: { gap: 10, padding: 14, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  stepDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceMuted, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  savedCard: { gap: 10, padding: 14, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'flex-start' },
  bottom: { gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  list: { borderRadius: 18, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  collegeHead: { alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: colors.surfaceMuted },
  collegeGap: { borderTopWidth: 1, borderTopColor: colors.border },
  choice: { alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  search: { alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.inputBg, marginBottom: 10 },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text, fontFamily: 'IBMPlexSansArabic_400Regular' },
});
