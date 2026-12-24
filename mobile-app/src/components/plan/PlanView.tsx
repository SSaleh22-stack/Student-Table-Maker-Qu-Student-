/**
 * The student's study plan by level (app/study-plan.tsx). Each level opens and closes; a tap on a
 * course shows its hours, what it needs first and what it opens. For a major with tracks the page asks
 * for the track first, and the header switches between them. On an iPad held sideways the levels are
 * in two columns, the first half on the reading side.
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
import { useScreenInsets } from '@/lib/insets';
import { inputDir, ltr, row } from '@/lib/rtl';
import { opensAfter, planLevels, searchLevels, shownVersion, type PlanLevel, type StudyPlan } from '@/lib/studyPlan';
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
  const insets = useScreenInsets();
  const wide = width >= 700;
  const t = (phone: number, tablet: number) => (wide ? tablet : phone);
  const side = { paddingHorizontal: t(16, 32) };
  const version = shownVersion(plan);
  const levels = useMemo(() => (version ? planLevels(version) : []), [version]);
  const [q, setQ] = useState('');
  const shown = useMemo(() => searchLevels(levels, q), [levels, q]);
  const searching = q.trim() !== '';
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [course, setCourse] = useState<PlanDetail | null>(null);
  const [choosing, setChoosing] = useState(false);
  const trackRef = useTourTarget(TOUR_TARGETS.planTrack);
  const searchRef = useTourTarget(TOUR_TARGETS.planSearch);
  const levelRef = useTourTarget(TOUR_TARGETS.planLevel);

  const university = universityById(plan.uni)!;
  // Two columns once each is as wide as a phone held sideways; one course found stays full width.
  const half = width >= 1000 && shown.length > 1 ? Math.ceil(shown.length / 2) : shown.length;
  const columns = [shown.slice(0, half), shown.slice(half)].filter((c) => c.length > 0);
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

  const levelCard = (l: PlanLevel) => {
    const expanded = searching || open.has(l.level);
    return (
      <View key={l.level} ref={l === shown[0] ? levelRef : undefined} collapsable={false} style={styles.level}>
        <Pressable
          onPress={() => toggle(l.level)}
          disabled={searching}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          style={({ pressed }) => [styles.levelHead, { flexDirection: row, minHeight: t(52, 58) }, expanded && styles.levelHeadOpen, pressed && { opacity: 0.7 }]}>
          <AppText size={t(14.5, 16)} weight="bold" style={{ flex: 1 }}>
            {levelTitle(l.level)}
          </AppText>
          <AppText size={t(12, 13)} color={colors.muted}>
            {[coursesLabel(l.courses.length), l.hours && !searching ? hoursLabel(l.hours) : null].filter(Boolean).join(' · ')}
          </AppText>
          {searching ? null : <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={18} color={colors.faint} />}
        </Pressable>
        {expanded ? l.courses.map((c) => <CourseRow key={c.code} course={c} wide={wide} onPress={() => setCourse(c)} />) : null}
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <SafeAreaView style={styles.header} edges={['top', 'left', 'right']}>
        <View style={[styles.headerRow, side, { flexDirection: row }]}>
          <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
          <View style={{ flex: 1 }}>
            <AppText weight="bold" size={t(17, 20)} numberOfLines={2} accessibilityRole="header">
              {plan.majorLabel}
            </AppText>
            <AppText size={t(12, 13.5)} color={colors.muted} numberOfLines={1}>
              {[tr(university.name, university.nameEn), plan.degreeLabel].filter(Boolean).join(' · ')}
            </AppText>
            {version ? (
              <AppText size={t(12, 13.5)} color={colors.muted}>
                {totalWords(version)}
              </AppText>
            ) : null}
          </View>
          <Pressable onPress={onChange} accessibilityRole="button" accessibilityLabel={tr('تغيير التخصص', 'Change the major')} hitSlop={12}>
            <AppText size={t(13, 14.5)} weight="semibold" color={colors.accent}>
              {tr('تغيير', 'Change')}
            </AppText>
          </Pressable>
        </View>
        {version?.track ? (
          <View style={[styles.trackRow, side, { flexDirection: row }]}>
            <View ref={trackRef} collapsable={false} style={{ flexShrink: 1 }}>
              <Pressable
                onPress={() => setChoosing(true)}
                accessibilityRole="button"
                accessibilityHint={tr('لاختيار مسار آخر', 'Choose another track')}
                hitSlop={6}
                style={({ pressed }) => [styles.track, { flexDirection: row }, pressed && { opacity: 0.7 }]}>
                <AppText size={t(12.5, 13.5)} weight="semibold" color={colors.accentDark} style={{ flexShrink: 1 }}>
                  {version.track}
                </AppText>
                <Icon name="chevronDown" size={15} color={colors.accentDark} />
              </Pressable>
            </View>
          </View>
        ) : null}
      </SafeAreaView>

      <SafeAreaView style={{ flex: 1 }} edges={['left', 'right']}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.body, side, { paddingBottom: 32 + insets.bottom }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}>
          {!version ? (
            <>
              <AppText size={14} weight="semibold" style={{ paddingHorizontal: 6 }}>
                {tr('لهذا التخصص أكثر من مسار. اختر مسارك:', 'This major has more than one track. Choose yours:')}
              </AppText>
              <TrackList tracks={plan.versions} value={null} onPick={choose} />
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
                  style={[styles.searchInput, { fontSize: t(14, 15) }, inputDir()]}
                  accessibilityLabel={tr('بحث', 'Search')}
                  returnKeyType="search"
                />
                {q ? <IconButton icon="x" label={tr('مسح البحث', 'Clear the search')} tone="muted" onPress={() => setQ('')} /> : null}
              </View>
              {version.mixedElectives ? (
                <View style={[styles.note, styles.noteBox, { flexDirection: row }]}>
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
              <View style={{ flexDirection: row, alignItems: 'flex-start', gap: 16 }}>
                {columns.map((list, i) => (
                  <View key={i} style={styles.column}>
                    {list.map(levelCard)}
                  </View>
                ))}
              </View>
              <View style={[styles.note, { flexDirection: row }]}>
                <Icon name="info" size={16} color={colors.muted} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText size={12.5} color={colors.muted}>
                    {tr(`قد تختلف خطتك عن هذه إن التحقت في سنة أخرى. قارنها بخطتك في ${portal}.`, `Your own plan can differ if you joined in another year. Compare it with your plan in ${portal}.`)}
                  </AppText>
                  <AppText size={12} color={colors.faint}>
                    {[sourceWords, plan.savedAt ? tr(`آخر تحديث ${arabicDate(new Date(plan.savedAt))}`, `Last updated ${arabicDate(new Date(plan.savedAt))}`) : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </AppText>
                </View>
              </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>

      <PickerSheet visible={choosing} title={tr('المسار', 'Track')} onClose={() => setChoosing(false)} closeLabel={tr('إغلاق', 'Close')}>
        <View style={{ paddingBottom: 8 }}>
          <TrackList tracks={plan.versions} value={version?.id ?? null} onPick={choose} />
        </View>
      </PickerSheet>
      {version ? (
        <PickerSheet visible={!!course} title={course?.name ?? ''} onClose={() => setCourse(null)} closeLabel={tr('إغلاق', 'Close')}>
          {course ? <CourseDetails course={course} version={version} onCourse={setCourse} /> : null}
        </PickerSheet>
      ) : null}
      {version ? <FeatureTour name="studyPlan" /> : null}
    </View>
  );
}

const codeOf = (code: string) => ltr(displayCode(code));

function CourseRow({ course, wide, onPress }: { course: PlanDetail; wide: boolean; onPress: () => void }) {
  const needs = course.requires?.map(codeOf).join(tr('، ', ', '));
  const detail = [courseHours(course), needs ? tr(`يتطلب ${needs}`, `Needs ${needs}`) : null].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[course.name, displayCode(course.code), detail].filter(Boolean).join('، ')}
      style={({ pressed }) => [styles.course, { flexDirection: row }, pressed && { backgroundColor: colors.surfaceMuted }]}>
      <View style={{ flex: 1 }}>
        <AppText size={wide ? 15 : 14} weight="medium">
          {course.name}
        </AppText>
        {detail ? (
          <AppText size={wide ? 13 : 12} color={colors.muted}>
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

function TrackList({ tracks, value, onPick }: { tracks: PlanVersion[]; value: string | null; onPick: (id: string) => void }) {
  return (
    <View style={{ gap: 10 }} accessibilityRole="radiogroup">
      {tracks.map((v) => {
        const selected = v.id === value;
        return (
          <Pressable
            key={v.id}
            onPress={() => onPick(v.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => [styles.option, { flexDirection: row }, selected && styles.optionOn, pressed && { opacity: 0.7 }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText size={14.5} weight="semibold">
                {v.track}
              </AppText>
              <AppText size={12} color={colors.muted}>
                {totalWords(v)}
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
  header: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerRow: { alignItems: 'center', gap: 12, paddingTop: 8, paddingBottom: 12 },
  trackRow: { paddingBottom: 12 },
  track: {
    alignItems: 'center',
    gap: 5,
    minHeight: 32,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentTint,
  },
  body: { paddingTop: 16, gap: 12 },
  column: { flex: 1, gap: 12 },
  search: { alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, minHeight: 46 },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text, fontFamily: 'IBMPlexSansArabic_400Regular' },
  level: { borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' },
  levelHead: { alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10 },
  levelHeadOpen: { backgroundColor: colors.surfaceMuted },
  course: { alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.divider },
  note: { gap: 8, paddingHorizontal: 6, paddingVertical: 4, alignItems: 'flex-start' },
  noteBox: { padding: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  stat: { flex: 1, paddingVertical: 10, borderRadius: 14, backgroundColor: colors.surfaceMuted },
  linked: { alignItems: 'center', gap: 10, minHeight: 44, paddingVertical: 6 },
  option: { alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  optionOn: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#B8C4D0', alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: colors.accent, borderColor: colors.accent },
});
