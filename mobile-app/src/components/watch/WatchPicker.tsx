/**
 * «اختر ما تراقبه»: the watch page's picking step (app/watch.tsx). The term's offered courses of the
 * page's major, grouped by the study plan's levels when it is published, with search. Like the
 * no-sign-in import's PlanPicker, each level is a row that opens and closes, and its box watches
 * all its courses at once (a level holding something already watched starts open; a search opens
 * every level). Ticking a course watches all its sections; opening it ticks single sections instead
 * (with each one's open / closed state). What is already watched starts ticked; unticking it stops
 * watching it.
 */
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, IconButton, Tag } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { activityLabel, coursesLabel, formatMeetingLines } from '@/lib/courses';
import { isEnglish, tr } from '@/lib/i18n';
import { ELECTIVES, levelOrder, normalizeName, planCode, type Plan } from '@/lib/portal/plans';
import { row, textStart } from '@/lib/rtl';
import { MAX_WATCHED, watchKey, type Watch } from '@/lib/sectionWatch';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';

/** What to watch: a whole course, or one of its sections (`section` = its watchKey). */
export interface WatchTarget {
  code: string;
  section?: string;
  name?: string;
}

interface Item {
  key: string;
  /** As the portal writes it */
  code: string;
  name: string;
  sections: Course[];
}

interface Pick {
  all: boolean;
  keys: Set<string>;
}

interface Group {
  key: string;
  /** null: the major has no plan, so its courses show as one list with no levels */
  title: string | null;
  items: Item[];
}

const OTHERS = 'others';

const levelTitle = (level: string): string => {
  if (level === ELECTIVES) return tr('المقررات الاختيارية', 'Electives');
  const n = levelOrder(level);
  if (isEnglish() && level.startsWith('المستوى') && n >= 1 && n < 99) return `Level ${n}`;
  return level;
};

/** «3 مفتوحة، 1 مغلقة» */
export const openClosedWords = (sections: readonly Course[]): string => {
  const open = sections.filter((s) => s.status === 'open').length;
  const closed = sections.filter((s) => s.status === 'closed').length;
  return [open ? tr(`${open} مفتوحة`, `${open} open`) : null, closed ? tr(`${closed} مغلقة`, `${closed} closed`) : null]
    .filter(Boolean)
    .join(tr('، ', ', '));
};

const bySection = (a: Course, b: Course) => (Number(a.section) || 0) - (Number(b.section) || 0) || a.section.localeCompare(b.section);

export function WatchPicker({
  majorLabel,
  termLabel,
  courses,
  plan,
  watches,
  onBack,
  onDone,
}: {
  majorLabel: string;
  termLabel: string;
  /** The term's offered sections */
  courses: Course[];
  /** The plan; undefined while it loads, null when the major has none */
  plan: Plan | null | undefined;
  watches: readonly Watch[];
  onBack: () => void;
  /** Everything ticked now (what was watched and is no longer ticked stops) */
  onDone: (targets: WatchTarget[]) => void;
}) {
  // The tour points at the first level, the first course shown and its «عرض الشعب», then «مراقبة»
  // (components/AppTours.tsx); what isn't on screen is skipped.
  const levelRef = useTourTarget(TOUR_TARGETS.wpickLevel);
  const courseRef = useTourTarget(TOUR_TARGETS.wpickCourse);
  const sectionsRef = useTourTarget(TOUR_TARGETS.wpickSections);
  const saveRef = useTourTarget(TOUR_TARGETS.wpickSave);
  const items = useMemo(() => {
    const map = new Map<string, Item>();
    for (const c of courses) {
      const key = planCode(c.code);
      const had = map.get(key);
      if (had) had.sections.push(c);
      else map.set(key, { key, code: displayCode(c.code), name: c.name, sections: [c] });
    }
    for (const i of map.values()) i.sections.sort(bySection);
    return map;
  }, [courses]);

  const [picks, setPicks] = useState<Map<string, Pick>>(() => {
    const m = new Map<string, Pick>();
    for (const w of watches) {
      const key = planCode(w.code);
      const p = m.get(key) ?? { all: false, keys: new Set<string>() };
      if (w.section) p.keys.add(w.section);
      else p.all = true;
      m.set(key, p);
    }
    return m;
  });
  /** Courses open to their sections */
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  /** Levels the student opened (true) or closed (false); the others go by `startOpen` */
  const [levelOpen, setLevelOpen] = useState<Map<string, boolean>>(() => new Map());
  /** What was watched on arrival: its levels start open */
  const [startOpen] = useState(() => new Set(watches.map((w) => planCode(w.code))));
  const [q, setQ] = useState('');

  const picked = (key: string): number => {
    const p = picks.get(key);
    return p ? (p.all ? 1 : p.keys.size) : 0;
  };
  const count = [...picks.keys()].reduce((n, key) => n + picked(key), 0);

  const groups = useMemo((): Group[] => {
    if (plan === undefined) return [];
    const out: Group[] = [];
    const placed = new Set<string>();
    if (plan) {
      const levels = new Map<string, Item[]>();
      for (const c of plan.courses) {
        const item = items.get(c.code);
        if (!item || placed.has(item.key)) continue;
        placed.add(item.key);
        const list = levels.get(c.level) ?? [];
        list.push(item);
        levels.set(c.level, list);
      }
      [...levels.keys()].sort((a, b) => levelOrder(a) - levelOrder(b)).forEach((level) => out.push({ key: level, title: levelTitle(level), items: levels.get(level)! }));
    }
    const rest = [...items.values()].filter((i) => !placed.has(i.key)).sort((a, b) => a.key.localeCompare(b.key));
    if (rest.length) out.push({ key: OTHERS, title: out.length ? tr('مقررات أخرى مطروحة', 'Other offered courses') : null, items: rest });
    return out;
  }, [plan, items]);

  const query = normalizeName(q);
  const shown = useMemo(() => {
    if (!query) return groups;
    const codeQuery = query.replace(/\s+/g, '').toLowerCase();
    const match = (i: Item) => normalizeName(i.name).includes(query) || normalizeName(i.code).includes(query) || i.key.toLowerCase().includes(codeQuery);
    return groups.map((g) => ({ ...g, items: g.items.filter(match) })).filter((g) => g.items.length > 0);
  }, [groups, query]);

  const isOpen = (g: Group) => !!query || !g.title || (levelOpen.get(g.key) ?? g.items.some((i) => startOpen.has(i.key)));
  const toggleOpen = (g: Group) => setLevelOpen((m) => new Map(m).set(g.key, !isOpen(g)));
  /** The first course on screen, for the tour */
  const firstShown = shown.find(isOpen)?.items[0]?.key;

  const limit = () =>
    appAlert(
      tr('وصلت إلى الحد', 'Limit reached'),
      tr(`يمكنك مراقبة ${MAX_WATCHED} مقرراً أو شعبة في الوقت نفسه.`, `You can watch up to ${MAX_WATCHED} courses or sections at a time.`),
      [{ text: tr('حسناً', 'OK') }],
    );

  /** A level's box: on when every course in it is watched whole, «–» when something in it is. */
  const levelState = (g: Group): 'on' | 'some' | 'off' =>
    g.items.every((i) => picks.get(i.key)?.all) ? 'on' : g.items.some((i) => picked(i.key) > 0) ? 'some' : 'off';

  const toggleLevel = (g: Group) => {
    const next = new Map(picks);
    if (levelState(g) === 'on') {
      for (const i of g.items) next.delete(i.key);
    } else {
      // Each course of the level watched whole (one of the MAX_WATCHED each).
      if (count - g.items.reduce((n, i) => n + picked(i.key), 0) + g.items.length > MAX_WATCHED) return limit();
      for (const i of g.items) next.set(i.key, { all: true, keys: new Set() });
      if (g.title && !query) setLevelOpen((m) => new Map(m).set(g.key, true));
    }
    setPicks(next);
  };

  const toggleCourse = (item: Item) => {
    const p = picks.get(item.key);
    const next = new Map(picks);
    if (p?.all) next.delete(item.key);
    else {
      if (count - (p?.keys.size ?? 0) + 1 > MAX_WATCHED) return limit();
      next.set(item.key, { all: true, keys: new Set() });
    }
    setPicks(next);
  };

  const toggleSection = (item: Item, s: Course) => {
    const key = watchKey(s);
    const p = picks.get(item.key);
    const next = new Map(picks);
    if (p?.all) {
      // From the whole course to its sections, but this one
      const keys = new Set(item.sections.map(watchKey).filter((k) => k !== key));
      if (count - 1 + keys.size > MAX_WATCHED) return limit();
      next.set(item.key, { all: false, keys });
    } else {
      const keys = new Set(p?.keys ?? []);
      if (keys.has(key)) keys.delete(key);
      else {
        if (count + 1 > MAX_WATCHED) return limit();
        keys.add(key);
      }
      if (keys.size) next.set(item.key, { all: false, keys });
      else next.delete(item.key);
    }
    setPicks(next);
  };

  const done = () => {
    const targets: WatchTarget[] = [];
    for (const [key, p] of picks) {
      const item = items.get(key);
      const kept = watches.filter((w) => planCode(w.code) === key);
      const code = item?.code ?? kept[0]?.code ?? key;
      const name = item?.name ?? kept[0]?.name;
      if (p.all) targets.push({ code, name });
      else for (const k of p.keys) targets.push({ code, section: k, name });
    }
    onDone(targets);
  };

  const changed = (() => {
    const before = new Set(watches.map((w) => `${planCode(w.code)}#${w.section ?? ''}`));
    const now = new Set([...picks].flatMap(([key, p]) => (p.all ? [`${key}#`] : [...p.keys].map((k) => `${key}#${k}`))));
    return before.size !== now.size || [...now].some((k) => !before.has(k));
  })();

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[styles.top, { flexDirection: row }]}>
        <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <AppText weight="bold" size={15} accessibilityRole="header">
            {tr('اختر ما تراقبه', 'Choose what to watch')}
          </AppText>
          <AppText size={12} color={colors.muted} numberOfLines={1}>
            {`${majorLabel} · ${termLabel}`}
          </AppText>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.searchWrap}>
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
        ) : shown.length === 0 ? (
          <AppText size={13} color={colors.muted} align="center" style={{ paddingVertical: 24 }}>
            {tr('لا توجد نتائج', 'No results')}
          </AppText>
        ) : (
          <View style={styles.list}>
            {shown.map((g, gi) => {
              const expanded = isOpen(g);
              const level = levelState(g);
              const some = g.items.filter((i) => picked(i.key) > 0).length;
              return (
                <View key={g.key}>
                  {g.title ? (
                    <View ref={gi === 0 ? levelRef : undefined} collapsable={gi === 0 ? false : undefined} style={[styles.levelHead, gi > 0 && styles.levelGap, { flexDirection: row }]}>
                      <Pressable
                        onPress={() => toggleLevel(g)}
                        hitSlop={8}
                        accessibilityRole="checkbox"
                        accessibilityLabel={g.key === OTHERS ? tr('كل المقررات الأخرى المطروحة', 'All other offered courses') : tr(`كل مقررات ${g.title}`, `All of ${g.title}`)}
                        accessibilityState={{ checked: level === 'on' ? true : level === 'some' ? 'mixed' : false }}>
                        <Box state={level} />
                      </Pressable>
                      <Pressable
                        onPress={() => toggleOpen(g)}
                        disabled={!!query}
                        style={{ flex: 1, flexDirection: row, alignItems: 'center', gap: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel={g.title}
                        accessibilityState={{ expanded }}>
                        <AppText size={13} weight="bold" color={colors.muted} style={{ flex: 1 }}>
                          {g.title}
                        </AppText>
                        <AppText size={11.5} color={colors.faint}>
                          {some ? tr(`${some} من ${g.items.length}`, `${some} of ${g.items.length}`) : coursesLabel(g.items.length)}
                        </AppText>
                        {!query ? <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={18} color={colors.faint} /> : null}
                      </Pressable>
                    </View>
                  ) : null}
                  {expanded
                    ? g.items.map((item, i) => {
                        const p = picks.get(item.key);
                        const state = p?.all ? 'on' : p?.keys.size ? 'some' : 'off';
                        const sectionsOpen = open.has(item.key);
                        const first = item.key === firstShown;
                        return (
                          <View key={item.key} style={i > 0 ? styles.divided : undefined}>
                            <View style={[styles.courseRow, { flexDirection: row }]}>
                              <Pressable
                                ref={first ? courseRef : undefined}
                                collapsable={first ? false : undefined}
                                onPress={() => toggleCourse(item)}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: state === 'on' ? true : state === 'some' ? 'mixed' : false }}
                                accessibilityLabel={`${item.code} ${item.name}`}
                                style={({ pressed }) => [{ flex: 1, flexDirection: row, alignItems: 'center', gap: 10 }, pressed && { opacity: 0.7 }]}>
                                <Box state={state} />
                                <View style={{ flex: 1 }}>
                                  <AppText size={14} weight="semibold" numberOfLines={1}>
                                    {`${item.code} · ${item.name}`}
                                  </AppText>
                                  <AppText size={12} color={colors.muted}>
                                    {state === 'some'
                                      ? tr(`${p!.keys.size} من ${item.sections.length} شعبة`, `${p!.keys.size} of ${item.sections.length} sections`)
                                      : [tr('كل الشعب', 'All sections'), openClosedWords(item.sections)].filter(Boolean).join(' · ')}
                                  </AppText>
                                </View>
                              </Pressable>
                              <IconButton
                                ref={first ? sectionsRef : undefined}
                                icon={sectionsOpen ? 'chevronUp' : 'chevronDown'}
                                label={sectionsOpen ? tr('إخفاء الشعب', 'Hide sections') : tr('عرض الشعب', 'Show sections')}
                                tone="muted"
                                onPress={() =>
                                  setOpen((cur) => {
                                    const next = new Set(cur);
                                    if (next.has(item.key)) next.delete(item.key);
                                    else next.add(item.key);
                                    return next;
                                  })
                                }
                              />
                            </View>
                            {sectionsOpen
                              ? item.sections.map((s) => {
                                  const on = !!p?.all || !!p?.keys.has(watchKey(s));
                                  const activity = activityLabel(s);
                                  return (
                                    <Pressable
                                      key={watchKey(s)}
                                      onPress={() => toggleSection(item, s)}
                                      accessibilityRole="checkbox"
                                      accessibilityState={{ checked: on }}
                                      accessibilityLabel={tr(`الشعبة ${s.section}`, `Section ${s.section}`)}
                                      style={({ pressed }) => [styles.sectionRow, { flexDirection: row }, pressed && { backgroundColor: colors.surfaceMuted }]}>
                                      <Box state={on ? 'on' : 'off'} small />
                                      <View style={{ flex: 1 }}>
                                        <AppText size={13.5} weight="semibold">
                                          {[tr(`الشعبة ${s.section}`, `Section ${s.section}`), activity].filter(Boolean).join(' · ')}
                                        </AppText>
                                        <AppText size={11.5} color={colors.muted} numberOfLines={1}>
                                          {formatMeetingLines(s).join(tr('، ', ', ')) || tr('بلا موعد', 'No time yet')}
                                        </AppText>
                                      </View>
                                      {s.status === 'open' ? (
                                        <Tag label={tr('مفتوحة', 'Open')} tone="ok" />
                                      ) : s.status === 'closed' ? (
                                        <Tag label={tr('مغلقة', 'Closed')} tone="danger" />
                                      ) : null}
                                    </Pressable>
                                  );
                                })
                              : null}
                          </View>
                        );
                      })
                    : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <View style={styles.bottom}>
        <AppText size={12} color={colors.muted} align="center">
          {count === 0
            ? tr('اختر مقرراً كاملاً، أو افتحه واختر شعبة منه.', 'Pick a whole course, or open it and pick a section.')
            : tr(`${count} من ${MAX_WATCHED}`, `${count} of ${MAX_WATCHED}`)}
        </AppText>
        <Button ref={saveRef} label={count ? tr(`مراقبة (${count})`, `Watch (${count})`) : tr('حفظ', 'Save')} icon="bell" disabled={!changed} onPress={done} />
      </View>
      {/* Once the study plan's levels are in: their headings move the first course down. */}
      {plan !== undefined ? <FeatureTour name="watchPick" /> : null}
    </SafeAreaView>
  );
}

/** A checkbox: on, off, or some of the course's sections ("–"). */
function Box({ state, small = false }: { state: 'on' | 'off' | 'some'; small?: boolean }) {
  const size = small ? 20 : 22;
  return (
    <View style={[styles.box, { width: size, height: size }, state !== 'off' && styles.boxOn]}>
      {state === 'on' ? <Icon name="check" size={small ? 12 : 13} color="#FFFFFF" strokeWidth={3} /> : null}
      {state === 'some' ? <View style={{ width: 10, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF' }} /> : null}
    </View>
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
  searchWrap: { paddingHorizontal: 16, paddingTop: 12 },
  search: { alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.inputBg },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text, fontFamily: 'IBMPlexSansArabic_400Regular' },
  body: { padding: 16, gap: 14 },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 40 },
  list: { borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  levelHead: { alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: colors.surfaceMuted },
  levelGap: { borderTopWidth: 1, borderTopColor: colors.border },
  divided: { borderTopWidth: 1, borderTopColor: colors.border },
  courseRow: { alignItems: 'center', gap: 6, paddingStart: 14, paddingEnd: 6, paddingVertical: 10 },
  sectionRow: { alignItems: 'center', gap: 10, paddingStart: 46, paddingEnd: 14, paddingVertical: 9 },
  box: { borderRadius: 6, borderWidth: 1.5, borderColor: colors.accentBorder, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  bottom: { gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
});
