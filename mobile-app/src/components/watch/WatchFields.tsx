/**
 * The watch page's first step (app/watch.tsx): QU's campus, degree, major and term, as the
 * no-sign-in import asks them (the same fields and lists; the server's backup when QU can't be
 * read). The fields start from the page's current major, which the last no-sign-in import sets.
 * Picking the major reads its page at once (the term list comes from it), so «عرض المقررات» opens
 * the courses straight away.
 */
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Field, MajorSheet, Note, OptionSheet, failureText } from '@/components/GuestImport';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, IconButton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { loadBackupCourses, loadBackupDirectory } from '@/lib/portal/backup';
import { GuestError, loadGuestCourses, type GuestCollege, type GuestFailure, type GuestLists, type GuestMajor, type GuestOption } from '@/lib/portal/guest';
import { loadLists, loadMajors } from '@/lib/portal/offered';
import { QU_ID, universityById } from '@/lib/portal/universities';
import { row } from '@/lib/rtl';
import { sourceKey, type WatchSource } from '@/lib/sectionWatch';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';

const QU = universityById(QU_ID)!;

type Load<T> = { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error'; failure: GuestFailure };
const failureOf = (e: unknown): GuestFailure => (e instanceof GuestError ? e.kind : 'portal');
const labelOf = (list: GuestOption[] | undefined, value: string) => list?.find((o) => o.value === value)?.label ?? '';

/** The term's sections for a major, and its term list. */
export interface MajorRead {
  courses: Course[];
  term: string;
  terms: GuestOption[];
}

export function WatchFields({
  initial,
  onBack,
  onShow,
}: {
  initial: WatchSource | null;
  onBack: () => void;
  /** The page to watch from now on, with what it lists */
  onShow: (source: WatchSource, read: MajorRead) => void;
}) {
  const [campus, setCampus] = useState(initial?.campus ?? '');
  const [degree, setDegree] = useState(initial?.degree ?? '');
  const [pick, setPick] = useState({ collegeId: initial?.collegeId ?? '', major: initial?.major ?? '' });
  /** '' : the latest term, until the student picks one */
  const [term, setTerm] = useState(initial?.term ?? '');
  const [lists, setLists] = useState<Load<GuestLists>>({ kind: 'loading' });
  const [majors, setMajors] = useState<{ key: string; load: Load<{ colleges: GuestCollege[]; majors: GuestMajor[] }> } | null>(null);
  const [read, setRead] = useState<{ key: string; load: Load<MajorRead> } | null>(null);
  const [sheet, setSheet] = useState<'campus' | 'degree' | 'major' | 'term' | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    loadLists(QU)
      .catch(async (e) => {
        const dir = await loadBackupDirectory();
        if (!dir) throw e;
        return { campuses: dir.campuses, degrees: dir.degrees };
      })
      .then(
        (value) => live && setLists({ kind: 'ready', value }),
        (e) => live && setLists({ kind: 'error', failure: failureOf(e) }),
      );
    return () => {
      live = false;
    };
  }, [attempt]);

  const majorsKey = `${campus}|${degree}`;
  useEffect(() => {
    if (!campus || !degree) return;
    let live = true;
    const key = majorsKey;
    loadMajors(QU, campus, degree)
      .catch(async (e) => {
        const found = (await loadBackupDirectory())?.majors[key];
        if (!found) throw e;
        return found;
      })
      .then(
        (value) => {
          if (!live) return;
          setMajors({ key, load: { kind: 'ready', value } });
          setPick((p) => (p.major && !value.majors.some((m) => m.collegeId === p.collegeId && m.name === p.major) ? { collegeId: '', major: '' } : p));
        },
        (e) => live && setMajors({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
  }, [campus, degree, majorsKey, attempt]);

  const ready = lists.kind === 'ready' ? lists.value : null;
  const majorsLoad = campus && degree ? (majors?.key === majorsKey ? majors.load : { kind: 'loading' as const }) : null;
  const majorsHere = majorsLoad?.kind === 'ready' ? majorsLoad.value : null;
  const majorKnown = !!pick.major && !!majorsHere?.majors.some((m) => m.collegeId === pick.collegeId && m.name === pick.major);

  // The major's page for the term: its sections and its term list.
  const readKey = sourceKey({ campus, degree, collegeId: pick.collegeId, major: pick.major, term });
  useEffect(() => {
    if (!majorKnown) return;
    let live = true;
    const key = readKey;
    const p = { campus, degree, collegeId: pick.collegeId, major: pick.major, term };
    loadGuestCourses(p)
      .then((r) => ({ courses: r.courses, term: r.term, terms: r.terms }))
      .catch(async (e) => {
        const backup = await loadBackupCourses(p);
        if (!backup) throw e;
        return { courses: backup.courses, term: backup.term, terms: backup.terms };
      })
      .then(
        (value) => live && setRead({ key, load: { kind: 'ready', value } }),
        (e) => live && setRead({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readKey, majorKnown, attempt]);

  const readLoad = majorKnown ? (read?.key === readKey ? read.load : { kind: 'loading' as const }) : null;
  const here = readLoad?.kind === 'ready' ? readLoad.value : null;
  const campusLabel = labelOf(ready?.campuses, campus);
  const degreeLabel = labelOf(ready?.degrees, degree);
  const collegeName = majorsHere?.colleges.find((c) => c.id === pick.collegeId)?.name ?? '';
  const majorShown = majorsHere?.majors.find((m) => m.collegeId === pick.collegeId && m.name === pick.major);
  const majorLabel = pick.major ? `${collegeName} · ${majorShown?.label ?? pick.major}`.replace(/^ · /, '') : '';
  const termLabel = here ? labelOf(here.terms, here.term) || tr('الفصل الحالي', 'Current term') : '';
  const failure = lists.kind === 'error' ? lists.failure : majorsLoad?.kind === 'error' ? majorsLoad.failure : readLoad?.kind === 'error' ? readLoad.failure : null;
  const loadingWord = tr('جارٍ التحميل…', 'Loading…');

  const show = () => {
    if (!here || !majorKnown) return;
    onShow(
      {
        campus,
        degree,
        collegeId: pick.collegeId,
        major: pick.major,
        term,
        campusLabel: campusLabel || undefined,
        degreeLabel: degreeLabel || undefined,
        collegeName: collegeName || undefined,
        majorLabel: majorLabel || undefined,
        termLabel: term ? termLabel || undefined : undefined,
      },
      here,
    );
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[styles.top, { flexDirection: row }]}>
        <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
        <AppText weight="bold" size={15} align="center" style={{ flex: 1 }} accessibilityRole="header">
          {tr('مراقبة الشعب', 'Section watch')}
        </AppText>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <AppText size={13.5} color={colors.muted} style={styles.side}>
          {tr(
            'اختر تخصصك ونراقب الشعب من صفحة المقررات المطروحة في جامعة القصيم، بدون تسجيل الدخول.',
            'Choose your major, and we watch the sections on Qassim University’s offered courses page, without signing in.',
          )}
        </AppText>

        <View style={styles.group}>
          <Field
            icon="mapPin"
            label={tr('المقر', 'Campus')}
            value={campusLabel || (lists.kind === 'loading' ? loadingWord : tr('اختر المقر', 'Choose the campus'))}
            placeholder={!campusLabel}
            disabled={!ready}
            onPress={() => setSheet('campus')}
          />
          <View style={styles.divider} />
          <Field
            icon="layers"
            label={tr('الدرجة العلمية', 'Degree')}
            value={degreeLabel || (lists.kind === 'loading' ? loadingWord : tr('اختر الدرجة العلمية', 'Choose the degree'))}
            placeholder={!degreeLabel}
            disabled={!ready}
            onPress={() => setSheet('degree')}
          />
          <View style={styles.divider} />
          <Field
            icon="book"
            label={tr('التخصص', 'Major')}
            value={
              (majorKnown && majorLabel) ||
              (!campus || !degree
                ? tr('اختر المقر والدرجة أولًا', 'Choose the campus and degree first')
                : majorsHere
                  ? majorsHere.majors.length
                    ? tr('اختر التخصص', 'Choose the major')
                    : tr('لا توجد تخصصات لهذا المقر والدرجة', 'No majors for this campus and degree')
                  : loadingWord)
            }
            placeholder={!(majorKnown && majorLabel)}
            disabled={!majorsHere?.majors.length}
            onPress={() => setSheet('major')}
          />
          <View style={styles.divider} />
          <Field
            icon="calendar"
            label={tr('الفصل الدراسي', 'Term')}
            value={termLabel || (!majorKnown ? tr('اختر التخصص أولًا', 'Choose the major first') : loadingWord)}
            placeholder={!termLabel}
            disabled={!here || here.terms.length < 2}
            onPress={() => setSheet('term')}
          />
        </View>

        {failure ? (
          <Note icon={failure === 'network' ? 'wifi' : 'alert'} tone="danger">
            {failureText(failure)}
          </Note>
        ) : here && here.courses.length === 0 ? (
          <Note icon="alert" tone="warn">
            {tr('لا توجد مقررات مطروحة لهذا التخصص في هذا الفصل.', 'No offered courses for this major in this term.')}
          </Note>
        ) : (
          <Note icon="info">
            {tr(
              'إن استوردت بدون تسجيل الدخول نملأ الحقول من آخر استيراد. نتحقق كل 5 دقائق ونخبرك بما تختاره.',
              'After a no-sign-in import, the fields come from it. We check every 5 minutes and tell you what you choose.',
            )}
          </Note>
        )}
      </ScrollView>

      <View style={styles.bottom}>
        {failure ? <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" variant="outline" onPress={() => setAttempt((n) => n + 1)} /> : null}
        <Button
          label={tr('عرض المقررات', 'Show the courses')}
          icon="book"
          loading={majorKnown && !here && !failure}
          disabled={!here || here.courses.length === 0}
          onPress={show}
        />
      </View>

      <OptionSheet
        visible={sheet === 'campus'}
        title={tr('المقر', 'Campus')}
        options={ready?.campuses ?? []}
        value={campus}
        onPick={(v) => {
          setCampus(v);
          setPick({ collegeId: '', major: '' });
          setTerm('');
        }}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === 'degree'}
        title={tr('الدرجة العلمية', 'Degree')}
        options={ready?.degrees ?? []}
        value={degree}
        onPick={(v) => {
          setDegree(v);
          setPick({ collegeId: '', major: '' });
          setTerm('');
        }}
        onClose={() => setSheet(null)}
      />
      <MajorSheet
        visible={sheet === 'major'}
        colleges={majorsHere?.colleges ?? []}
        majors={majorsHere?.majors ?? []}
        collegeId={pick.collegeId}
        major={pick.major}
        onPick={(m) => {
          setPick({ collegeId: m.collegeId, major: m.name });
          setTerm('');
        }}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === 'term'}
        title={tr('الفصل الدراسي', 'Term')}
        options={here?.terms ?? []}
        value={here?.term ?? ''}
        onPick={setTerm}
        onClose={() => setSheet(null)}
      />
    </SafeAreaView>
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
  bottom: { gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
});
