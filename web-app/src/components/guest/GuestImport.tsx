/**
 * «استيراد المقررات»: the offered courses of any major, read from a university's public page with no
 * sign-in, as the app's «بدون تسجيل الدخول» import does (mobile-app/src/components/GuestImport.tsx):
 *   1. the university (UniversityGrid)
 *   2. campus, degree, major and term, each starting empty; «جلب المقررات»
 *   3. the courses, by level of the study plan (PlanStep); nothing ticked imports them all
 *   4. what came in
 * The reads go through the QU Student server (lib/guestImport.ts). Picking a major already reads its
 * page (that is where the term list comes from), so «جلب المقررات» usually answers at once. For QU,
 * when stu-gate can't be read, the server's saved copy is offered (ask first). KSU's list has no
 * lecture times: they are read after the courses are chosen, for those only.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icon';
import { useTimetable } from '../../contexts/TimetableContext';
import type { Course } from '../../types';
import { isManualCourse } from '../../lib/courseList';
import {
  failureOf,
  ImportError,
  lastUniversity,
  loadBackupCourses,
  loadBackupDirectory,
  loadCourses,
  loadLists,
  loadMajors,
  loadPlan,
  loadTimes,
  normalizeName,
  pickedBefore,
  planCode,
  QU_ID,
  rememberPicked,
  rememberUniversity,
  type BackupCourses,
  type BackupDirectory,
  type Failure,
  type GuestCollege,
  type GuestMajor,
  type GuestOption,
  type GuestPick,
  type Lists,
  type Majors,
  type OfferedCourses,
  type Plan,
  type University,
  viaApp,
} from '../../lib/guestImport';
import { StoreLinks } from '../AppPromo';
import PlanStep from './PlanStep';
import UniversityGrid, { UniversityLogo } from './UniversityGrid';
import { coursesCount, failureText, savedAgo, sectionsCount, useTr, type Tr } from './words';
import './GuestImport.css';

const EMPTY_PICK: GuestPick = { campus: '', degree: '', collegeId: '', major: '', term: '' };

type Load<T> = { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error'; failure: Failure };
/** Sections from the server's backup copy (QU), not read from QU just now */
interface Saved {
  savedAt: number;
  terms: GuestOption[];
  plan: Plan | null;
}
type Phase =
  | { kind: 'idle' }
  | { kind: 'loading' }
  /** The university couldn't be read; `backup` (QU only): the server's copy to offer instead */
  | { kind: 'error'; failure: Failure; backup?: BackupCourses | null }
  | { kind: 'empty'; term: string }
  /** «اختر المقررات»; `progress`/`problem`: KSU's times being read, or what went wrong */
  | { kind: 'pick'; all: Course[]; term: string; saved?: Saved; needsTimes?: boolean; progress?: { done: number; total: number } | null; problem?: string | null }
  | { kind: 'done'; courses: Course[]; all: Course[]; term: string; saved?: Saved; needsTimes?: boolean };

/** Courses added by hand: an import keeps them */
const isManual = isManualCourse;
const keyOf = (uni: string, p: GuestPick) => [uni, p.campus, p.degree, p.collegeId, p.major, p.term].join('|');
const labelOf = (list: GuestOption[] | undefined, value: string) => list?.find((o) => o.value === value)?.label ?? '';

interface Props {
  /** The website's offered courses list now */
  courses: Course[];
  onClose: () => void;
  /** The new list: the imported sections, plus the courses added by hand */
  onImported: (courses: Course[]) => void;
  /** «اختيار الشعب»: closes this and opens the offered courses */
  onShowCourses: () => void;
}

const GuestImport: React.FC<Props> = ({ courses: current, onClose, onImported, onShowCourses }) => {
  const tr = useTr();
  const { timetable } = useTimetable();
  const [lastId] = useState(lastUniversity);
  const [uni, setUni] = useState<University | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div className="qs-modal-overlay" onClick={onClose}>
      <div className="qs-modal gi-modal" role="dialog" aria-modal="true" aria-labelledby="gi-title" onClick={(e) => e.stopPropagation()}>
        {uni && viaApp(uni) ? (
          <InTheApp university={uni} onChangeUniversity={() => setUni(null)} onClose={onClose} />
        ) : uni ? (
          <Fields
            key={uni.id}
            university={uni}
            current={current}
            timetable={timetable.map((e) => e.course)}
            onChangeUniversity={() => setUni(null)}
            onClose={onClose}
            onImported={onImported}
            onShowCourses={onShowCourses}
          />
        ) : (
          <>
            <Header title={tr('استيراد المقررات', 'Import courses')} onClose={onClose} />
            <div className="gi-body">
              <UniversityGrid
                lastId={lastId}
                onPick={(u) => {
                  rememberUniversity(u.id);
                  setUni(u);
                }}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};

function Header({ title, onBack, onClose }: { title: string; onBack?: () => void; onClose: () => void }) {
  const tr = useTr();
  return (
    <div className="qs-modal-header gi-header">
      {onBack ? (
        <button type="button" className="qs-icon-btn gi-back" onClick={onBack} aria-label={tr('رجوع', 'Back')} title={tr('رجوع', 'Back')}>
          <Icon name="arrowBack" size={20} />
        </button>
      ) : null}
      <h2 id="gi-title">{title}</h2>
      <button type="button" className="qs-btn qs-btn-ghost qs-btn-sm" onClick={onClose}>
        {tr('إغلاق', 'Close')}
      </button>
    </div>
  );
}

function Note({ icon = 'info', tone, children }: { icon?: React.ComponentProps<typeof Icon>['name']; tone?: 'warn' | 'danger'; children: React.ReactNode }) {
  return (
    <div className={`gi-note${tone ? ` is-${tone}` : ''}`} aria-live="polite">
      <Icon name={icon} size={16} />
      <span>{children}</span>
    </div>
  );
}

/**
 * A university the website can't read (its portal refuses the QU Student server) but the app can,
 * from the student's phone: where to get the app.
 */
function InTheApp({ university: uni, onChangeUniversity, onClose }: { university: University; onChangeUniversity: () => void; onClose: () => void }) {
  const tr = useTr();
  return (
    <>
      <Header title={tr('استيراد المقررات', 'Import courses')} onBack={onChangeUniversity} onClose={onClose} />
      <div className="gi-body">
        <div className="gi-chosen">
          <UniversityLogo id={uni.id} size="sm" />
          <span className="gi-chosen-name">{tr(uni.name, uni.nameEn)}</span>
          <button type="button" className="qs-btn qs-btn-text qs-btn-sm" onClick={onChangeUniversity}>
            {tr('تغيير', 'Change')}
          </button>
        </div>
        <div className="gi-app">
          <span className="gi-app-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="6" y="2.5" width="12" height="19" rx="3" />
              <path d="M10.5 18.5h3" />
            </svg>
          </span>
          <h3 className="gi-app-title">{tr(`استورد مقررات ${uni.name} من تطبيق QU Student`, `Import ${uni.nameEn} courses in the QU Student app`)}</h3>
          <p className="gi-app-text">
            {tr(
              'موقع الجامعة لا يسمح للموقع بقراءة مقرراتها، لكن التطبيق يقرؤها من جوالك مباشرة، بدون تسجيل الدخول. حمّل التطبيق، ثم اختر «استيراد المقررات» وجامعتك.',
              'The university’s website doesn’t let this site read its courses, but the app reads them straight from your phone, no sign-in needed. Get the app, then choose “Import courses” and your university.',
            )}
          </p>
          <StoreLinks className="gi-app-stores" />
        </div>
      </div>
    </>
  );
}

/** Steps 2–4 for the chosen university. */
function Fields({
  university: uni,
  current,
  timetable,
  onChangeUniversity,
  onClose,
  onImported,
  onShowCourses,
}: {
  university: University;
  current: Course[];
  timetable: Course[];
  onChangeUniversity: () => void;
  onClose: () => void;
  onImported: (courses: Course[]) => void;
  onShowCourses: () => void;
}) {
  const tr = useTr();
  const isQu = uni.id === QU_ID;
  /** Courses with a section in the timetable: they start ticked, and a partial import keeps them */
  const inTimetable = useMemo(() => new Set(timetable.filter((c) => !isManual(c)).map((c) => planCode(c.code))), [timetable]);
  /** The term's offered sections, plus the list's sections of timetable courses this major doesn't offer */
  const withKept = (offered: Course[]): Course[] => {
    const here = new Set(offered.map((c) => planCode(c.code)));
    return [...offered, ...current.filter((c) => !isManual(c) && inTimetable.has(planCode(c.code)) && !here.has(planCode(c.code)))];
  };

  const [pick, setPick] = useState<GuestPick>(EMPTY_PICK);
  const [listsRead, setListsRead] = useState<Load<Lists>>({ kind: 'loading' });
  const [majorsRead, setMajorsRead] = useState<{ key: string; load: Load<Majors> } | null>(null);
  const [termsRead, setTermsRead] = useState<{ key: string; load: Load<GuestOption[]> } | null>(null);
  const [planRead, setPlanRead] = useState<{ key: string; plan: Plan | null } | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [majorList, setMajorList] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState(pickedBefore);
  /** The reads of a major and term, shared by the term list and «جلب المقررات» */
  const reading = useRef(new Map<string, Promise<OfferedCourses>>());
  /** False once the window is closed: a times read still running then imports nothing */
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  /** QU only: the server's copy of the lists, read once when QU can't be */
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

  const lists = listsRead.kind === 'ready' ? listsRead.value : null;
  const campusLabel = labelOf(lists?.campuses, pick.campus);
  const degreeLabel = labelOf(lists?.degrees, pick.degree);
  const listKey = `${pick.campus}|${pick.degree}`;
  const majorKey = [pick.campus, pick.degree, pick.collegeId, pick.major].join('|');
  const savedKey = `${uni.id}|${majorKey}`;
  const majors: Load<Majors> = majorsRead?.key === listKey ? majorsRead.load : { kind: 'loading' };
  const majorsHere = majors.kind === 'ready' ? majors.value : null;
  const terms: Load<GuestOption[]> = termsRead?.key === majorKey ? termsRead.load : { kind: 'loading' };
  // A university without a term list shows one term, sometimes without a name.
  const termList = terms.kind === 'ready' ? terms.value.map((t) => (t.label ? t : { ...t, label: tr('الفصل الحالي', 'Current term') })) : undefined;
  const termLabel = labelOf(termList, pick.term);
  const collegeName = majorsHere?.colleges.find((c) => c.id === pick.collegeId)?.name ?? '';
  const majorShown = majorsHere?.majors.find((m) => m.collegeId === pick.collegeId && m.name === pick.major);
  const majorName = pick.major ? `${collegeName} · ${majorShown?.label ?? pick.major}`.replace(/^ · /, '') : '';

  /** Reads the pick's sections once: a second ask for the same pick waits for the same read. */
  const read = useCallback(
    (p: GuestPick): Promise<OfferedCourses> => {
      const key = keyOf(uni.id, p);
      const running = reading.current.get(key);
      if (running) return running;
      const promise = loadCourses(uni, p, campusLabel);
      reading.current.set(key, promise);
      promise.then(
        // An empty term resolves to a real one: the same read answers for it.
        (r) => r.term !== p.term && reading.current.set(keyOf(uni.id, { ...p, term: r.term }), promise),
        () => reading.current.delete(key),
      );
      return promise;
    },
    [uni, campusLabel],
  );

  // The campus and degree lists (QU: the server's copy when QU can't be read).
  useEffect(() => {
    let live = true;
    setListsRead({ kind: 'loading' });
    loadLists(uni)
      .catch(async (e) => {
        const dir = isQu ? await directory() : null;
        if (!dir) throw e;
        return { campuses: dir.campuses, degrees: dir.degrees };
      })
      .then(
        (value) => live && setListsRead({ kind: 'ready', value }),
        (e) => live && setListsRead({ kind: 'error', failure: failureOf(e) }),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uni.id, attempt]);

  // The majors of the campus and degree.
  useEffect(() => {
    if (!pick.campus || !pick.degree) return;
    let live = true;
    const key = listKey;
    loadMajors(uni, pick.campus, pick.degree)
      .catch(async (e) => {
        const found = isQu ? (await directory())?.majors[key] : undefined;
        if (!found) throw e;
        return found;
      })
      .then(
        (value) => {
          if (!live) return;
          setMajorsRead({ key, load: { kind: 'ready', value } });
          // A major this campus and degree don't offer is dropped.
          setPick((p) => (p.major && !value.majors.some((m) => m.collegeId === p.collegeId && m.name === p.major) ? { ...p, collegeId: '', major: '', term: '' } : p));
        },
        (e) => live && setMajorsRead({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uni.id, pick.campus, pick.degree, attempt]);

  // The picked major's terms (its page is read now, so «جلب المقررات» is quick).
  useEffect(() => {
    if (!pick.major) return;
    let live = true;
    const key = majorKey;
    read(pick)
      .catch(async (e) => {
        // QU can't be read: the terms of the server's copy (its sections are used only if the student agrees).
        const backup = isQu ? await loadBackupCourses(pick) : null;
        if (!backup) throw e;
        return backup;
      })
      .then(
        (r) => live && setTermsRead({ key, load: { kind: 'ready', value: r.terms } }),
        (e) => live && setTermsRead({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
    // The term is chosen from this list, so a new term doesn't read the list again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [majorKey, attempt]);

  // The picked major's study plan, read in the background (no plan: null).
  useEffect(() => {
    if (!pick.major || !degreeLabel) return;
    let live = true;
    const key = majorKey;
    void loadPlan(uni, pick, degreeLabel, collegeName).then((plan) => live && setPlanRead({ key, plan }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [majorKey, degreeLabel]);
  const plan = planRead?.key === majorKey ? planRead.plan : undefined;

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
    try {
      const r = await read(p);
      if (r.term !== p.term) setPick((cur) => ({ ...cur, term: r.term }));
      if (r.courses.length === 0) {
        setPhase({ kind: 'empty', term: r.term });
        return;
      }
      setPhase({ kind: 'pick', all: r.courses, term: r.term, needsTimes: r.needsTimes });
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

  /** The server's copy (QU), after the student chose it. */
  const takeBackup = (backup: BackupCourses) => {
    setPick((p) => ({ ...p, term: backup.term }));
    setPhase({ kind: 'pick', all: backup.courses, term: backup.term, saved: { savedAt: backup.savedAt, terms: backup.terms, plan: backup.plan } });
  };

  /** «تحديث» on the saved copy: QU again; true when it answered. */
  const refreshFromQu = async (term: string): Promise<boolean> => {
    reading.current.clear();
    try {
      const r = await read({ ...pick, term });
      if (!r.courses.length) return false;
      setTermsRead({ key: majorKey, load: { kind: 'ready', value: r.terms } });
      setPick((p) => ({ ...p, term: r.term }));
      setPhase({ kind: 'pick', all: r.courses, term: r.term, needsTimes: r.needsTimes });
      return true;
    } catch {
      return false;
    }
  };

  const retry = () => {
    reading.current.clear();
    setPhase({ kind: 'idle' });
    setMajorsRead((r) => (r?.load.kind === 'error' ? null : r));
    setTermsRead((r) => (r?.load.kind === 'error' ? null : r));
    setAttempt((n) => n + 1);
  };

  /** Imports the ticked courses (all when none is ticked); for KSU, after reading their times. */
  const importPicked = async (codes: string[]) => {
    if (phase.kind !== 'pick') return;
    const at = phase;
    const all = withKept(at.all);
    const wanted = new Set(codes);
    let chosen = codes.length ? all.filter((c) => wanted.has(planCode(c.code))) : all;
    if (at.needsTimes) {
      const fromRead = new Set(at.all.map((c) => c.id));
      const needing = chosen.filter((c) => fromRead.has(c.id) && !c.days.length && !c.startTime);
      if (needing.length) {
        setPhase({ ...at, progress: { done: 0, total: needing.length }, problem: null });
        try {
          const r = await loadTimes(uni, { ...pick, term: at.term }, campusLabel, needing, (done, total) => {
            if (alive.current) setPhase((ph) => (ph.kind === 'pick' ? { ...ph, progress: { done, total } } : ph));
          });
          if (!alive.current) return;
          if (r.missing > 0) {
            setPhase({
              ...at,
              progress: null,
              problem: tr(
                `تعذّر قراءة أوقات ${sectionsCount(tr, r.missing)} من موقع الجامعة. حاول مرة أخرى.`,
                `Could not read the times of ${sectionsCount(tr, r.missing)} from the university website. Try again.`,
              ),
            });
            return;
          }
          const timed = new Map(r.courses.map((c) => [c.id, c]));
          chosen = chosen.map((c) => timed.get(c.id) ?? c);
        } catch (e) {
          if (!alive.current) return;
          setPhase({ ...at, progress: null, problem: failureText(tr, e instanceof ImportError ? e.kind : 'portal') });
          return;
        }
      }
    }
    const next = { ...picked, [savedKey]: codes };
    setPicked(next);
    rememberPicked(next);
    const imported = chosen.map((c, i) => ({ ...c, __originalIndex: i }));
    onImported([...imported, ...current.filter(isManual)]);
    setPhase({ kind: 'done', courses: chosen, all: at.all, term: at.term, saved: at.saved, needsTimes: at.needsTimes });
  };

  /* ── What shows ── */

  if (majorList && majorsHere) {
    return (
      <>
        <Header title={tr('اختر التخصص', 'Choose the major')} onBack={() => setMajorList(false)} onClose={onClose} />
        <MajorList
          colleges={majorsHere.colleges}
          majors={majorsHere.majors}
          collegeId={pick.collegeId}
          major={pick.major}
          onPick={(m) => {
            update({ collegeId: m.collegeId, major: m.name });
            setMajorList(false);
          }}
        />
      </>
    );
  }

  if (phase.kind === 'pick') {
    const saved = phase.saved;
    return (
      <>
        <Header title={tr('اختر المقررات', 'Choose the courses')} onBack={phase.progress ? undefined : () => setPhase({ kind: 'idle' })} onClose={onClose} />
        <PlanStep
          major={majorShown?.label ?? pick.major}
          termLabel={labelOf(termList, phase.term) || labelOf(saved?.terms, phase.term)}
          courses={withKept(phase.all)}
          plan={plan !== undefined ? (plan ?? saved?.plan ?? null) : saved ? saved.plan : undefined}
          initial={picked[savedKey] ?? []}
          inTimetable={inTimetable}
          savedAgo={saved ? savedAgo(tr, saved.savedAt) : undefined}
          onRefresh={saved ? () => refreshFromQu(phase.term) : undefined}
          progress={phase.progress}
          problem={phase.problem}
          onImport={(codes) => void importPicked(codes)}
        />
      </>
    );
  }

  if (phase.kind === 'done') {
    return (
      <Done
        tr={tr}
        university={uni}
        courses={phase.courses}
        saved={phase.saved}
        onAgain={() => setPhase({ kind: 'pick', all: phase.all, term: phase.term, saved: phase.saved, needsTimes: phase.needsTimes })}
        onShowCourses={onShowCourses}
        onClose={onClose}
      />
    );
  }

  const loading = phase.kind === 'loading';
  const backup = phase.kind === 'error' ? phase.backup : null;
  const pageFailure = listsRead.kind === 'error' ? listsRead.failure : majors.kind === 'error' && pick.campus && pick.degree ? majors.failure : null;
  const failure = phase.kind === 'error' ? phase.failure : pageFailure;
  /** After an empty term: the other term to try, if there is one */
  const otherTerm = phase.kind === 'empty' ? termList?.find((t) => t.value !== phase.term) : undefined;
  const listsLoading = listsRead.kind === 'loading';

  return (
    <>
      <Header title={tr('بدون تسجيل الدخول', 'Without signing in')} onBack={onChangeUniversity} onClose={onClose} />
      <div className="gi-body">
        <p className="gi-lead">{tr('اختر تخصصك، ونجلب المقررات المطروحة من موقع الجامعة.', 'Choose your major, and we bring its offered courses from the university website.')}</p>

        <div className="gi-chosen">
          <UniversityLogo id={uni.id} size="sm" />
          <span className="gi-chosen-name">{tr(uni.name, uni.nameEn)}</span>
          <button type="button" className="qs-btn qs-btn-text qs-btn-sm" onClick={onChangeUniversity}>
            {tr('تغيير', 'Change')}
          </button>
        </div>

        <div className="gi-fields">
          <SelectField
            icon="mapPin"
            label={tr('المقر', 'Campus')}
            value={pick.campus}
            options={lists?.campuses ?? []}
            placeholder={listsLoading ? tr('جارٍ التحميل…', 'Loading…') : tr('اختر المقر', 'Choose the campus')}
            disabled={!lists || loading}
            onChange={(campus) => update({ campus })}
          />
          <SelectField
            icon="layers"
            label={tr('الدرجة العلمية', 'Degree')}
            value={pick.degree}
            options={lists?.degrees ?? []}
            placeholder={listsLoading ? tr('جارٍ التحميل…', 'Loading…') : tr('اختر الدرجة العلمية', 'Choose the degree')}
            disabled={!lists || loading}
            onChange={(degree) => update({ degree })}
          />
          <div className="gi-field">
            <span className="gi-field-icon">
              <Icon name="book" size={18} />
            </span>
            <span className="gi-field-main">
              <span className="gi-field-label">{tr('التخصص', 'Major')}</span>
              <button
                type="button"
                className={`gi-field-button${majorName ? '' : ' is-placeholder'}`}
                disabled={!majorsHere?.majors.length || loading}
                onClick={() => setMajorList(true)}
              >
                <span>
                  {majorName ||
                    (!pick.campus || !pick.degree
                      ? tr('اختر المقر والدرجة أولًا', 'Choose the campus and degree first')
                      : majorsHere
                        ? majorsHere.majors.length
                          ? tr('اختر التخصص', 'Choose the major')
                          : tr('لا توجد تخصصات لهذا المقر والدرجة', 'No majors for this campus and degree')
                        : majors.kind === 'error'
                          ? tr('تعذّر تحميل التخصصات', 'Could not load the majors')
                          : tr('جارٍ التحميل…', 'Loading…'))}
                </span>
                <Icon name="chevronDown" size={18} />
              </button>
            </span>
          </div>
          <SelectField
            icon="calendar"
            label={tr('الفصل الدراسي', 'Term')}
            value={pick.term}
            options={termList ?? []}
            placeholder={
              !pick.major
                ? tr('اختر التخصص أولًا', 'Choose the major first')
                : terms.kind === 'error'
                  ? tr('تعذّر تحميل الفصول', 'Could not load the terms')
                  : termList
                    ? tr('اختر الفصل الدراسي', 'Choose the term')
                    : tr('جارٍ التحميل…', 'Loading…')
            }
            warn={phase.kind === 'empty'}
            disabled={!termList || loading}
            onChange={(term) => update({ term })}
          />
        </div>

        {loading ? (
          <Note icon="refresh">{termLabel ? tr(`جارٍ قراءة مقررات ${termLabel} من موقع الجامعة…`, `Reading the ${termLabel} courses from the university website…`) : tr('جارٍ قراءة المقررات…', 'Reading the courses…')}</Note>
        ) : backup ? (
          <>
            <Note icon="wifiOff" tone="danger">
              {tr('تعذّر الوصول إلى موقع الجامعة الآن.', 'The university website can’t be reached right now.')}
            </Note>
            <div className="gi-saved">
              <Icon name="cloud" size={18} />
              <div className="gi-saved-text">
                <strong>{tr('توجد نسخة محفوظة من مقررات هذا التخصص', 'There’s a saved copy of this major’s courses')}</strong>
                <span>{tr(`آخر تحديث لها ${savedAgo(tr, backup.savedAt)}`, `Last updated ${savedAgo(tr, backup.savedAt)}`)}</span>
              </div>
            </div>
          </>
        ) : failure ? (
          <Note icon={failure === 'network' ? 'wifiOff' : 'alert'} tone="danger">
            {failureText(tr, failure) +
              (isQu && phase.kind === 'error' && failure !== 'noMajor' && failure !== 'closed' && failure !== 'busy'
                ? tr(' ولا توجد نسخة محفوظة لهذا التخصص من آخر 14 يومًا.', ' There’s no saved copy of this major from the last 14 days.')
                : '')}
          </Note>
        ) : phase.kind === 'empty' ? (
          <Note icon="alert" tone="warn">
            {tr(
              `لا توجد مقررات مطروحة لـ${majorShown?.label ?? pick.major} في ${labelOf(termList, phase.term) || tr('هذا الفصل', 'this term')}.${otherTerm ? ` جرّب ${otherTerm.label}.` : ' قد لا تكون الجامعة نشرت الشعب بعد.'}`,
              `No offered courses for ${majorShown?.label ?? pick.major} in ${labelOf(termList, phase.term) || 'this term'}.${otherTerm ? ` Try ${otherTerm.label}.` : ' The university may not have published its sections yet.'}`,
            )}
          </Note>
        ) : (
          <Note>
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
      </div>

      <div className="gi-footer gi-footer-row">
        {backup ? (
          <>
            <button type="button" className="qs-btn qs-btn-primary qs-btn-lg gi-main-btn" onClick={() => takeBackup(backup)}>
              <Icon name="cloud" size={20} />
              {tr(`استخدام نسخة ${savedAgo(tr, backup.savedAt)}`, `Use the copy from ${savedAgo(tr, backup.savedAt)}`)}
            </button>
            <button type="button" className="qs-btn qs-btn-outline qs-btn-lg" onClick={retry}>
              <Icon name="refresh" size={18} />
              {tr('إعادة المحاولة', 'Try again')}
            </button>
          </>
        ) : failure ? (
          <button type="button" className="qs-btn qs-btn-primary qs-btn-lg gi-main-btn" onClick={retry}>
            <Icon name="refresh" size={20} />
            {tr('إعادة المحاولة', 'Try again')}
          </button>
        ) : otherTerm ? (
          <button
            type="button"
            className="qs-btn qs-btn-primary qs-btn-lg gi-main-btn"
            onClick={() => {
              const next = { ...pick, term: otherTerm.value };
              setPick(next);
              void fetchCourses(next);
            }}
          >
            <Icon name="download" size={20} />
            {tr(`جلب مقررات ${otherTerm.label}`, `Get the ${otherTerm.label} courses`)}
          </button>
        ) : (
          <button
            type="button"
            className="qs-btn qs-btn-primary qs-btn-lg gi-main-btn"
            disabled={loading || !pick.campus || !pick.degree || !pick.major || !pick.term || !lists}
            onClick={() => void fetchCourses()}
          >
            {loading ? <span className="gi-spinner is-light" aria-hidden="true" /> : <Icon name="download" size={20} />}
            {loading ? tr('جارٍ جلب المقررات…', 'Getting the courses…') : tr('جلب المقررات', 'Get the courses')}
          </button>
        )}
      </div>
    </>
  );
}

function SelectField({
  icon,
  label,
  value,
  options,
  placeholder,
  warn,
  disabled,
  onChange,
}: {
  icon: React.ComponentProps<typeof Icon>['name'];
  label: string;
  value: string;
  options: GuestOption[];
  placeholder: string;
  warn?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const id = `gi-${icon}`;
  return (
    <div className={`gi-field${warn ? ' is-warn' : ''}`}>
      <span className="gi-field-icon">
        <Icon name={icon} size={18} />
      </span>
      <span className="gi-field-main">
        <label className="gi-field-label" htmlFor={id}>
          {label}
        </label>
        <select id={id} className={`gi-select${value ? '' : ' is-placeholder'}`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>
            {placeholder}
          </option>
          {options.map((o, i) => (
            <option key={`${o.value}-${i}`} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}

/**
 * «اختر التخصص»: a search, and each college as a section that opens and closes. Only the chosen
 * major's college starts open; a search opens every college with a match (hiding the rest).
 */
function MajorList({
  colleges,
  majors,
  collegeId,
  major,
  onPick,
}: {
  colleges: GuestCollege[];
  majors: GuestMajor[];
  collegeId: string;
  major: string;
  onPick: (m: GuestMajor) => void;
}) {
  const tr = useTr();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set(collegeId ? [collegeId] : []));
  const query = normalizeName(q);
  const groups = useMemo(() => {
    const byCollege = colleges
      .map((c) => ({ college: c, majors: majors.filter((m) => m.collegeId === c.id) }))
      .filter((g) => g.majors.length > 0);
    // Majors whose college isn't listed (some portals) go in a group of their own.
    const listed = new Set(colleges.map((c) => c.id));
    const loose = majors.filter((m) => !listed.has(m.collegeId));
    if (loose.length) byCollege.push({ college: { id: '', name: tr('تخصصات أخرى', 'Other majors') }, majors: loose });
    if (!query) return byCollege;
    return byCollege
      .map((g) => ({
        ...g,
        majors: normalizeName(g.college.name).includes(query) ? g.majors : g.majors.filter((m) => normalizeName(m.label ?? m.name).includes(query)),
      }))
      .filter((g) => g.majors.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colleges, majors, query]);

  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="gi-body">
      <label className="gi-search">
        <Icon name="search" size={18} />
        <input
          className="gi-search-input"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tr('ابحث باسم التخصص أو الكلية', 'Search by major or college')}
          aria-label={tr('بحث', 'Search')}
        />
      </label>
      {groups.length === 0 ? <div className="gi-empty-note">{tr('لا توجد نتائج', 'No results')}</div> : null}
      <div className="gi-groups">
        {groups.map((g) => {
          const opened = !!query || open.has(g.college.id) || groups.length === 1;
          return (
            <section key={g.college.id || 'loose'} className="gi-group">
              <div className="gi-group-head">
                <button type="button" className="gi-group-toggle" onClick={() => toggle(g.college.id)} aria-expanded={opened}>
                  <span className="gi-group-title">{g.college.name}</span>
                  <span className="gi-group-count">{g.majors.length}</span>
                  <Icon name={opened ? 'chevronUp' : 'chevronDown'} size={18} />
                </button>
              </div>
              {opened ? (
                <ul className="gi-items">
                  {g.majors.map((m) => {
                    const selected = m.collegeId === collegeId && m.name === major;
                    return (
                      <li key={`${m.collegeId}|${m.name}`}>
                        <button type="button" className={`gi-choice${selected ? ' is-selected' : ''}`} onClick={() => onPick(m)} aria-pressed={selected}>
                          <span>{m.label ?? m.name}</span>
                          {selected ? <Icon name="check" size={18} /> : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** What came in, and where to go next. */
function Done({
  tr,
  university,
  courses,
  saved,
  onAgain,
  onShowCourses,
  onClose,
}: {
  tr: Tr;
  university: University;
  courses: Course[];
  saved?: Saved;
  onAgain: () => void;
  onShowCourses: () => void;
  onClose: () => void;
}) {
  const byCode = useMemo(() => {
    const m = new Map<string, { code: string; name: string; sections: number }>();
    for (const c of courses) {
      const key = planCode(c.code);
      const had = m.get(key);
      if (had) had.sections++;
      else m.set(key, { code: c.code.replace(/\s+/g, ' ').trim(), name: c.name, sections: 1 });
    }
    return [...m.values()];
  }, [courses]);
  const isQu = university.id === QU_ID;
  const notices: string[] = [];
  if (saved) {
    notices.push(
      tr(
        `هذه المقررات من نسخة محفوظة، آخر تحديث لها ${savedAgo(tr, saved.savedAt)}، فقد تكون حالة الشعب تغيّرت.`,
        `These courses come from a saved copy, last updated ${savedAgo(tr, saved.savedAt)}, so sections may have changed.`,
      ),
    );
  }
  if (isQu) notices.push(tr('فترات الاختبار لا تظهر بدون تسجيل الدخول في جامعة القصيم.', 'At Qassim University, exam periods don’t show without signing in.'));
  else if (!courses.some((c) => c.finalExam)) notices.push(tr('لا تنشر الجامعة مواعيد الاختبارات في هذه الصفحة.', 'The university doesn’t publish exam dates on this page.'));
  if (courses.some((c) => !c.days.length || !c.startTime)) {
    notices.push(tr('بعض الشعب بلا وقت محاضرة في موقع الجامعة، فلا تظهر في الجدول الأسبوعي.', 'Some sections have no lecture time on the university website, so they don’t show on the weekly grid.'));
  }

  return (
    <>
      <Header title={tr('تم الاستيراد', 'Imported')} onClose={onClose} />
      <div className="gi-body gi-done">
        <div className="gi-done-head">
          <span className="gi-done-icon">
            <Icon name="check" size={26} />
          </span>
          <div>
            <strong>{tr(`استوردنا ${coursesCount(tr, byCode.length)}`, `Imported ${coursesCount(tr, byCode.length)}`)}</strong>
            <span>{tr(`${sectionsCount(tr, courses.length)} من ${university.name}`, `${sectionsCount(tr, courses.length)} from ${university.nameEn}`)}</span>
          </div>
        </div>
        {notices.map((n) => (
          <Note key={n}>{n}</Note>
        ))}
        <ul className="gi-done-list">
          {byCode.map((c) => (
            <li key={c.code}>
              <span className="gi-code" dir="ltr">
                {c.code}
              </span>
              <span className="gi-item-name">{c.name}</span>
              <span className="gi-item-meta">{sectionsCount(tr, c.sections)}</span>
            </li>
          ))}
        </ul>
        <p className="gi-lead">{tr('اختر الآن شعبة لكل مقرر من «المقررات المطروحة» لتظهر في جدولك.', 'Now pick a section for each course in “Offered Courses” to put it on your timetable.')}</p>
      </div>
      <div className="gi-footer gi-footer-row">
        <button type="button" className="qs-btn qs-btn-primary qs-btn-lg gi-main-btn" onClick={onShowCourses}>
          <Icon name="list" size={20} />
          {tr('اختيار الشعب', 'Pick sections')}
        </button>
        <button type="button" className="qs-btn qs-btn-outline qs-btn-lg" onClick={onAgain}>
          {tr('تغيير المقررات', 'Change the courses')}
        </button>
      </div>
    </>
  );
}

export default GuestImport;
