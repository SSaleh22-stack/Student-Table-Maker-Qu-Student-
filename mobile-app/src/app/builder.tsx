/**
 * The timetable builder, step one: the courses, the max hours, the times that don't work and the
 * preferences. "اقترح الجداول" opens the suggestions (builder-results.tsx). The choices are kept
 * on the device (lib/builder/settings.ts).
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { BusySheet, InstructorsSheet, LockSheet } from '@/components/builder/BuilderSheets';
import { ChoiceChips, Field, NavRow, StepTitle, SwitchRow, TickBox, TogglePill } from '@/components/builder/parts';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, Card, Chip, CodeBadge, IconButton, ScreenHeader } from '@/components/ui';
import { instructorName, pickedHours } from '@/lib/builder/build';
import { setBuilderRequest, useBuilderSettings } from '@/lib/builder/settings';
import {
  courseHours,
  coursesLabel,
  dayName,
  fromMinutes,
  getCourseTheme,
  hoursLabel,
  sectionsLabel,
  time12,
  WEEK_DAYS,
  type CourseGroup,
} from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { useIsTablet } from '@/lib/layout';
import { goBack } from '@/lib/nav';
import { alignStart, inputDir, leftToRightRow, padStart, row } from '@/lib/rtl';
import { formatTime } from '@/lib/tasks';
import { searchMatcher } from '@/lib/search';
import { colors, fonts, shadow } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { BetaBadge } from '@/notebook/ui/BetaBadge';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';
import { displayCode } from '@/lib/courseCode';

const WHOLE_DAY = { start: 0, end: 24 * 60 };
const START_HOURS = [8, 9, 10, 11, 12];
const END_HOURS = [12, 13, 14, 15, 16, 17];
const DAILY_HOURS = [3, 4, 5, 6];

const clock = (hour: number) => time12(fromMinutes(hour * 60));

export default function BuilderScreen() {
  // On an iPad the screen uses the whole width, with a little more room at the sides.
  const tablet = useIsTablet();
  const { ready, groups, courses, chosen } = useAppData();
  const { settings, loaded, update, updatePrefs } = useBuilderSettings();
  const [filter, setFilter] = useState<'all' | 'picked'>('all');
  const [query, setQuery] = useState('');
  const [lockCode, setLockCode] = useState<string | null>(null);
  const [busyOpen, setBusyOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const started = useRef(false);
  const coursesRef = useTourTarget(TOUR_TARGETS.bldCourses);
  const suggestRef = useTourTarget(TOUR_TARGETS.bldSuggest);

  // First open: the saved choices that still match an offered course, else the timetable's courses.
  useEffect(() => {
    if (!ready || !loaded || started.current) return;
    started.current = true;
    const codes = new Set(groups.map((g) => g.code));
    const ids = new Set(courses.map((c) => c.id));
    const saved = settings.codes.filter((c) => codes.has(c));
    // Instructor choices whose instructor still teaches that course.
    const teaching = new Set(courses.map((c) => `${c.code}|${instructorName(c.instructor)}`));
    update({
      codes: saved.length ? saved : [...new Set(chosen.map((c) => c.code))],
      must: settings.must.filter((c) => codes.has(c)),
      locked: settings.locked.filter((id) => ids.has(id)),
      prefs: { ...settings.prefs, instructors: settings.prefs.instructors.filter((c) => teaching.has(`${c.code}|${c.name}`)) },
    });
  }, [ready, loaded, groups, courses, chosen, settings, update]);

  const pickedSet = useMemo(() => new Set(settings.codes), [settings.codes]);
  const picked = useMemo(() => groups.filter((g) => pickedSet.has(g.code)), [groups, pickedSet]);
  const pickedCodes = picked.map((g) => g.code);
  const hours = pickedHours(courses, pickedCodes);
  const max = settings.maxHours;
  const pool = max !== null && hours > max;
  const lockedSet = new Set(settings.locked);
  const mustSet = new Set(settings.must);
  const { prefs } = settings;

  const matches = searchMatcher(query);
  const visible = groups.filter((g) => (filter === 'all' || pickedSet.has(g.code)) && matches(g.code, g.name));

  const toggleCourse = (group: CourseGroup) => {
    const ids = new Set(group.sections.map((s) => s.id));
    update((prev) =>
      prev.codes.includes(group.code)
        ? {
            codes: prev.codes.filter((c) => c !== group.code),
            must: prev.must.filter((c) => c !== group.code),
            locked: prev.locked.filter((id) => !ids.has(id)),
            prefs: { ...prev.prefs, instructors: prev.prefs.instructors.filter((c) => c.code !== group.code) },
          }
        : { codes: [...prev.codes, group.code] },
    );
  };

  const toggleMust = (code: string) =>
    update((prev) => ({ must: prev.must.includes(code) ? prev.must.filter((c) => c !== code) : [...prev.must, code] }));

  const toggleLock = (id: string) =>
    update((prev) => ({ locked: prev.locked.includes(id) ? prev.locked.filter((x) => x !== id) : [...prev.locked, id] }));

  const isDayOff = (day: string) =>
    settings.busy.some((b) => b.day === day && b.start <= WHOLE_DAY.start && b.end >= WHOLE_DAY.end);
  const toggleDayOff = (day: string) =>
    update((prev) => ({
      busy: isDayOff(day)
        ? prev.busy.filter((b) => !(b.day === day && b.start <= WHOLE_DAY.start && b.end >= WHOLE_DAY.end))
        : [...prev.busy, { day, ...WHOLE_DAY }],
    }));
  const busyTimes = settings.busy.filter((b) => !(b.start <= WHOLE_DAY.start && b.end >= WHOLE_DAY.end));

  const lockGroup = groups.find((g) => g.code === lockCode) ?? null;
  // The picked courses that have an instructor choice, e.g. "MATH101 · PHYS101".
  const peopleSummary = pickedCodes
    .filter((c) => prefs.instructors.some((x) => x.code === c))
    .map(displayCode)
    .join(' · ');

  const build = () => {
    setBuilderRequest({
      sections: courses,
      codes: pickedCodes,
      must: settings.must.filter((c) => pickedSet.has(c)),
      locked: settings.locked,
      maxHours: max,
      allowClosed: settings.allowClosed,
      busy: settings.busy,
      prefs,
    });
    router.push('/builder-results');
  };

  if (!ready || !loaded) return <View style={styles.screen} />;

  const header = (
    <ScreenHeader
      title={tr('اقترح لي جدولاً', 'Suggest a timetable')}
      subtitle={tr('اختر مقرراتك ونرتّب لك أفضل الجداول بلا تعارض', 'Pick your courses and get the best clash-free timetables')}
      leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={goBack} />}
      badge={<BetaBadge />}
    />
  );

  if (groups.length === 0) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
        <ScrollView contentContainerStyle={[styles.content, tablet && styles.contentTablet]}>
          {header}
          <Card style={{ gap: 10, alignItems: 'center', paddingVertical: 24 }}>
            <Icon name="download" size={28} color={colors.accent} />
            <AppText size={15} weight="bold" align="center">
              {tr('لا توجد مقررات بعد', 'No courses yet')}
            </AppText>
            <AppText size={13} color={colors.muted} align="center">
              {tr(
                'استورد المقررات المطروحة من البوابة أولاً، ثم اختر منها ما تريد.',
                'Import the offered courses from the portal first, then pick the ones you want.',
              )}
            </AppText>
            <Button label={tr('استيراد من البوابة', 'Import from the portal')} icon="download" onPress={() => router.push('/import')} />
          </Card>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={[styles.content, tablet && styles.contentTablet]} keyboardShouldPersistTaps="handled">
        {header}

        <Card style={{ gap: 10 }}>
          {/* The tour points at the heading: the card itself is taller than the screen. */}
          <View ref={coursesRef} collapsable={false}>
            <StepTitle
              n={1}
              title={tr('المقررات', 'Courses')}
              text={tr('اختر المقررات التي تريدها في جدولك.', 'Pick the courses you want in your timetable.')}
            />
          </View>
          <View style={{ flexDirection: row, gap: 6, flexWrap: 'wrap' }}>
            <Chip label={`${tr('الكل', 'All')} · ${groups.length}`} selected={filter === 'all'} onPress={() => setFilter('all')} />
            <Chip label={`${tr('المختارة', 'Picked')} · ${picked.length}`} selected={filter === 'picked'} onPress={() => setFilter('picked')} />
          </View>
          {groups.length > 6 ? (
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={tr('ابحث بالرمز أو الاسم', 'Search by code or name')}
              placeholderTextColor={colors.placeholder}
              style={[styles.search, inputDir()]}
              accessibilityLabel={tr('بحث في المقررات', 'Search courses')}
            />
          ) : null}
          <View>
            {visible.map((g, i) => (
              <CourseRow
                key={g.code}
                group={g}
                first={i === 0}
                picked={pickedSet.has(g.code)}
                pool={pool}
                must={mustSet.has(g.code)}
                locked={g.sections.filter((s) => lockedSet.has(s.id)).map((s) => s.section)}
                onToggle={() => toggleCourse(g)}
                onMust={() => toggleMust(g.code)}
                onLock={() => setLockCode(g.code)}
              />
            ))}
            {visible.length === 0 ? (
              <AppText size={13} color={colors.muted} align="center" style={{ padding: 16 }}>
                {filter === 'picked' && !query.trim()
                  ? tr('لم تختر مقررات بعد.', 'You haven’t picked any course yet.')
                  : tr('لا توجد نتائج.', 'No results.')}
              </AppText>
            ) : null}
          </View>
        </Card>

        <Card style={{ gap: 10 }}>
          <StepTitle n={2} title={tr('الساعات', 'Hours')} />
          <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
            <AppText size={13.5} weight="semibold" style={{ flex: 1 }}>
              {tr('الحد الأعلى للساعات', 'Most credit hours')}
            </AppText>
            <MaxHours value={max} picked={hours} onChange={(v) => update({ maxHours: v })} />
          </View>
          <AppText size={12.5} color={pool ? colors.accentDark : colors.muted}>
            {picked.length === 0
              ? tr('اختر مقرراً واحداً على الأقل.', 'Pick at least one course.')
              : max === null
                ? tr(
                    `اخترت ${hoursLabel(hours)}، وكل المقررات المختارة ستكون في الجدول. حدّد حداً إذا اخترت أكثر مما ستسجّل.`,
                    `You picked ${hoursLabel(hours)}, and every picked course goes in. Set a max if you picked more than you’ll take.`,
                  )
                : pool
                  ? tr(
                      `اخترت ${hoursLabel(hours)} والحد ${hoursLabel(max)}: سنختار المقررات التي تعطيك أفضل جدول، وقد تكون أقل من الحد. علّم «ضروري» على ما يجب أن يكون فيه.`,
                      `You picked ${hoursLabel(hours)} and the max is ${hoursLabel(max)}: we’ll choose the courses that give you the best timetable, which may be under the max. Mark the ones you need as “Must have”.`,
                    )
                  : tr(
                      `اخترت ${hoursLabel(hours)}، ضمن الحد، فكل المقررات المختارة ستكون في الجدول.`,
                      `You picked ${hoursLabel(hours)}, within the max, so every picked course goes in.`,
                    )}
          </AppText>
        </Card>

        <Card style={{ gap: 10 }}>
          <StepTitle
            n={3}
            title={tr('أوقات لا تناسبك', 'Times that don’t work for you')}
            text={tr('لن نضع فيها أي محاضرة.', 'No class will be put in them.')}
          />
          <Field label={tr('أيام بلا محاضرات', 'Days with no classes')}>
            <View style={{ flexDirection: row, flexWrap: 'wrap', gap: 6 }}>
              {WEEK_DAYS.map((d) => (
                <Chip key={d} label={dayName(d)} selected={isDayOff(d)} onPress={() => toggleDayOff(d)} />
              ))}
            </View>
          </Field>
          {busyTimes.map((b, i) => (
            <View key={`${b.day}-${b.start}-${b.end}-${i}`} style={[styles.busyRow, { flexDirection: row }]}>
              <Icon name="clock" size={15} color={colors.muted} />
              <AppText size={13} style={{ flex: 1 }}>
                {dayName(b.day)} · {formatTime(fromMinutes(b.start))} – {formatTime(fromMinutes(b.end))}
              </AppText>
              <IconButton
                icon="x"
                label={tr('حذف هذا الوقت', 'Remove this time')}
                tone="muted"
                size={30}
                onPress={() => update((prev) => ({ busy: prev.busy.filter((x) => x !== b) }))}
              />
            </View>
          ))}
          <Button
            label={tr('إضافة وقت', 'Add a time')}
            icon="plus"
            variant="soft"
            size="sm"
            onPress={() => setBusyOpen(true)}
            style={{ alignSelf: alignStart }}
          />
        </Card>

        <Card style={{ gap: 12 }}>
          <StepTitle
            n={4}
            title={tr('تفضيلاتك', 'Your preferences')}
            text={tr(
              'نرتّب الجداول بحسبها، ولا نستبعد ما لا يطابقها (إلا مدرّساً تختاره «فقط»).',
              'Timetables are ranked by these; none is left out for not matching them (except an instructor you mark “Only”).',
            )}
          />
          <Field label={tr('أفضّل أن أبدأ بعد', 'Rather start after')}>
            <ChoiceChips
              options={[{ value: null as number | null, label: tr('لا يهم', 'Any time') }, ...START_HOURS.map((h) => ({ value: h * 60, label: clock(h) }))]}
              value={prefs.startAfter}
              onChange={(v) => updatePrefs({ startAfter: v })}
            />
          </Field>
          <Field label={tr('أفضّل أن أنتهي قبل', 'Rather finish by')}>
            <ChoiceChips
              options={[{ value: null as number | null, label: tr('لا يهم', 'Any time') }, ...END_HOURS.map((h) => ({ value: h * 60, label: clock(h) }))]}
              value={prefs.endBefore}
              onChange={(v) => updatePrefs({ endBefore: v })}
            />
          </Field>
          <Field label={tr('أقصى ساعات محاضرات في اليوم', 'Most hours of class in a day')}>
            <ChoiceChips
              options={[{ value: null as number | null, label: tr('لا يهم', 'Any') }, ...DAILY_HOURS.map((h) => ({ value: h, label: String(h) }))]}
              value={prefs.maxDailyHours}
              onChange={(v) => updatePrefs({ maxDailyHours: v })}
            />
          </Field>
          <View>
            <SwitchRow
              icon="calendarDays"
              title={tr('أقل عدد من الأيام', 'Fewer days on campus')}
              value={prefs.fewerDays}
              onChange={(v) => updatePrefs({ fewerDays: v })}
            />
            <SwitchRow
              icon="clock"
              title={tr('انتظار قصير بين المحاضرات', 'Short waits between classes')}
              value={prefs.shortGaps}
              onChange={(v) => updatePrefs({ shortGaps: v })}
            />
            <SwitchRow
              icon="sun"
              title={tr('استراحة وقت الظهر', 'A break around noon')}
              subtitle={tr(
                `نصف ساعة فارغة بين ${clock(11.5)} و${clock(13.5)}`,
                `Half an hour free between ${clock(11.5)} and ${clock(13.5)}`,
              )}
              value={prefs.noonBreak}
              onChange={(v) => updatePrefs({ noonBreak: v })}
            />
            <NavRow
              icon="user"
              title={tr('المدرّسون', 'Instructors')}
              subtitle={
                peopleSummary
                  ? tr(`اخترت لـ ${peopleSummary}`, `Chosen for ${peopleSummary}`)
                  : tr('اختر المدرّس لمقررات معيّنة', 'Choose the instructor for certain courses')
              }
              onPress={() => setPeopleOpen(true)}
            />
          </View>
        </Card>

        <Card style={{ paddingVertical: 6 }}>
          <SwitchRow
            icon="lock"
            title={tr('اسمح بالشعب المغلقة', 'Allow closed sections')}
            subtitle={tr(
              'لا يمكن التسجيل فيها من البوابة إلا إذا فُتحت. الشعب المفتوحة تأتي أولاً.',
              'They can’t be registered online unless they open. Open sections come first.',
            )}
            value={settings.allowClosed}
            onChange={(v) => update({ allowClosed: v })}
          />
        </Card>
      </ScrollView>

      <View style={[styles.footer, shadow]}>
        <View style={[styles.column, { gap: 6 }]}>
          <AppText size={12} color={colors.muted} align="center">
            {picked.length
              ? `${coursesLabel(picked.length)} · ${hoursLabel(hours)}${pool ? ` · ${tr('الحد', 'max')} ${max}` : ''}`
              : tr('لم تختر مقررات بعد', 'No courses picked yet')}
          </AppText>
          <Button ref={suggestRef} label={tr('اقترح الجداول', 'Suggest timetables')} icon="sliders" onPress={build} disabled={picked.length === 0} />
        </View>
      </View>

      <LockSheet group={lockGroup} locked={lockedSet} onToggle={(s) => toggleLock(s.id)} onClose={() => setLockCode(null)} />
      <BusySheet
        visible={busyOpen}
        onAdd={(b) =>
          update((prev) =>
            prev.busy.some((x) => x.day === b.day && x.start === b.start && x.end === b.end) ? {} : { busy: [...prev.busy, b] },
          )
        }
        onClose={() => setBusyOpen(false)}
      />
      <InstructorsSheet
        visible={peopleOpen}
        groups={picked}
        choices={prefs.instructors}
        onChange={(instructors) => updatePrefs({ instructors })}
        onClose={() => setPeopleOpen(false)}
      />
      <FeatureTour name="builder" />
    </SafeAreaView>
  );
}

/** One offered course: tick it to pick it; once picked, lock a section or mark it "must have". */
function CourseRow({
  group,
  first,
  picked,
  pool,
  must,
  locked,
  onToggle,
  onMust,
  onLock,
}: {
  group: CourseGroup;
  first: boolean;
  picked: boolean;
  /** Not every picked course goes in (over the max hours): "must have" is offered */
  pool: boolean;
  must: boolean;
  /** Section numbers locked */
  locked: string[];
  onToggle: () => void;
  onMust: () => void;
  onLock: () => void;
}) {
  const theme = getCourseTheme(group.code);
  const hours = courseHours(group.sections);
  const open = group.sections.filter((s) => s.status !== 'closed').length;
  return (
    <View style={[styles.courseRow, !first && styles.divider]}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: picked }}
        accessibilityLabel={`${group.code} ${group.name}`}
        style={({ pressed }) => [{ flexDirection: row, alignItems: 'center', gap: 10 }, pressed && { opacity: 0.7 }]}>
        <TickBox on={picked} />
        <CodeBadge code={group.code} bg={theme.bg} fg={theme.text} />
        <View style={{ flex: 1 }}>
          <AppText size={13.5} weight="semibold" numberOfLines={1}>
            {group.name}
          </AppText>
          <AppText size={11.5} color={open === 0 ? colors.danger : colors.muted}>
            {[hours ? hoursLabel(hours) : null, sectionsLabel(group.sections.length), open === 0 ? tr('كلها مغلقة', 'all closed') : null]
              .filter(Boolean)
              .join(' · ')}
          </AppText>
        </View>
      </Pressable>
      {picked ? (
        <View style={[{ flexDirection: row, gap: 6, flexWrap: 'wrap', marginTop: 8 }, padStart(32)]}>
          <TogglePill
            icon="lock"
            label={locked.length ? tr(`مقفلة: ${locked.join('، ')}`, `Locked: ${locked.join(', ')}`) : tr('قفل شعبة', 'Lock a section')}
            on={locked.length > 0}
            onPress={onLock}
          />
          {pool ? (
            <TogglePill
              icon="star"
              label={tr('ضروري', 'Must have')}
              a11y={tr(`${group.code} ضروري`, `${group.code} must have`)}
              on={must}
              onPress={onMust}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** "No max" until set; then − n + and a button back to no max. */
function MaxHours({ value, picked, onChange }: { value: number | null; picked: number; onChange: (v: number | null) => void }) {
  if (value === null) {
    return (
      <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
        <AppText size={13} color={colors.muted}>
          {tr('بلا حد', 'No max')}
        </AppText>
        <Button
          label={tr('حدّد', 'Set')}
          variant="soft"
          size="sm"
          onPress={() => onChange(Math.min(40, Math.max(1, picked || 12)))}
        />
      </View>
    );
  }
  return (
    <View style={[styles.stepper, { flexDirection: row }]}>
      {/* − value + in this order in both languages (minus on the left, like iOS) */}
      <View style={{ flexDirection: leftToRightRow(), alignItems: 'center' }}>
        <Pressable
          onPress={() => onChange(Math.max(1, value - 1))}
          accessibilityRole="button"
          accessibilityLabel={tr('إنقاص', 'Decrease')}
          style={styles.stepBtn}>
          <Icon name="minus" size={14} />
        </Pressable>
        <AppText size={15} weight="bold" align="center" style={{ minWidth: 32 }} accessibilityLabel={hoursLabel(value)}>
          {value}
        </AppText>
        <Pressable
          onPress={() => onChange(Math.min(40, value + 1))}
          accessibilityRole="button"
          accessibilityLabel={tr('زيادة', 'Increase')}
          style={styles.stepBtn}>
          <Icon name="plus" size={14} />
        </Pressable>
      </View>
      <Pressable
        onPress={() => onChange(null)}
        accessibilityRole="button"
        accessibilityLabel={tr('بلا حد', 'No max')}
        style={styles.stepBtn}>
        <Icon name="x" size={14} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 24 },
  column: { width: '100%' },
  contentTablet: { paddingHorizontal: 24 },
  search: {
    backgroundColor: colors.inputBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.text,
  },
  courseRow: { paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  busyRow: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
  },
  stepper: { alignItems: 'center', gap: 4, borderRadius: 12, backgroundColor: colors.surfaceMuted, padding: 3 },
  stepBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
});
