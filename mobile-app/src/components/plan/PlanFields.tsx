/**
 * The study plan's fields (app/study-plan.tsx, after the university): degree and major, from the
 * no-sign-in import's lists. Both start empty and the student picks each. The campus isn't asked for:
 * a major's plan is the same at all of them (lib/portal/planMajors.ts). Picking the major already reads
 * its plan, so «عرض الخطة» usually answers at once.
 */
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { failureText, Field, MajorSheet, Note, OptionSheet } from '@/components/GuestImport';
import { SafeAreaView } from '@/components/SafeAreaView';
import { ChosenUniversity } from '@/components/UniversityPicker';
import { Button, IconButton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { GuestError, type GuestFailure, type GuestLists } from '@/lib/portal/guest';
import { loadLists, loadMajors } from '@/lib/portal/offered';
import { readCampuses, type PlanMajors } from '@/lib/portal/planMajors';
import { loadPlanVersions, type PlanRead } from '@/lib/portal/planVersions';
import { quPlanDegrees, quPlanMajors } from '@/lib/portal/quFast';
import { QU_ID, type University } from '@/lib/portal/universities';
import { row } from '@/lib/rtl';
import type { StudyPlan } from '@/lib/studyPlan';
import { colors } from '@/lib/theme';

const COLUMN = 720;

type Load<T> = { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error'; failure: GuestFailure };
/** An answer, for the pick it was read for (after a newer pick it counts as still loading) */
type Read<T> = { key: string; load: Load<T> } | null;

const LOADING = { kind: 'loading' } as const;
const failureOf = (e: unknown): GuestFailure => (e instanceof GuestError ? e.kind : 'portal');

/** Runs a read and hands over its answer, unless the screen moved on. */
function useRead<T>(key: string | null, attempt: number, read: () => Promise<T>): Load<T> | null {
  const [answer, setAnswer] = useState<Read<T>>(null);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    read().then(
      (value) => live && setAnswer({ key, load: { kind: 'ready', value } }),
      (e) => live && setAnswer({ key, load: { kind: 'error', failure: failureOf(e) } }),
    );
    return () => {
      live = false;
    };
    // The key says what is read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  if (key === null) return null;
  return answer?.key === key ? answer.load : LOADING;
}

export function PlanFields({
  university,
  onBack,
  onChangeUniversity,
  onShow,
}: {
  university: University;
  onBack: () => void;
  onChangeUniversity: () => void;
  onShow: (plan: StudyPlan) => void;
}) {
  const isQu = university.id === QU_ID;
  const { width } = useWindowDimensions();
  // One column in the middle on iPad. By padding: a ScrollView's content doesn't center itself in RTL.
  const column = { paddingHorizontal: Math.max(width >= 700 ? 32 : 16, (width - COLUMN) / 2) };
  const [degree, setDegree] = useState('');
  const [pick, setPick] = useState({ collegeId: '', major: '' });
  const [sheet, setSheet] = useState<'degree' | 'major' | null>(null);
  const [attempt, setAttempt] = useState(0);

  // QU's lists come from the QU Student server's copy first (fast); the others from their portals.
  const lists = useRead<GuestLists>(university.id, attempt, async () => (isQu ? { campuses: [], degrees: await quPlanDegrees() } : loadLists(university)))!;
  const majorsKey = degree ? `${university.id}|${degree}` : null;

  const ready = lists.kind === 'ready' ? lists.value : null;
  const majors = useRead<PlanMajors>(majorsKey, attempt, () =>
    isQu ? quPlanMajors(degree) : readCampuses((ready?.campuses ?? []).map((c) => c.value), (campus) => loadMajors(university, campus, degree)),
  );
  const majorsHere = majors?.kind === 'ready' ? majors.value : null;
  const degreeLabel = ready?.degrees.find((d) => d.value === degree)?.label ?? '';
  const picked = majorsHere?.majors.find((m) => m.collegeId === pick.collegeId && m.name === pick.major);
  const collegeName = majorsHere?.colleges.find((c) => c.id === pick.collegeId)?.name ?? '';

  // Where the portal lists the major. Null until one is picked, and not read with `!`: the React Compiler
  // looks at what a callback uses while drawing, before there is a major.
  const place = picked ? { campus: picked.campus, degree, collegeId: picked.portalCollegeId, major: picked.name } : null;
  const plan = useRead<PlanRead>(place ? `${majorsKey}|${pick.collegeId}|${pick.major}` : null, attempt, () =>
    place ? loadPlanVersions(university, place, { degreeLabel, collegeName }) : Promise.reject(new GuestError('portal')),
  );
  const versions = plan?.kind === 'ready' ? plan.value.versions : null;

  const failure = lists.kind === 'error' ? lists.failure : majors?.kind === 'error' ? majors.failure : plan?.kind === 'error' ? plan.failure : null;
  const loadingWord = tr('جارٍ التحميل…', 'Loading…');

  const show = () => {
    if (!picked || !place || plan?.kind !== 'ready' || !versions?.length) return;
    onShow({
      uni: university.id,
      ...place,
      degreeLabel,
      collegeName,
      majorLabel: picked.label ?? picked.name,
      versions,
      versionId: null,
      savedAt: plan.value.complete ? Date.now() : 0,
    });
  };

  const majorHint = () => {
    if (!majorsKey) return tr('اختر الدرجة العلمية أولًا', 'Choose the degree first');
    if (!majorsHere) return majors?.kind === 'error' ? tr('اختر التخصص', 'Choose the major') : loadingWord;
    return majorsHere.majors.length ? tr('اختر التخصص', 'Choose the major') : tr('لا توجد تخصصات لهذه الدرجة', 'No majors for this degree');
  };

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.top} edges={['top', 'left', 'right']}>
        <View style={[styles.topRow, { flexDirection: row }]}>
          <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
          <AppText weight="bold" size={15} align="center" style={{ flex: 1 }} accessibilityRole="header">
            {tr('الخطة الدراسية', 'Study plan')}
          </AppText>
          <View style={{ width: 40 }} />
        </View>
      </SafeAreaView>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.body, column]} keyboardShouldPersistTaps="handled">
        <AppText size={13.5} color={colors.muted} style={styles.side}>
          {tr('اختر تخصصك لترى خطته الدراسية، بدون تسجيل الدخول.', 'Choose your major to see its study plan, without signing in.')}
        </AppText>

        <ChosenUniversity university={university} onChange={onChangeUniversity} />

        <View style={styles.group}>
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
            value={picked ? [collegeName, picked.label ?? picked.name].filter(Boolean).join(' · ') : majorHint()}
            placeholder={!picked}
            disabled={!majorsHere?.majors.length}
            onPress={() => setSheet('major')}
          />
        </View>

        {failure ? (
          <Note icon={failure === 'network' ? 'wifi' : 'alert'} tone="danger">
            {failure === 'closed' ? tr('الجامعة لا تعرض الخطط الدراسية للزوار الآن.', 'The university isn’t showing its study plans to visitors right now.') : failureText(failure)}
          </Note>
        ) : versions && versions.length === 0 ? (
          <Note icon="alert" tone="warn">
            {tr('لم تنشر الجامعة خطة لهذا التخصص. اختر تخصصًا آخر.', 'The university hasn’t published a plan for this major. Choose another one.')}
          </Note>
        ) : (
          <Note icon="info">
            {tr('نحفظ اختيارك لتفتح خطتك مباشرة في المرة القادمة، حتى بدون إنترنت.', 'We keep your choice, so your plan opens right away next time, even without internet.')}
          </Note>
        )}
      </ScrollView>

      <SafeAreaView style={styles.bottom} edges={['bottom', 'left', 'right']}>
        <View style={[styles.actions, column]}>
          {failure ? <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" variant="outline" onPress={() => setAttempt((n) => n + 1)} /> : null}
          <Button label={tr('عرض الخطة', 'Show the plan')} icon="book" loading={plan?.kind === 'loading'} disabled={!versions?.length} onPress={show} />
        </View>
      </SafeAreaView>

      <OptionSheet
        visible={sheet === 'degree'}
        title={tr('الدرجة العلمية', 'Degree')}
        options={ready?.degrees ?? []}
        value={degree}
        onPick={(v) => {
          setDegree(v);
          setPick({ collegeId: '', major: '' });
        }}
        onClose={() => setSheet(null)}
      />
      <MajorSheet
        visible={sheet === 'major'}
        colleges={majorsHere?.colleges ?? []}
        majors={majorsHere?.majors ?? []}
        collegeId={pick.collegeId}
        major={pick.major}
        onPick={(m) => setPick({ collegeId: m.collegeId, major: m.name })}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  topRow: { alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  body: { paddingVertical: 16, gap: 14 },
  side: { paddingHorizontal: 6 },
  group: { borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  divider: { height: 1, backgroundColor: colors.border },
  actions: { gap: 8, paddingVertical: 12 },
  bottom: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
});
