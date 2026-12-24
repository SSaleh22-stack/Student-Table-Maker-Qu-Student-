/**
 * «الخطة الدراسية»: the study plan of the student's major, by level, from the university's public
 * pages (lib/portal/planVersions.ts), with no sign-in. The first visit asks for the university, then
 * the campus, degree and major; the plan is then kept (lib/studyPlanStore.ts) and opens at once until
 * «تغيير». To look at only: nothing here is ticked or tracked.
 *
 * A plan kept for more than a week is read again quietly when the page opens; pulling the page down
 * reads it now. A read that fails, or misses one of the sources, leaves the kept plan as it is.
 */
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions } from 'react-native';

import { PlanFields } from '@/components/plan/PlanFields';
import { PlanView } from '@/components/plan/PlanView';
import { SafeAreaView } from '@/components/SafeAreaView';
import { UniversityPicker } from '@/components/UniversityPicker';
import { IconButton, ScreenHeader } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';
import { loadPlanVersions } from '@/lib/portal/planVersions';
import { PLAN_UNIVERSITIES, universityById, type University } from '@/lib/portal/universities';
import { REREAD_AFTER_MS, type StudyPlan } from '@/lib/studyPlan';
import { getStudyPlan, setStudyPlan, useStudyPlan } from '@/lib/studyPlanStore';
import { colors } from '@/lib/theme';

type Step = { kind: 'plan' } | { kind: 'university' } | { kind: 'fields'; university: University };

export default function StudyPlanScreen() {
  const plan = useStudyPlan();
  const [step, setStep] = useState<Step>({ kind: 'plan' });
  const [refreshing, setRefreshing] = useState(false);
  const { width } = useWindowDimensions();

  const reread = async (old: StudyPlan) => {
    const university = universityById(old.uni);
    if (!university) return;
    try {
      const read = await loadPlanVersions(university, old, old);
      // The student may have picked another major meanwhile.
      const now = getStudyPlan();
      if (!read.complete || !read.versions.length || now?.savedAt !== old.savedAt || now.major !== old.major) return;
      setStudyPlan({ ...now, versions: read.versions, savedAt: Date.now() });
    } catch {
      // The kept plan stays.
    }
  };

  // Once per visit: a plan kept for long is read again in the background.
  const checked = useRef(false);
  useEffect(() => {
    if (!plan || checked.current) return;
    checked.current = true;
    if (Date.now() - plan.savedAt > REREAD_AFTER_MS) void reread(plan);
  }, [plan]);

  if (plan === undefined) return <SafeAreaView style={styles.screen} edges={['top', 'bottom']} />;

  if (step.kind === 'fields') {
    return (
      <PlanFields
        key={step.university.id}
        university={step.university}
        onBack={() => setStep(plan ? { kind: 'plan' } : { kind: 'university' })}
        onChangeUniversity={() => setStep({ kind: 'university' })}
        onShow={(next) => {
          checked.current = true;
          setStudyPlan(next);
          setStep({ kind: 'plan' });
        }}
      />
    );
  }

  if (step.kind === 'university' || !plan) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
        <ScrollView contentContainerStyle={[styles.content, width >= 700 && styles.contentWide]} keyboardShouldPersistTaps="handled">
          <ScreenHeader
            title={tr('الخطة الدراسية', 'Study plan')}
            subtitle={tr('مقررات تخصصك حسب المستوى', 'Your major’s courses by level')}
            leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={() => (plan ? setStep({ kind: 'plan' }) : goBack())} />}
          />
          <UniversityPicker
            universities={PLAN_UNIVERSITIES}
            remember={false}
            current={plan?.uni ?? null}
            onPick={(university) => setStep({ kind: 'fields', university })}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <PlanView
      // Another major starts with its levels closed and no search.
      key={`${plan.uni}|${plan.campus}|${plan.degree}|${plan.collegeId}|${plan.major}`}
      plan={plan}
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true);
        void reread(plan).finally(() => setRefreshing(false));
      }}
      onVersion={(versionId) => setStudyPlan({ ...plan, versionId })}
      onChange={() => setStep({ kind: 'fields', university: universityById(plan.uni)! })}
      onBack={goBack}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  contentWide: { paddingHorizontal: 32 },
});
