/**
 * «اختر المقررات»: the no-sign-in import's second step (components/GuestImport.tsx). The major's
 * study plan (lib/portal/plans.ts), one section per level that opens and closes; a level's box ticks
 * all its offered courses at once, and each course can be ticked on its own. Search looks through
 * the whole plan. Nothing ticked imports every offered course.
 *
 * Plan courses not offered this term show greyed («غير مطروح هذا الفصل») and can't be ticked.
 * Offered courses the plan doesn't list come last («مقررات أخرى مطروحة»). A major without a
 * published plan lists its offered courses without levels.
 *
 * Courses already in the timetable start ticked and say «في جدولك», so a partial import doesn't
 * drop them; those outside this major's plan come first, in their own «في جدولك» section.
 */
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, CodeBadge, IconButton, Tag } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { coursesLabel, getCourseTheme, sectionsLabel } from '@/lib/courses';
import { isEnglish, tr } from '@/lib/i18n';
import { ELECTIVES, levelOrder, normalizeName, planCode, type Plan } from '@/lib/portal/plans';
import { row, textStart } from '@/lib/rtl';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';

const OTHERS = 'others';
const TIMETABLE = 'timetable';

interface Item {
  /** Without spaces, as plans and offered courses are matched */
  code: string;
  /** As the portal writes it («101 عرب»); code when it isn't offered */
  shown?: string;
  name: string;
  hours?: string;
  /** Offered sections this term (none: not offered) */
  sections: number;
}

interface Group {
  key: string;
  title: string | null;
  items: Item[];
}

/** "3 ساعات", "ساعتان" … for a plan's hours text. */
const hoursText = (hours?: string): string | null => {
  const n = Number(hours);
  if (!hours || !Number.isFinite(n) || n <= 0) return null;
  if (n === 1) return tr('ساعة واحدة', '1 hour');
  if (n === 2) return tr('ساعتان', '2 hours');
  return n <= 10 ? tr(`${n} ساعات`, `${n} hours`) : tr(`${n} ساعة`, `${n} hours`);
};

/** A level's heading: «المستوى الأول» as it is ("Level 1" in English), electives by name. */
const levelTitle = (level: string): string => {
  if (level === ELECTIVES) return tr('المقررات الاختيارية', 'Electives');
  const n = levelOrder(level);
  if (isEnglish() && level.startsWith('المستوى') && n >= 1 && n < 99) return `Level ${n}`;
  return level;
};

/** «استيراد 3 مقررات», «استيراد مقررين» … */
const importLabel = (n: number): string => {
  if (n === 1) return tr('استيراد مقرر واحد', 'Import 1 course');
  if (n === 2) return tr('استيراد مقررين', 'Import 2 courses');
  if (n <= 10) return tr(`استيراد ${n} مقررات`, `Import ${n} courses`);
  return tr(`استيراد ${n} مقررًا`, `Import ${n} courses`);
};

export function PlanPicker({
  major,
  termLabel,
  courses,
  plan,
  initial,
  inTimetable,
  savedAgo,
  onRefresh,
  onBack,
  onImport,
}: {
  /** From the server's backup copy: «قبل 3 أيام» (shown in a banner with «تحديث») */
  savedAgo?: string;
  /** «تحديث»: read QU again; false when it still can't be reached */
  onRefresh?: () => Promise<boolean>;
  /** Codes with a section in the timetable */
  inTimetable: Set<string>;
  major: string;
  termLabel: string;
  /** The term's offered sections */
  courses: Course[];
  /** The plan; undefined while it loads, null when the major has none */
  plan: Plan | null | undefined;
  /** Codes ticked last time */
  initial: string[];
  onBack: () => void;
  /** The ticked codes; empty: all offered courses */
  onImport: (codes: string[]) => void;
}) {
  const offered = useMemo(() => {
    const byCode = new Map<string, { name: string; hours?: string; sections: number; shown: string }>();
    for (const c of courses) {
      const code = planCode(c.code);
      const had = byCode.get(code);
      if (had) had.sections++;
      else byCode.set(code, { name: c.name, hours: c.hours, sections: 1, shown: c.code.replace(/\s+/g, ' ').trim() });
    }
    return byCode;
  }, [courses]);

  const groups = useMemo((): Group[] => {
    if (plan === undefined) return [];
    const inPlan = new Set<string>();
    const out: Group[] = [];
    if (plan) {
      const levels = new Map<string, Item[]>();
      for (const c of plan.courses) {
        inPlan.add(c.code);
        const items = levels.get(c.level) ?? [];
        items.push({ code: c.code, shown: offered.get(c.code)?.shown, name: c.name, hours: c.hours ?? offered.get(c.code)?.hours, sections: offered.get(c.code)?.sections ?? 0 });
        levels.set(c.level, items);
      }
      [...levels.keys()]
        .sort((a, b) => levelOrder(a) - levelOrder(b))
        .forEach((level) => out.push({ key: level, title: levelTitle(level), items: levels.get(level)! }));
    }
    const rest = [...offered]
      .filter(([code]) => !inPlan.has(code))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, o]) => ({ code, shown: o.shown, name: o.name, hours: o.hours, sections: o.sections }));
    const mine = rest.filter((i) => inTimetable.has(i.code));
    const others = rest.filter((i) => !inTimetable.has(i.code));
    if (mine.length) out.unshift({ key: TIMETABLE, title: tr('في جدولك', 'In your timetable'), items: mine });
    if (others.length) out.push({ key: OTHERS, title: plan || mine.length ? tr('مقررات أخرى مطروحة', 'Other offered courses') : null, items: others });
    return out;
  }, [plan, offered, inTimetable]);

  const [picked, setPicked] = useState<Set<string>>(() => new Set([...initial, ...inTimetable].filter((c) => offered.has(c))));
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [stillDown, setStillDown] = useState(false);
  const refresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    const ok = await onRefresh();
    setRefreshing(false);
    setStillDown(!ok);
  };

  const query = normalizeName(q).toUpperCase().replace(/\s+/g, ' ');
  const shown = useMemo(() => {
    if (!query) return groups;
    const codeQuery = query.replace(/\s+/g, '');
    return groups
      .map((g) => ({ ...g, items: g.items.filter((i) => i.code.includes(codeQuery) || normalizeName(i.name).includes(query)) }))
      .filter((g) => g.items.length > 0);
  }, [groups, query]);

  const toggle = (code: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  const toggleLevel = (g: Group) => {
    const codes = g.items.filter((i) => i.sections > 0).map((i) => i.code);
    setPicked((s) => {
      const next = new Set(s);
      const all = codes.every((c) => next.has(c));
      for (const c of codes) {
        if (all) next.delete(c);
        else next.add(c);
      }
      return next;
    });
    if (!codes.every((c) => picked.has(c))) setOpen((s) => new Set(s).add(g.key));
  };

  const toggleOpen = (key: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // A level holding a ticked course starts open (also when coming back to this screen).
  const isOpen = (g: Group) => !!query || !g.title || open.has(g.key) || g.items.some((i) => picked.has(i.code));
  const pickedList = [...picked];

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[styles.top, { flexDirection: row }]}>
        <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <AppText weight="bold" size={15} align="center" accessibilityRole="header">
            {tr('اختر المقررات', 'Choose the courses')}
          </AppText>
          <AppText size={11.5} color={colors.muted} align="center" numberOfLines={1}>
            {termLabel ? `${major} · ${termLabel}` : major}
          </AppText>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.searchBar}>
        {savedAgo ? (
          <View style={[styles.saved, { flexDirection: row }]} accessibilityLiveRegion="polite">
            <Icon name="clock" size={18} color={colors.warning} />
            <View style={{ flex: 1 }}>
              <AppText size={13} weight="semibold" color={colors.warning}>
                {tr(`نسخة محفوظة، آخر تحديث ${savedAgo}`, `Saved copy, last updated ${savedAgo}`)}
              </AppText>
              <AppText size={11.5} color={colors.warning}>
                {stillDown
                  ? tr('ما زال موقع الجامعة لا يستجيب. حاول بعد قليل.', 'The university website still isn’t answering. Try again in a moment.')
                  : tr('قد تكون حالة الشعب تغيّرت منذ ذلك الحين', 'Sections may have changed since then')}
              </AppText>
            </View>
            {onRefresh ? (
              <Pressable
                onPress={() => void refresh()}
                disabled={refreshing}
                accessibilityRole="button"
                accessibilityLabel={tr('تحديث من موقع الجامعة', 'Update from the university website')}
                style={({ pressed }) => [styles.savedButton, { flexDirection: row }, pressed && { opacity: 0.7 }]}>
                {refreshing ? <ActivityIndicator size="small" color={colors.warning} /> : <Icon name="refresh" size={15} color={colors.warning} />}
                <AppText size={13} weight="semibold" color={colors.warning}>
                  {tr('تحديث', 'Update')}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <View style={[styles.search, { flexDirection: row }]}>
          <Icon name="search" size={18} color={colors.faint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder={tr('ابحث برمز المقرر أو اسمه', 'Search by course code or name')}
            placeholderTextColor={colors.placeholder}
            style={[styles.searchInput, { textAlign: textStart }]}
            accessibilityLabel={tr('بحث', 'Search')}
            returnKeyType="search"
          />
          {q ? <IconButton icon="x" label={tr('مسح البحث', 'Clear the search')} tone="muted" onPress={() => setQ('')} /> : null}
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {plan === undefined ? (
          <View style={[styles.loading, { flexDirection: row }]}>
            <ActivityIndicator color={colors.accent} />
            <AppText size={13} color={colors.muted}>
              {tr('جارٍ تحميل الخطة الدراسية…', 'Loading the study plan…')}
            </AppText>
          </View>
        ) : (
          <>
            {plan === null ? (
              <View style={[styles.note, { flexDirection: row }]}>
                <Icon name="info" size={16} color={colors.muted} />
                <AppText size={12.5} color={colors.muted} style={{ flex: 1 }}>
                  {tr(
                    'لم نجد خطة هذا التخصص في موقع الجامعة، فتظهر كل مقرراته المطروحة بلا مستويات.',
                    'We couldn’t find this major’s plan on the university website, so all its offered courses show without levels.',
                  )}
                </AppText>
              </View>
            ) : null}
            {query ? (
              <AppText size={12} weight="semibold" color={colors.faint} style={{ paddingHorizontal: 6 }}>
                {shown.length ? tr('النتائج في كل الخطة', 'Results across the whole plan') : tr('لا توجد نتائج', 'No results')}
              </AppText>
            ) : null}
            {shown.length ? (
              <View style={styles.list}>
                {shown.map((g, gi) => {
                  const offeredCodes = g.items.filter((i) => i.sections > 0).map((i) => i.code);
                  const count = g.items.filter((i) => picked.has(i.code)).length;
                  const state = offeredCodes.length && offeredCodes.every((c) => picked.has(c)) ? 'all' : count ? 'some' : 'none';
                  const expanded = isOpen(g);
                  return (
                    <View key={g.key}>
                      {g.title ? (
                        <View style={[styles.levelHead, gi > 0 && styles.levelGap, { flexDirection: row }]}>
                          <Pressable
                            onPress={() => toggleLevel(g)}
                            disabled={!offeredCodes.length}
                            hitSlop={8}
                            accessibilityRole="checkbox"
                            accessibilityLabel={tr(`كل مقررات ${g.title}`, `All of ${g.title}`)}
                            accessibilityState={{ checked: state === 'all' ? true : state === 'some' ? 'mixed' : false, disabled: !offeredCodes.length }}>
                            <Box state={state} disabled={!offeredCodes.length} />
                          </Pressable>
                          <Pressable
                            onPress={() => toggleOpen(g.key)}
                            disabled={!!query}
                            style={{ flex: 1, flexDirection: row, alignItems: 'center', gap: 8 }}
                            accessibilityRole="button"
                            accessibilityState={{ expanded }}>
                            <AppText size={13} weight="bold" color={colors.muted} style={{ flex: 1 }}>
                              {g.title}
                            </AppText>
                            <AppText size={11.5} color={colors.faint}>
                              {count ? tr(`${count} من ${g.items.length}`, `${count} of ${g.items.length}`) : coursesLabel(g.items.length)}
                            </AppText>
                            {!query ? <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={18} color={colors.faint} /> : null}
                          </Pressable>
                        </View>
                      ) : null}
                      {expanded
                        ? g.items.map((item, i) => (
                            <View key={item.code}>
                              {i > 0 ? <View style={styles.divider} /> : null}
                              <CourseRow
                                item={item}
                                picked={picked.has(item.code)}
                                mine={inTimetable.has(item.code) && g.key !== TIMETABLE}
                                onPress={() => toggle(item.code)}
                              />
                            </View>
                          ))
                        : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      <View style={styles.bottom}>
        <AppText size={12.5} color={colors.muted} align="center" numberOfLines={2}>
          {pickedList.length === 0
            ? tr('لم تختر مقررات، فنستورد كل المقررات المطروحة', 'Nothing chosen, so we import all the offered courses')
            : pickedList.slice(0, 5).map((c) => displayCode(offered.get(c)?.shown ?? c)).join(' · ') + (pickedList.length > 5 ? tr(` و${pickedList.length - 5} أخرى`, ` and ${pickedList.length - 5} more`) : '')}
        </AppText>
        <Button
          label={pickedList.length === 0 ? tr(`استيراد كل المقررات (${offered.size})`, `Import all courses (${offered.size})`) : importLabel(pickedList.length)}
          icon="download"
          disabled={plan === undefined}
          onPress={() => onImport(pickedList)}
        />
      </View>
    </SafeAreaView>
  );
}

function Box({ state, disabled }: { state: 'all' | 'some' | 'none'; disabled?: boolean }) {
  const on = state !== 'none';
  return (
    <View style={[styles.box, on && styles.boxOn, disabled && { opacity: 0.4 }]}>
      {state === 'all' ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={3} /> : state === 'some' ? <View style={styles.dash} /> : null}
    </View>
  );
}

function CourseRow({ item, picked, mine, onPress }: { item: Item; picked: boolean; mine: boolean; onPress: () => void }) {
  const theme = getCourseTheme(item.code);
  const off = item.sections === 0;
  const hours = hoursText(item.hours);
  const detail = off
    ? [hours, tr('غير مطروح هذا الفصل', 'Not offered this term')].filter(Boolean).join(' · ')
    : [hours, sectionsLabel(item.sections)].filter(Boolean).join(' · ');
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="checkbox"
      accessibilityLabel={`${displayCode(item.shown ?? item.code)} ${item.name}`}
      accessibilityHint={detail}
      accessibilityState={{ checked: picked, disabled: off }}
      style={({ pressed }) => [
        styles.course,
        { flexDirection: row },
        picked && { backgroundColor: colors.accentTint },
        pressed && { backgroundColor: colors.surfaceMuted },
        off && { opacity: 0.55 },
      ]}>
      <Box state={picked ? 'all' : 'none'} />
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: row, alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <AppText size={13.5} weight={picked ? 'semibold' : 'medium'} color={off ? colors.faint : colors.text} style={{ flexShrink: 1 }}>
            {item.name}
          </AppText>
          {mine ? <Tag label={tr('في جدولك', 'In your timetable')} tone="accent" /> : null}
        </View>
        <AppText size={11.5} color={off ? colors.faint : colors.muted}>
          {detail}
        </AppText>
      </View>
      <CodeBadge code={item.shown ?? item.code} bg={off ? colors.surfaceMuted : theme.bg} fg={off ? colors.faint : theme.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.surface },
  saved: { alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.warningSoft },
  savedButton: { alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10, backgroundColor: colors.surface },
  searchBar: { gap: 10, paddingHorizontal: 16, paddingBottom: 12, paddingTop: 4, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  search: { alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.inputBg, minHeight: 44 },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text, fontFamily: 'IBMPlexSansArabic_400Regular' },
  body: { padding: 16, gap: 12 },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 40 },
  note: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: colors.surfaceMuted, alignItems: 'flex-start' },
  list: { borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' },
  levelHead: { alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: colors.surfaceMuted },
  levelGap: { borderTopWidth: 1, borderTopColor: colors.border },
  divider: { height: 1, backgroundColor: colors.border },
  course: { alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1, borderColor: '#B8C4D0', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  dash: { width: 10, height: 2.5, borderRadius: 1, backgroundColor: '#FFFFFF' },
  bottom: { gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
});
