/**
 * The timetable builder, step two: the suggested timetables one at a time, full size, each with
 * why it is good, its sections and a button to use it. The choices come from builder.tsx.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Icon, type IconName } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, Card, Chip, CodeBadge, IconButton, ScreenHeader, Tag } from '@/components/ui';
import { WeekGrid } from '@/components/WeekGrid';
import {
  buildTimetables,
  sortSuggestions,
  type BuilderPrefs,
  type BuildResult,
  type Problem,
  type SortKey,
  type Narrowing,
  type Suggestion,
} from '@/lib/builder/build';
import { builderRequest } from '@/lib/builder/settings';
import { activityLabel, dayName, formatSchedule, fromMinutes, getCourseTheme, hoursLabel, listSep, time12 } from '@/lib/courses';
import { isEnglish, tr } from '@/lib/i18n';
import { useIsTablet } from '@/lib/layout';
import { goBack } from '@/lib/nav';
import { isRTL, ltr, row } from '@/lib/rtl';
import { colors, shadow } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';
import { displayCode } from '@/lib/courseCode';

/** Suggestions shown for each order. */
const SHOWN = 50;

/** "يوم واحد", "يومان", "3 أيام", "11 يوماً" */
const daysLabel = (n: number) => {
  if (isEnglish()) return n === 1 ? '1 day' : `${n} days`;
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يوماً`;
};

/** «دقيقة واحدة», «دقيقتان», «10 دقائق», «30 دقيقة» (3–10 take the plural). */
const minutesAr = (n: number) => {
  if (n === 1) return 'دقيقة واحدة';
  if (n === 2) return 'دقيقتان';
  if (n >= 3 && n <= 10) return `${n} دقائق`;
  return `${n} دقيقة`;
};

/** 90 → "ساعة واحدة و30 دقيقة" / "1 h 30 min" */
const duration = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (isEnglish()) return [h ? `${h} h` : null, m ? `${m} min` : null].filter(Boolean).join(' ');
  return [h ? hoursLabel(h) : null, m ? minutesAr(m) : null].filter(Boolean).join(' و');
};

const clock = (minutes: number) => time12(fromMinutes(minutes));

/** "أفضل 5 جداول بلا تعارض", "أفضل 25 جدولاً بلا تعارض", ... */
const timetablesLabel = (n: number) => {
  if (isEnglish()) return n === 1 ? 'One clash-free timetable' : `The best ${n} clash-free timetables`;
  if (n === 1) return 'جدول واحد بلا تعارض';
  if (n === 2) return 'أفضل جدولين بلا تعارض';
  if (n >= 3 && n <= 10) return `أفضل ${n} جداول بلا تعارض`;
  return `أفضل ${n} جدولاً بلا تعارض`;
};

export default function BuilderResultsScreen() {
  // On an iPad the screen uses the whole width, with a little more room at the sides.
  const tablet = useIsTablet();
  const { chosen, groups, replaceTimetable } = useAppData();
  const [request] = useState(builderRequest);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [sort, setSort] = useState<SortKey>('best');
  const sortRef = useTourTarget(TOUR_TARGETS.resSort);
  const pagerRef = useTourTarget(TOUR_TARGETS.resPager);
  const gridRef = useTourTarget(TOUR_TARGETS.resGrid);
  const applyRef = useTourTarget(TOUR_TARGETS.resUse);
  const [index, setIndex] = useState(0);
  const { width } = useWindowDimensions();
  const large = width >= 700;

  useEffect(() => {
    if (!request) {
      goBack();
      return;
    }
    // Let the "searching" state show first: the search can take a second or two.
    const timer = setTimeout(() => setResult(buildTimetables(request)), 60);
    return () => clearTimeout(timer);
  }, [request]);

  const list = useMemo(() => (result ? sortSuggestions(result.suggestions, sort).slice(0, SHOWN) : []), [result, sort]);
  const at = Math.min(index, Math.max(0, list.length - 1));
  const current = list[at] ?? null;
  const names = useMemo(() => new Map(groups.map((g) => [g.code, g.name])), [groups]);
  const chosenKey = useMemo(() => chosen.map((c) => c.id).sort().join('|'), [chosen]);
  const isCurrent = !!current && current.sections.map((c) => c.id).sort().join('|') === chosenKey;

  const sorts: { key: SortKey; label: string }[] = [
    { key: 'best', label: tr('الأنسب', 'Best match') },
    { key: 'days', label: tr('أقل أيام', 'Fewest days') },
    { key: 'gaps', label: tr('أقل انتظار', 'Least waiting') },
    { key: 'start', label: tr('بداية متأخرة', 'Latest start') },
    { key: 'end', label: tr('نهاية مبكرة', 'Earliest finish') },
    ...(result && (result.poolMode || result.relaxed) ? [{ key: 'hours' as SortKey, label: tr('أكثر ساعات', 'Most hours') }] : []),
  ];

  const apply = (s: Suggestion) => {
    const run = () => {
      replaceTimetable(s.sections.map((c) => c.id));
      router.dismissTo('/timetable');
    };
    if (chosen.length === 0) {
      run();
      return;
    }
    const title = tr('استبدال جدولك الحالي؟', 'Replace your current timetable?');
    const message = tr(
      'ستحل شعب هذا الجدول محل شعب البوابة في جدولك الآن. المقررات التي أضفتها يدوياً تبقى.',
      'This timetable’s sections will replace the portal sections in your timetable now. Courses you added by hand stay.',
    );
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title}\n${message}`)) run();
      return;
    }
    appAlert(title, message, [
      { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
      { text: tr('استبدال', 'Replace'), onPress: run },
    ]);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={[styles.content, tablet && styles.contentTablet]}>
        <ScreenHeader
          title={tr('الجداول المقترحة', 'Suggested timetables')}
          subtitle={
            !result
              ? tr('نبحث عن أفضل الجداول…', 'Looking for the best timetables…')
              : list.length
                ? timetablesLabel(list.length)
                : tr('لم نجد جدولاً', 'No timetable found')
          }
          leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={goBack} />}
        />

        {!result ? (
          <Card style={{ alignItems: 'center', gap: 12, paddingVertical: 40 }}>
            <ActivityIndicator color={colors.accent} size="large" />
            <AppText size={13} color={colors.muted} align="center">
              {tr('نجرّب كل الشعب ونرتّب الجداول حسب تفضيلاتك', 'Trying every section and ranking the timetables by your preferences')}
            </AppText>
          </Card>
        ) : (
          <>
            {result.relaxed ? (
              <Problems problems={result.problems} hasSuggestions={list.length > 0} />
            ) : null}
            {result.partial ? (
              <Note
                icon="info"
                text={tr(
                  'الاحتمالات كثيرة جداً، فهذه أفضل الجداول التي وجدناها في الوقت المتاح.',
                  'There are too many combinations: these are the best found in the time available.',
                )}
              />
            ) : null}

            {list.length === 0 ? (
              <Button label={tr('عدّل اختياراتك', 'Change your choices')} icon="sliders" variant="soft" onPress={goBack} />
            ) : current ? (
              <>
                <View ref={sortRef} collapsable={false} style={{ flexDirection: row, flexWrap: 'wrap', gap: 6 }} accessibilityLabel={tr('الترتيب', 'Order')}>
                  {sorts.map((s) => (
                    <Chip
                      key={s.key}
                      label={s.label}
                      selected={sort === s.key}
                      onPress={() => {
                        setSort(s.key);
                        setIndex(0);
                      }}
                    />
                  ))}
                </View>

                <View ref={pagerRef} collapsable={false} style={[{ flexDirection: row, alignItems: 'center', gap: 10 }]}>
                  <PageButton icon="back" label={tr('السابق', 'Previous')} disabled={at === 0} onPress={() => setIndex(at - 1)} />
                  <View style={{ flex: 1 }}>
                    <AppText size={16} weight="bold" align="center">
                      {tr(`الجدول ${at + 1} من ${list.length}`, `Timetable ${at + 1} of ${list.length}`)}
                    </AppText>
                    <AppText size={11.5} color={colors.muted} align="center">
                      {isCurrent
                        ? tr('هذا هو جدولك الحالي', 'This is your current timetable')
                        : at === 0 && sort === 'best'
                          ? tr('الأنسب لتفضيلاتك', 'The best match for your preferences')
                          : sorts.find((s) => s.key === sort)?.label}
                    </AppText>
                  </View>
                  <PageButton
                    icon="forward"
                    label={tr('التالي', 'Next')}
                    disabled={at >= list.length - 1}
                    onPress={() => setIndex(at + 1)}
                  />
                </View>

                <Card style={{ gap: 12, padding: large ? 16 : 10 }}>
                  {/* The tour points at the reasons: the whole card runs under the footer on phones. */}
                  <View ref={gridRef} collapsable={false}>
                    <WhyTags suggestion={current} prefs={request?.prefs ?? null} />
                  </View>
                  <WeekGrid chosen={current.sections} hourHeight={large ? 52 : 38} compact={!large} large={large} />
                </Card>

                <Sections suggestion={current} names={names} />
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      {current ? (
        <View style={[styles.footer, shadow]}>
          <View style={styles.column}>
            <Button
              ref={applyRef}
              label={isCurrent ? tr('هذا جدولك الحالي', 'This is your timetable') : tr('استخدم هذا الجدول', 'Use this timetable')}
              icon="check"
              disabled={isCurrent}
              onPress={() => apply(current)}
            />
          </View>
        </View>
      ) : null}
      {/* Once the suggestions are on screen (the search can take a few seconds). */}
      {current ? <FeatureTour name="builderResults" /> : null}
    </SafeAreaView>
  );
}

/** Previous / next suggestion. */
function PageButton({ icon, label, disabled, onPress }: { icon: IconName; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={6}
      style={({ pressed }) => [styles.pageBtn, disabled && { opacity: 0.35 }, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={20} color={colors.accentDark} />
    </Pressable>
  );
}

/** Why this timetable is good, and what it misses. */
function WhyTags({ suggestion, prefs }: { suggestion: Suggestion; prefs: BuilderPrefs | null }) {
  const { stats, left } = suggestion;
  const tags: { label: string; tone: 'ok' | 'warn' | 'muted' | 'accent' | 'danger' }[] = [];
  tags.push({ label: tr(`${daysLabel(stats.days)} في الجامعة`, `${daysLabel(stats.days)} on campus`), tone: 'accent' });
  tags.push({ label: hoursLabel(stats.hours), tone: 'accent' });
  if (stats.freeDays.length > 0 && stats.freeDays.length < 5) {
    tags.push({ label: tr(`إجازة: ${stats.freeDays.map(dayName).join(listSep())}`, `Off: ${stats.freeDays.map(dayName).join(listSep())}`), tone: 'ok' });
  }
  if (stats.firstStart !== null) tags.push({ label: tr(`أول محاضرة ${clock(stats.firstStart)}`, `Earliest class ${clock(stats.firstStart)}`), tone: 'muted' });
  if (stats.lastEnd !== null) tags.push({ label: tr(`آخر محاضرة تنتهي ${clock(stats.lastEnd)}`, `Last class ends ${clock(stats.lastEnd)}`), tone: 'muted' });
  tags.push(
    stats.gapMinutes === 0
      ? { label: tr('بلا انتظار بين المحاضرات', 'No waiting between classes'), tone: 'ok' }
      : { label: tr(`انتظار ${duration(stats.gapMinutes)} في الأسبوع`, `${duration(stats.gapMinutes)} of waiting a week`), tone: 'muted' },
  );
  if (prefs && prefs.startAfter !== null && stats.earlyDays > 0) {
    tags.push({ label: tr(`يبدأ قبل ${clock(prefs.startAfter)}: ${daysLabel(stats.earlyDays)}`, `Starts before ${clock(prefs.startAfter)}: ${daysLabel(stats.earlyDays)}`), tone: 'warn' });
  }
  if (prefs && prefs.endBefore !== null && stats.lateDays > 0) {
    tags.push({ label: tr(`ينتهي بعد ${clock(prefs.endBefore)}: ${daysLabel(stats.lateDays)}`, `Ends after ${clock(prefs.endBefore)}: ${daysLabel(stats.lateDays)}`), tone: 'warn' });
  }
  if (stats.noNoonBreak > 0) {
    tags.push({ label: tr(`بلا استراحة ظهر: ${daysLabel(stats.noNoonBreak)}`, `No noon break: ${daysLabel(stats.noNoonBreak)}`), tone: 'warn' });
  }
  if (prefs && prefs.maxDailyHours !== null && stats.heavyDays > 0) {
    tags.push({
      label: tr(`أكثر من ${hoursLabel(prefs.maxDailyHours)} في اليوم: ${daysLabel(stats.heavyDays)}`, `Over ${prefs.maxDailyHours} h a day: ${daysLabel(stats.heavyDays)}`),
      tone: 'warn',
    });
  }
  if (stats.liked > 0) tags.push({ label: tr('فيه مدرّس تفضّله', 'Has an instructor you prefer'), tone: 'ok' });
  if (stats.avoided > 0) tags.push({ label: tr('فيه مدرّس تتجنّبه', 'Has an instructor you avoid'), tone: 'warn' });
  if (stats.closed > 0) tags.push({ label: tr(`شعب مغلقة: ${stats.closed}`, `Closed sections: ${stats.closed}`), tone: 'danger' });
  if (left.length > 0) tags.push({ label: tr(`بدون: ${left.map((c) => ltr(displayCode(c))).join(listSep())}`, `Without: ${left.map(displayCode).join(listSep())}`), tone: 'warn' });
  return (
    <View style={{ flexDirection: row, flexWrap: 'wrap', gap: 6 }}>
      {tags.map((t) => (
        <Tag key={t.label} label={t.label} tone={t.tone} />
      ))}
    </View>
  );
}

/** The sections course by course, other sections at the same times, and the courses left out. */
function Sections({ suggestion, names }: { suggestion: Suggestion; names: Map<string, string> }) {
  const alternatives = new Map(suggestion.alternatives.map((a) => [a.code, a.options]));
  return (
    <Card style={{ gap: 4 }}>
      <AppText size={15} weight="bold" style={{ marginBottom: 4 }}>
        {tr('شعب هذا الجدول', 'This timetable’s sections')}
      </AppText>
      {suggestion.included.map((code, i) => {
        const theme = getCourseTheme(code);
        const sections = suggestion.sections.filter((s) => s.code === code);
        const others = alternatives.get(code) ?? [];
        return (
          <View key={code} style={[styles.courseRow, i > 0 && styles.divider]}>
            <View style={[{ flexDirection: row, alignItems: 'center', gap: 8 }]}>
              <CodeBadge code={code} bg={theme.bg} fg={theme.text} />
              <AppText size={13.5} weight="semibold" numberOfLines={1} style={{ flex: 1 }}>
                {names.get(code) ?? sections[0]?.name}
              </AppText>
            </View>
            {sections.map((s) => {
              const activity = activityLabel(s);
              return (
                <View key={s.id} style={[{ flexDirection: row, alignItems: 'center', gap: 6, marginTop: 4 }]}>
                  <AppText size={12} color={colors.muted} style={{ flex: 1 }}>
                    {tr('الشعبة', 'Section')} {s.section}
                    {activity ? ` (${activity})` : ''} · {formatSchedule(s)}
                    {s.instructor ? ` · ${s.instructor}` : ''}
                  </AppText>
                  {s.status === 'closed' ? <Tag label={tr('مغلقة', 'Closed')} tone="danger" /> : null}
                </View>
              );
            })}
            {others.length > 0 ? (
              <AppText size={11.5} color={colors.accentDark} style={{ marginTop: 4 }}>
                {tr('في الأوقات نفسها أيضاً: ', 'Also at the same times: ')}
                {others.map((o) => o.map((s) => s.section).join('+')).join(listSep())}
              </AppText>
            ) : null}
          </View>
        );
      })}
      {suggestion.left.length > 0 ? (
        <View style={[styles.courseRow, styles.divider]}>
          <AppText size={12.5} weight="semibold" color={colors.clash}>
            {tr('مقررات ليست في هذا الجدول', 'Courses not in this timetable')}
          </AppText>
          {suggestion.left.map((code) => (
            <AppText key={code} size={12} color={colors.muted} style={{ marginTop: 2 }}>
              {displayCode(code)} · {names.get(code) ?? ''}
            </AppText>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

/** What the student can change so that two courses fit, after "only if you…". */
const CHANGE: Record<Narrowing, () => string> = {
  busy: () => tr('غيّرت الأوقات التي لا تناسبك', 'change your busy times'),
  locked: () => tr('ألغيت قفل الشعب', 'unlock sections'),
  lecturer: () => tr('غيّرت المدرّس الذي اخترته «فقط»', 'change the instructor you marked “Only”'),
  closed: () => tr('سمحت بالشعب المغلقة', 'allow closed sections'),
};

const problemText = (p: Problem): string => {
  /** A code inside an Arabic line, isolated so it keeps its own left-to-right order. */
  const ar = (code: string) => ltr(displayCode(code));
  switch (p.kind) {
    case 'noOption':
      return p.reason === 'closed'
        ? tr(`${ar(p.code)}: كل شعبه مغلقة. اسمح بالشعب المغلقة إن أردتها.`, `${displayCode(p.code)}: every section is closed. Allow closed sections if you want them.`)
        : p.reason === 'locked'
          ? tr(
              `${ar(p.code)}: الشعب المقفلة لا تجتمع معاً (العملي والتدريب يتبعان النظري المكتوب فوقهما).`,
              `${displayCode(p.code)}: the locked sections don’t go together (labs and tutorials go with the lecture listed above them).`,
            )
          : p.reason === 'lecturer'
            ? tr(
                `${ar(p.code)}: لا توجد شعبة تناسبك عند المدرّس الذي اخترته «فقط».`,
                `${displayCode(p.code)}: the instructor you marked “Only” has no section that fits your other choices.`,
              )
            : p.reason === 'busy'
              ? tr(`${ar(p.code)}: كل شعبه في أوقات قلت إنها لا تناسبك.`, `${displayCode(p.code)}: every section is at a time you said doesn’t work.`)
              : tr(`${ar(p.code)}: لا توجد له شعب.`, `${displayCode(p.code)}: it has no sections.`);
    case 'pair': {
      if (p.unless.length > 0) {
        const changes = p.unless.map((n) => CHANGE[n]());
        return tr(
          `${ar(p.a)} و${ar(p.b)}: لا يجتمعان إلا إذا ${changes.join(p.all ? ' و' : ' أو ')}.`,
          `${displayCode(p.a)} and ${displayCode(p.b)}: they only fit together if you ${changes.join(p.all ? ' and ' : ' or ')}.`,
        );
      }
      return p.reason === 'time'
        ? tr(`${ar(p.a)} و${ar(p.b)}: محاضراتهما تتعارض دائماً.`, `${displayCode(p.a)} and ${displayCode(p.b)}: their classes always clash.`)
        : tr(`${ar(p.a)} و${ar(p.b)}: اختباراهما النهائيان في الفترة نفسها.`, `${displayCode(p.a)} and ${displayCode(p.b)}: their finals are in the same exam period.`);
    }
    case 'mustHours':
      return tr(
        `المقررات الضرورية ${hoursLabel(p.hours)}، أكثر من الحد (${hoursLabel(p.max)}).`,
        `Your must-have courses add up to ${p.hours} hours, over the max of ${p.max}.`,
      );
    default:
      return tr('لا تجتمع كل المقررات في جدول واحد بلا تعارض.', 'The courses can’t all fit in one clash-free timetable.');
  }
};

/** Why nothing fits everything that was asked for. */
function Problems({ problems, hasSuggestions }: { problems: Problem[]; hasSuggestions: boolean }) {
  return (
    <Card style={{ gap: 8, backgroundColor: colors.clashSoft }}>
      <View style={[{ flexDirection: row, alignItems: 'center', gap: 8 }]}>
        <Icon name="alert" size={18} color={colors.clash} />
        <AppText size={14.5} weight="bold" color={colors.clash} style={{ flex: 1 }}>
          {tr('لا يوجد جدول يجمع كل ما طلبته', 'No timetable fits everything you asked for')}
        </AppText>
      </View>
      {problems.map((p, i) => (
        <AppText key={i} size={12.5} color={colors.text}>
          {/* A right-to-left mark first: an Arabic line that opens with a course code was laid out left to right on Android. */}
          {isRTL ? '\u200F' : ''}• {problemText(p)}
        </AppText>
      ))}
      <AppText size={12.5} color={colors.muted}>
        {hasSuggestions
          ? tr('هذه أقرب الجداول، وكل منها يذكر ما يتركه.', 'These are the closest timetables; each one says what it leaves out.')
          : tr('عدّل اختياراتك وجرّب مرة أخرى.', 'Change your choices and try again.')}
      </AppText>
    </Card>
  );
}

function Note({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={[styles.note, { flexDirection: row }]}>
      <Icon name={icon} size={15} color={colors.muted} />
      <AppText size={12} color={colors.muted} style={{ flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 24 },
  column: { width: '100%' },
  contentTablet: { paddingHorizontal: 24 },
  pageBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  courseRow: { paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  note: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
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
