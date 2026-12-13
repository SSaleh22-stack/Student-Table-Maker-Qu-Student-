/**
 * The swap list's filter (app/swap.tsx, the icon beside the search), as drawn in Figma ("Swap and
 * watch v2", S2): «الكلية» and «المقرر», each a collapsible section, one open at a time, listing what
 * the campus's requests hold with their counts. Several of each may be ticked; nothing ticked = all.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { Button } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { tr } from '@/lib/i18n';
import { row, textStart } from '@/lib/rtl';
import type { SwapItem } from '@/lib/swaps';
import { colors, fonts } from '@/lib/theme';

export interface SwapFilterValue {
  colleges: string[];
  courses: string[];
}

export const NO_FILTER: SwapFilterValue = { colleges: [], courses: [] };

/** Whether a request passes the filter. */
export const passes = (f: SwapFilterValue, i: SwapItem): boolean =>
  (!f.colleges.length || (!!i.college && f.colleges.includes(i.college))) && (!f.courses.length || f.courses.includes(displayCode(i.code)));

const countWords = (n: number) => (n === 1 ? tr('طلب واحد', '1 request') : n === 2 ? tr('طلبان', '2 requests') : tr(`${n} طلبات`, `${n} requests`));

function Check({ on }: { on: boolean }) {
  return <View style={[styles.check, on && styles.checkOn]}>{on ? <Icon name="check" size={15} color="#FFFFFF" strokeWidth={3} /> : null}</View>;
}

function Option({ label, sub, on, onPress }: { label: string; sub: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      style={({ pressed }) => [styles.option, { flexDirection: row }, on && { backgroundColor: colors.accentTint }, pressed && !on && { backgroundColor: colors.surfaceMuted }]}>
      <Check on={on} />
      <View style={{ flex: 1 }}>
        <AppText size={14} weight={on ? 'semibold' : 'regular'}>
          {label}
        </AppText>
        <AppText size={11.5} color={colors.faint}>
          {sub}
        </AppText>
      </View>
    </Pressable>
  );
}

function Head({ label, summary, open, onPress }: { label: string; summary: string; open: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: open }} style={[styles.head, { flexDirection: row }]}>
      <View style={{ flex: 1 }}>
        <AppText size={14} weight="bold">
          {label}
        </AppText>
        <AppText size={12} color={summary ? colors.accentDark : colors.faint} numberOfLines={1}>
          {summary || tr('الكل', 'All')}
        </AppText>
      </View>
      <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} color={colors.faint} />
    </Pressable>
  );
}

export function SwapFilterSheet({
  items,
  value,
  onApply,
}: {
  /** The campus's open requests (the phone's own left out) */
  items: SwapItem[];
  value: SwapFilterValue;
  onApply: (v: SwapFilterValue) => void;
}) {
  const [colleges, setColleges] = useState<string[]>(value.colleges);
  const [courses, setCourses] = useState<string[]>(value.courses);
  const [open, setOpen] = useState<'college' | 'course' | null>(null);
  const [q, setQ] = useState('');

  const collegeCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) if (i.college) m.set(i.college, (m.get(i.college) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ar'));
  }, [items]);
  // The courses of the ticked colleges (all, when none is ticked).
  const courseCounts = useMemo(() => {
    const m = new Map<string, { name?: string; n: number }>();
    for (const i of items) {
      if (colleges.length && (!i.college || !colleges.includes(i.college))) continue;
      const code = displayCode(i.code);
      const e = m.get(code) ?? { name: i.name, n: 0 };
      e.n += 1;
      e.name ??= i.name;
      m.set(code, e);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [items, colleges]);

  const query = q.trim().toUpperCase().replace(/[\s.\-_]/g, '');
  const shownCourses = courseCounts.filter(([code, e]) => !query || code.replace(/\s/g, '').includes(query) || (e.name ?? '').includes(q.trim()));
  const keptCourses = courses.filter((c) => courseCounts.some(([code]) => code === c));
  const result = items.filter((i) => passes({ colleges, courses: keptCourses }, i)).length;
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <View style={{ gap: 8, paddingBottom: 8 }}>
      <Head label={tr('الكلية', 'College')} summary={colleges.join('، ')} open={open === 'college'} onPress={() => setOpen(open === 'college' ? null : 'college')} />
      {open === 'college' ? (
        <View style={styles.list}>
          {collegeCounts.length ? (
            collegeCounts.map(([c, n]) => <Option key={c} label={c} sub={countWords(n)} on={colleges.includes(c)} onPress={() => setColleges(toggle(colleges, c))} />)
          ) : (
            <AppText size={12.5} color={colors.faint} style={{ padding: 8 }}>
              {tr('لا توجد كليات في الطلبات بعد.', 'No colleges in the requests yet.')}
            </AppText>
          )}
        </View>
      ) : null}
      <Head label={tr('المقرر', 'Course')} summary={keptCourses.join('، ')} open={open === 'course'} onPress={() => setOpen(open === 'course' ? null : 'course')} />
      {open === 'course' ? (
        <View style={styles.list}>
          <View style={[styles.search, { flexDirection: row }]}>
            <Icon name="search" size={16} color={colors.faint} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={tr('ابحث برمز المقرر أو اسمه', 'Search by course code or name')}
              placeholderTextColor={colors.placeholder}
              autoCorrect={false}
              style={[styles.input, { textAlign: textStart }]}
            />
          </View>
          {shownCourses.map(([code, e]) => (
            <Option key={code} label={code} sub={[e.name, countWords(e.n)].filter(Boolean).join(' · ')} on={courses.includes(code)} onPress={() => setCourses(toggle(courses, code))} />
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: row, gap: 8, paddingTop: 4 }}>
        <Button
          label={result === 1 ? tr('عرض طلب واحد', 'Show 1 request') : result === 2 ? tr('عرض طلبين', 'Show 2 requests') : tr(`عرض ${result} طلبات`, `Show ${result} requests`)}
          onPress={() => onApply({ colleges, courses: keptCourses })}
          style={{ flex: 1 }}
        />
        <Button
          label={tr('مسح', 'Clear')}
          variant="outline"
          onPress={() => {
            setColleges([]);
            setCourses([]);
          }}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.surfaceMuted },
  list: { gap: 2, paddingHorizontal: 4 },
  option: { alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12 },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.placeholder, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  search: { alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 12, marginBottom: 4, borderRadius: 10, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border },
  input: { flex: 1, height: 40, fontSize: 13.5, color: colors.text, fontFamily: fonts.regular },
});
