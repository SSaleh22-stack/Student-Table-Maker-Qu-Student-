/**
 * The watch page's filters (app/watch.tsx, after «اختر جامعتك»): QU's campus, degree, college, major
 * and term, from the no-sign-in import's lists (the server's backup when QU can't be read). All five
 * start empty every time and the student picks each: nothing is chosen for them, not even the term
 * (the user's rule, 13 Dec). Picking the major reads its page (the term list comes from it).
 */
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Field, Note, OptionSheet, failureText } from '@/components/GuestImport';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, IconButton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { GuestError, type GuestCollege, type GuestFailure, type GuestLists, type GuestMajor, type GuestOption } from '@/lib/portal/guest';
import { quCourses, quLists, quMajors, quTerms } from '@/lib/portal/quFast';
import { row } from '@/lib/rtl';
import { sourceKey, type WatchSource } from '@/lib/sectionWatch';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';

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
  onBack,
  onShow,
}: {
  onBack: () => void;
  /** The page to watch from now on, with what it lists */
  onShow: (source: WatchSource, read: MajorRead) => void;
}) {
  const [campus, setCampus] = useState('');
  const [degree, setDegree] = useState('');
  const [pick, setPick] = useState({ collegeId: '', major: '' });
  /** '' until the student picks a term (the page is read for its term list meanwhile) */
  const [term, setTerm] = useState('');
  const [lists, setLists] = useState<Load<GuestLists>>({ kind: 'loading' });
  const [majors, setMajors] = useState<{ key: string; load: Load<{ colleges: GuestCollege[]; majors: GuestMajor[] }> } | null>(null);
  const [read, setRead] = useState<{ key: string; load: Load<MajorRead> } | null>(null);
  const [sheet, setSheet] = useState<'campus' | 'degree' | 'college' | 'major' | 'term' | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Campuses, degrees, colleges and majors: the server's copy first (fast), read once per run.
  useEffect(() => {
    let live = true;
    quLists().then(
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
    quMajors(campus, degree).then(
      (value) => live && setMajors({ key, load: { kind: 'ready', value } }),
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

  // The terms, as soon as the server's copy or QU answers; QU's read of the latest term starts with it.
  const termsKey = `${majorsKey}|${pick.collegeId}|${pick.major}`;
  const [terms, setTerms] = useState<{ key: string; load: Load<GuestOption[]> } | null>(null);
  useEffect(() => {
    if (!majorKnown) return;
    let live = true;
    const key = termsKey;
    quTerms({ campus, degree, collegeId: pick.collegeId, major: pick.major }).then(
      (value) => live && setTerms({ key, load: { kind: 'ready', value } }),
      (e) => live && setTerms({ key, load: { kind: 'error', failure: failureOf(e) } }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termsKey, majorKnown, attempt]);
  const termsLoad = majorKnown ? (terms?.key === termsKey ? terms.load : { kind: 'loading' as const }) : null;
  const termList = termsLoad?.kind === 'ready' ? termsLoad.value : null;

  // The chosen term's sections, from QU (shared with the read above when it is the latest term).
  const readKey = sourceKey({ campus, degree, collegeId: pick.collegeId, major: pick.major, term });
  useEffect(() => {
    if (!majorKnown || !term) return;
    let live = true;
    const key = readKey;
    quCourses({ campus, degree, collegeId: pick.collegeId, major: pick.major, term }).then(
      (value) => live && setRead({ key, load: { kind: 'ready', value } }),
      (e) => live && setRead({ key, load: { kind: 'error', failure: failureOf(e) } }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readKey, majorKnown, attempt]);

  const readLoad = majorKnown && term ? (read?.key === readKey ? read.load : { kind: 'loading' as const }) : null;
  const here = readLoad?.kind === 'ready' ? readLoad.value : null;
  const campusLabel = labelOf(ready?.campuses, campus);
  const degreeLabel = labelOf(ready?.degrees, degree);
  const collegeName = majorsHere?.colleges.find((c) => c.id === pick.collegeId)?.name ?? '';
  const majorShown = majorsHere?.majors.find((m) => m.collegeId === pick.collegeId && m.name === pick.major);
  const majorLabel = pick.major ? `${collegeName} · ${majorShown?.label ?? pick.major}`.replace(/^ · /, '') : '';
  // The term shows only once the student picked it (the page read for '' is the latest term's).
  const termLabel = term ? labelOf(termList ?? here?.terms, term) || tr('الفصل الحالي', 'Current term') : '';
  const collegeMajors = majorsHere?.majors.filter((m) => m.collegeId === pick.collegeId) ?? [];
  const failure = lists.kind === 'error' ? lists.failure : majorsLoad?.kind === 'error' ? majorsLoad.failure : termsLoad?.kind === 'error' ? termsLoad.failure : readLoad?.kind === 'error' ? readLoad.failure : null;
  const loadingWord = tr('جارٍ التحميل…', 'Loading…');

  const show = () => {
    if (!here || !majorKnown || !term) return;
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
        termLabel: termLabel || undefined,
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
            icon="university"
            label={tr('الكلية', 'College')}
            value={
              collegeName ||
              (!campus || !degree
                ? tr('اختر المقر والدرجة أولًا', 'Choose the campus and degree first')
                : majorsHere
                  ? majorsHere.colleges.length
                    ? tr('اختر الكلية', 'Choose the college')
                    : tr('لا توجد كليات لهذا المقر والدرجة', 'No colleges for this campus and degree')
                  : loadingWord)
            }
            placeholder={!collegeName}
            disabled={!majorsHere?.colleges.length}
            onPress={() => setSheet('college')}
          />
          <View style={styles.divider} />
          <Field
            icon="book"
            label={tr('التخصص', 'Major')}
            value={(majorKnown && (majorShown?.label ?? pick.major)) || (pick.collegeId ? tr('اختر التخصص', 'Choose the major') : tr('اختر الكلية أولًا', 'Choose the college first'))}
            placeholder={!majorKnown}
            disabled={!collegeMajors.length}
            onPress={() => setSheet('major')}
          />
          <View style={styles.divider} />
          <Field
            icon="calendar"
            label={tr('الفصل الدراسي', 'Term')}
            value={termLabel || (!majorKnown ? tr('اختر التخصص أولًا', 'Choose the major first') : termList ? tr('اختر الفصل الدراسي', 'Choose the term') : loadingWord)}
            placeholder={!termLabel}
            disabled={!termList?.length}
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
              'لا نختار عنك شيئًا: اختر كل حقل بنفسك. نتحقق كل 5 دقائق ونخبرك بما تختاره.',
              'Nothing is chosen for you: pick each field yourself. We check every 5 minutes and tell you what you choose.',
            )}
          </Note>
        )}
      </ScrollView>

      <View style={styles.bottom}>
        {failure ? <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" variant="outline" onPress={() => setAttempt((n) => n + 1)} /> : null}
        <Button
          label={tr('عرض المقررات', 'Show the courses')}
          icon="book"
          loading={!!term && majorKnown && !here && !failure}
          disabled={!here || !term || here.courses.length === 0}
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
      <OptionSheet
        visible={sheet === 'college'}
        title={tr('الكلية', 'College')}
        options={(majorsHere?.colleges ?? []).map((c) => ({ value: c.id, label: c.name }))}
        value={pick.collegeId}
        onPick={(v) => {
          if (v === pick.collegeId) return;
          setPick({ collegeId: v, major: '' });
          setTerm('');
        }}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === 'major'}
        title={tr('التخصص', 'Major')}
        options={collegeMajors.map((m) => ({ value: m.name, label: m.label ?? m.name }))}
        value={pick.major}
        onPick={(v) => {
          if (v === pick.major) return;
          setPick((p) => ({ ...p, major: v }));
          setTerm('');
        }}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === 'term'}
        title={tr('الفصل الدراسي', 'Term')}
        options={termList ?? []}
        value={term}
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
