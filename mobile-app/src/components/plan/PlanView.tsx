/**
 * The student's study plan by level (app/study-plan.tsx). Each level opens and closes; a tap on a
 * course shows its hours, what it needs first and what it opens. When the university publishes more
 * than one version, the student switches between them from the header; when the versions are tracks,
 * the page asks for the track first.
 */
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { CodeBadge, IconButton } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { coursesLabel, hoursLabel } from '@/lib/courses';
import { arabicDate } from '@/lib/export/dates';
import { isEnglish, tr } from '@/lib/i18n';
import { ELECTIVES, levelOrder, type PlanDetail } from '@/lib/portal/plans';
import type { PlanVersion } from '@/lib/portal/planVersions';
import { QU_ID, universityById } from '@/lib/portal/universities';
import { ltr, row, textStart } from '@/lib/rtl';
import { levelCount, needsChoice, opensAfter, planLevels, searchLevels, shownVersion, type StudyPlan } from '@/lib/studyPlan';
import { colors } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';

/** «المستوى الأول» as it is ("Level 1" in English), electives by name. */
const levelTitle = (level: string): string => {
  if (level === ELECTIVES) return tr('المقررات الاختيارية', 'Electives');
  const n = levelOrder(level);
  return isEnglish() && level.startsWith('المستوى') && n >= 1 && n < 99 ? `Level ${n}` : level;
};

const courseHours = (c: PlanDetail): string | null => (Number(c.hours) > 0 ? hoursLabel(Number(c.hours)) : null);

const versionTitle = (v: PlanVersion): string =>
  v.number ? tr(`الإصدار ${v.number}`, `Version ${v.number}`) : (v.from ?? tr('الخطة الدراسية', 'Study plan'));

/** "8 مستويات", "12 مستوى" */
const levelsLabel = (n: number): string => {
  if (n === 1) return tr('مستوى واحد', '1 level');
  if (n === 2) return tr('مستويان', '2 levels');
  return n <= 10 ? tr(`${n} مستويات`, `${n} levels`) : tr(`${n} مستوى`, `${n} levels`);
};

/** "128 ساعة: 110 إجباري، 18 اختياري" */
const totalWords = (v: PlanVersion): string => {
  if (!v.total) return coursesLabel(v.courses.length);
  const split = v.required && v.elective ? tr(`: ${v.required} إجباري، ${v.elective} اختياري`, `: ${v.required} required, ${v.elective} elective`) : '';
  return hoursLabel(v.total) + split;
};

export function PlanView({
  plan,
  refreshing,
  onRefresh,
  onVersion,
  onChange,
  onBack,
}: {
  plan: StudyPlan;
  refreshing: boolean;
  onRefresh: () => void;
  onVersion: (id: string) => void;
  onChange: () => void;
  onBack: () => void;
}) {
  const { width } = useWindowDimensions();
  const wide = width >= 700;
  const version = shownVersion(plan);
  const levels = useMemo(() => (version ? planLevels(version) : []), [version]);
  const [q, setQ] = useState('');
  const shown = useMemo(() => searchLevels(levels, q), [levels, q]);
  const searching = q.trim() !== '';
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [course, setCourse] = useState<PlanDetail | null>(null);
  const [choosing, setChoosing] = useState(false);
  const versionRef = useTourTarget(TOUR_TARGETS.planVersion);
  const searchRef = useTourTarget(TOUR_TARGETS.planSearch);
  const levelRef = useTourTarget(TOUR_TARGETS.planLevel);

  const university = universityById(plan.uni)!;
  const several = plan.versions.length > 1;
  const tracks = needsChoice(plan.versions);
  const toggle = (level: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(level)) next.delete(level);
      else next.add(level);
      return next;
    });
  const choose = (id: string) => {
    onVersion(id);
    setChoosing(false);
  };

  const portal = plan.uni === QU_ID ? 'MyQU' : tr('بوابة جامعتك', 'your university’s portal');
  const sourceWords =
    version?.source === 'stu-gate' && version.prerequisites
      ? tr(`المصدر: بوابة ${university.name} وموقعها`, `Source: ${university.nameEn} portal and website`)
      : version?.source === 'website'
      ? tr(`المصدر: موقع ${university.name}`, `Source: ${university.nameEn} website`)
      : tr(`المصدر: بوابة ${university.name}`, `Source: ${university.nameEn} portal`);
  // The other universities' portals name a plan by its first term. QU's gives a term too, but it
  // often contradicts the version's number, so it isn't shown.
  const since = version?.source === 'portal' && version.from ? tr(`خطة ${version.from}`, `Plan of ${version.from}`) : null;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.header}>
        <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
          <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
          <View style={{ flex: 1 }}>
            <AppText weight="bold" size={17} numberOfLines={2} accessibilityRole="header">
              {plan.majorLabel}
            </AppText>
            <AppText size={12} color={colors.muted} numberOfLines={1}>
              {[tr(university.name, university.nameEn), plan.degreeLabel].filter(Boolean).join(' · ')}
            </AppText>
          </View>
          <Pressable onPress={onChange} accessibilityRole="button" accessibilityLabel={tr('تغيير التخصص', 'Change the major')} hitSlop={10}>
            <AppText size={13} weight="semibold" color={colors.accent}>
              {tr('تغيير', 'Change')}
            </AppText>
          </Pressable>
        </View>
        {version ? (
          <View style={[styles.facts, { flexDirection: row }]}>
            {several ? (
              <View ref={versionRef} collapsable={false} style={{ flexShrink: 1 }}>
                <Pressable
                  onPress={() => setChoosing(true)}
                  accessibilityRole="button"
                  accessibilityHint={tr('لاختيار إصدار آخر', 'Choose another version')}
                  hitSlop={6}
                  style={({ pressed }) => [styles.version, { flexDirection: row }, pressed && { opacity: 0.7 }]}>
                  <AppText size={12.5} weight="semibold" color={colors.accentDark} style={{ flexShrink: 1 }}>
                    {version.track ? `${version.track} · ${versionTitle(version)}` : versionTitle(version)}
                  </AppText>
                  <Icon name="chevronDown" size={15} color={colors.accentDark} />
                </Pressable>
              </View>
            ) : version.number ? (
              <View style={styles.version}>
                <AppText size={12.5} weight="semibold" color={colors.accentDark}>
                  {versionTitle(version)}
                </AppText>
              </View>
            ) : null}
            <AppText size={12} color={colors.muted}>
              {totalWords(version)}
            </AppText>
          </View>
        ) : null}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.body, wide && styles.bodyWide]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}>
        {!version ? (
          <>
            <AppText size={14} weight="semibold" style={{ paddingHorizontal: 6 }}>
              {tr('لهذا التخصص أكثر من خطة. اختر خطتك:', 'This major has more than one plan. Choose yours:')}
            </AppText>
            <VersionList versions={plan.versions} value={null} onPick={choose} />
          </>
        ) : (
          <>
            <View ref={searchRef} collapsable={false} style={[styles.search, { flexDirection: row }]}>
              <Icon name="search" size={18} color={colors.faint} />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder={tr('ابحث باسم المقرر أو رمزه', 'Search by course name or code')}
                placeholderTextColor={colors.placeholder}
                style={[styles.searchInput, { textAlign: textStart }]}
                accessibilityLabel={tr('بحث', 'Search')}
                returnKeyType="search"
              />
              {q ? <IconButton icon="x" label={tr('مسح البحث', 'Clear the search')} tone="muted" onPress={() => setQ('')} /> : null}
            </View>
            {version.mixedElectives ? (
              <View style={[styles.note, { flexDirection: row }]}>
                <Icon name="info" size={16} color={colors.muted} />
                <AppText size={12.5} color={colors.muted} style={{ flex: 1 }}>
                  {tr(
                    'تدرج البوابة المقررات الاختيارية ضمن المستويات بلا تمييز، فقد ترى في بعضها مقررات أكثر مما ستدرسه.',
                    'The portal lists electives inside the levels without marking them, so some levels show more courses than you will take.',
                  )}
                </AppText>
              </View>
            ) : null}
            {shown.length === 0 ? (
              <AppText size={13} color={colors.muted} align="center" style={{ paddingVertical: 24 }}>
                {tr('لا يوجد مقرر بهذا الاسم أو الرمز', 'No course by that name or code')}
              </AppText>
            ) : null}
            {shown.map((l, i) => {
              const expanded = searching || open.has(l.level);
              return (
                <View key={l.level} ref={i === 0 ? levelRef : undefined} collapsable={false} style={styles.level}>
                  <Pressable
                    onPress={() => toggle(l.level)}
                    disabled={searching}
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    style={({ pressed }) => [styles.levelHead, { flexDirection: row }, pressed && { opacity: 0.7 }]}>
                    <AppText size={14} weight="bold" style={{ flex: 1 }}>
                      {levelTitle(l.level)}
                    </AppText>
                    <AppText size={12} color={colors.muted}>
                      {[coursesLabel(l.courses.length), l.hours && !searching ? hoursLabel(l.hours) : null].filter(Boolean).join(' · ')}
                    </AppText>
                    {searching ? null : <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={18} color={colors.faint} />}
                  </Pressable>
                  {expanded ? l.courses.map((c) => <CourseRow key={c.code} course={c} onPress={() => setCourse(c)} />) : null}
                </View>
              );
            })}
            <View style={[styles.note, { flexDirection: row }]}>
              <Icon name="info" size={16} color={colors.muted} />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText size={12.5} color={colors.muted}>
                  {tr(`قد تختلف خطتك عن هذه إن التحقت في سنة أخرى. قارنها بخطتك في ${portal}.`, `Your own plan can differ if you joined in another year. Compare it with your plan in ${portal}.`)}
                </AppText>
                <AppText size={12} color={colors.faint}>
                  {[sourceWords, since, plan.savedAt ? tr(`آخر تحديث ${arabicDate(new Date(plan.savedAt))}`, `Last updated ${arabicDate(new Date(plan.savedAt))}`) : null]
                    .filter(Boolean)
                    .join(' · ')}
                </AppText>
              </View>
            </View>
          </>
        )}
      </ScrollView>

      <PickerSheet
        visible={choosing}
        title={tracks ? tr('المسار والإصدار', 'Track and version') : tr('إصدار الخطة', 'Plan version')}
        onClose={() => setChoosing(false)}
        closeLabel={tr('إغلاق', 'Close')}>
        <View style={{ gap: 12, paddingBottom: 8 }}>
          <AppText size={13} color={colors.muted}>
            {tr(`لا نعرف أي إصدار يخصك، فقارنه بخطتك في ${portal}.`, `We can’t tell which version is yours, so compare it with your plan in ${portal}.`)}
          </AppText>
          <VersionList versions={plan.versions} value={version?.id ?? null} onPick={choose} />
        </View>
      </PickerSheet>
      {version ? (
        <PickerSheet visible={!!course} title={course?.name ?? ''} onClose={() => setCourse(null)} closeLabel={tr('إغلاق', 'Close')}>
          {course ? <CourseDetails course={course} version={version} onCourse={setCourse} /> : null}
        </PickerSheet>
      ) : null}
      {version ? <FeatureTour name="studyPlan" /> : null}
    </SafeAreaView>
  );
}

const codeOf = (code: string) => ltr(displayCode(code));

function CourseRow({ course, onPress }: { course: PlanDetail; onPress: () => void }) {
  const needs = course.requires?.map(codeOf).join(tr('، ', ', '));
  const detail = [courseHours(course), needs ? tr(`يتطلب ${needs}`, `Needs ${needs}`) : null].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[course.name, displayCode(course.code), detail].filter(Boolean).join('، ')}
      style={({ pressed }) => [styles.course, { flexDirection: row }, pressed && { backgroundColor: colors.surfaceMuted }]}>
      <View style={{ flex: 1 }}>
        <AppText size={14} weight="medium">
          {course.name}
        </AppText>
        {detail ? (
          <AppText size={12} color={colors.muted}>
            {detail}
          </AppText>
        ) : null}
      </View>
      <CodeBadge code={course.code} bg={colors.accentSoft} fg={colors.accentDark} />
    </Pressable>
  );
}

function CourseDetails({ course, version, onCourse }: { course: PlanDetail; version: PlanVersion; onCourse: (c: PlanDetail) => void }) {
  const stats = [
    { label: tr('الساعات', 'Hours'), value: course.hours },
    { label: tr('نظري', 'Theory'), value: course.theory },
    { label: tr('عملي', 'Lab'), value: course.lab },
  ].filter((s) => s.value !== undefined);
  const opens = opensAfter(version.courses, course.code);
  return (
    <View style={{ gap: 14, paddingBottom: 8 }}>
      <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
        <CodeBadge code={course.code} bg={colors.accentSoft} fg={colors.accentDark} />
        <AppText size={13} color={colors.muted}>
          {levelTitle(course.level)}
        </AppText>
      </View>
      {stats.length ? (
        <View style={{ flexDirection: row, gap: 8 }}>
          {stats.map((s) => (
            <View key={s.label} style={styles.stat} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
              <AppText size={18} weight="bold" align="center">
                {s.value}
              </AppText>
              <AppText size={12} color={colors.muted} align="center">
                {s.label}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
      <View>
        <AppText size={14} weight="bold">
          {tr('المتطلب السابق', 'Needed first')}
        </AppText>
        {course.requires?.length ? (
          course.requires.map((code) => {
            const needed = version.courses.find((c) => c.code === code);
            return <LinkedCourse key={code} code={code} name={needed?.name} onPress={needed ? () => onCourse(needed) : undefined} />;
          })
        ) : (
          <AppText size={13} color={colors.muted} style={{ paddingVertical: 6 }}>
            {version.prerequisites
              ? tr('لا يوجد', 'None')
              : tr('لا تذكر بوابة الجامعة المتطلبات السابقة، فتحقّق منها قبل التسجيل.', 'The university’s portal doesn’t list prerequisites, so check them before you register.')}
          </AppText>
        )}
      </View>
      {opens.length ? (
        <View>
          <AppText size={14} weight="bold">
            {tr('يفتح لك', 'Opens for you')}
          </AppText>
          {opens.map((c) => (
            <LinkedCourse key={c.code} code={c.code} name={c.name} onPress={() => onCourse(c)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function LinkedCourse({ code, name, onPress }: { code: string; name?: string; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={[name, displayCode(code)].filter(Boolean).join('، ')}
      style={({ pressed }) => [styles.linked, { flexDirection: row }, pressed && { opacity: 0.6 }]}>
      <AppText size={13.5} style={{ flex: 1 }}>
        {name ?? tr('مقرر من خارج الخطة', 'A course outside the plan')}
      </AppText>
      <CodeBadge code={code} bg={colors.accentSoft} fg={colors.accentDark} />
    </Pressable>
  );
}

function VersionList({ versions, value, onPick }: { versions: PlanVersion[]; value: string | null; onPick: (id: string) => void }) {
  return (
    <View style={{ gap: 10 }} accessibilityRole="radiogroup">
      {versions.map((v) => {
        const selected = v.id === value;
        const detail = [
          v.track ? versionTitle(v) : null,
          v.college ? tr(`كلية ${v.college.replace(/^كلية\s+/, '')}`, v.college) : null,
          levelsLabel(levelCount(v)),
          v.total ? hoursLabel(v.total) : null,
        ].filter(Boolean);
        return (
          <Pressable
            key={v.id}
            onPress={() => onPick(v.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => [styles.option, { flexDirection: row }, selected && styles.optionOn, pressed && { opacity: 0.7 }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText size={14.5} weight="semibold">
                {v.track ?? versionTitle(v)}
              </AppText>
              <AppText size={12} color={colors.muted}>
                {detail.join(' · ')}
              </AppText>
            </View>
            <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={3} /> : null}</View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { gap: 10, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 12, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  facts: { alignItems: 'center', gap: 10, flexWrap: 'wrap', paddingHorizontal: 4 },
  version: {
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentTint,
  },
  body: { padding: 16, gap: 12, paddingBottom: 32 },
  bodyWide: { width: '100%', maxWidth: 860, alignSelf: 'center', paddingHorizontal: 32 },
  search: { alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, minHeight: 46 },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text, fontFamily: 'IBMPlexSansArabic_400Regular' },
  level: { borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' },
  levelHead: { alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: colors.surfaceMuted },
  course: { alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.divider },
  note: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: colors.surfaceMuted, alignItems: 'flex-start' },
  stat: { flex: 1, paddingVertical: 10, borderRadius: 14, backgroundColor: colors.surfaceMuted },
  linked: { alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 6 },
  option: { alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  optionOn: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#B8C4D0', alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: colors.accent, borderColor: colors.accent },
});
