/**
 * The add form's section lists (app/swap-add.tsx), inside a PickerSheet:
 * - CoursePicker: the major's offered courses (QU's public page) to open, each with its sections to
 *   pick one from, and «لم تجد الشعبة؟ أدخلها يدويًا» at the end;
 * - OwnSectionPicker: the chosen course's other sections, «لا أملك شعبة», and a typed number;
 * - ManualEntry: a course code and section number typed by hand.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { Button, Tag } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { activityLabel, formatMeetingLines } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { row, textStart } from '@/lib/rtl';
import { cleanCode, cleanNum, type SwapSection } from '@/lib/swaps';
import { colors, fonts } from '@/lib/theme';
import type { Course } from '@/lib/types';

/** A section of the offered list as a swap keeps it. */
export function sectionOf(c: Course): SwapSection {
  const slots = (c.timeSlots?.length ? c.timeSlots : c.days.length && c.startTime ? [{ days: c.days, startTime: c.startTime, endTime: c.endTime }] : []).map((s) => ({
    days: s.days,
    startTime: s.startTime,
    endTime: s.endTime,
  }));
  return { num: c.section, ...(c.activity ? { activity: c.activity } : {}), ...(c.instructor ? { instructor: c.instructor } : {}), ...(slots.length ? { slots } : {}) };
}

export interface CourseGroup {
  code: string;
  name: string;
  sections: Course[];
}

/** The offered list grouped by course, in the page's order. */
export function groupCourses(courses: readonly Course[]): CourseGroup[] {
  const map = new Map<string, CourseGroup>();
  for (const c of courses) {
    const code = displayCode(c.code);
    const g = map.get(code) ?? { code, name: c.name, sections: [] };
    // A section with a lecture and a lab is two rows with one number: keep the first.
    if (!g.sections.some((s) => s.section === c.section)) g.sections.push(c);
    map.set(code, g);
  }
  return [...map.values()];
}

function Radio({ on }: { on: boolean }) {
  return <View style={[styles.radio, on && { borderColor: colors.accent }]}>{on ? <View style={styles.radioDot} /> : null}</View>;
}

function SectionRow({ c, on, onPress }: { c: Course; on: boolean; onPress: () => void }) {
  const activity = activityLabel(c);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      style={({ pressed }) => [styles.section, { flexDirection: row }, on && styles.sectionOn, pressed && !on && { backgroundColor: colors.surfaceMuted }]}>
      <Radio on={on} />
      <View style={{ flex: 1, gap: 1 }}>
        <AppText size={13.5} weight="semibold">
          {[tr(`الشعبة ${c.section}`, `Section ${c.section}`), activity].filter(Boolean).join(' · ')}
        </AppText>
        <AppText size={11.5} color={colors.faint}>
          {formatMeetingLines(c).join(tr('، ', ', '))}
        </AppText>
        {c.instructor ? (
          <AppText size={11.5} color={colors.faint} numberOfLines={1}>
            {c.instructor}
          </AppText>
        ) : null}
      </View>
      {c.status === 'open' ? <Tag label={tr('مفتوحة', 'Open')} tone="ok" /> : c.status === 'closed' ? <Tag label={tr('مغلقة', 'Closed')} tone="danger" /> : null}
    </Pressable>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <View style={[styles.search, { flexDirection: row }]}>
      <Icon name="search" size={18} color={colors.faint} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={tr('ابحث برمز المقرر أو اسمه أو رقم الشعبة', 'Search by course code, name or section')}
        placeholderTextColor={colors.placeholder}
        style={[styles.input, { textAlign: textStart }]}
        autoCorrect={false}
      />
    </View>
  );
}

function ManualLink({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[styles.manual, { flexDirection: row }]} hitSlop={6}>
      <Icon name="pen" size={16} color={colors.accent} />
      <AppText size={13.5} weight="semibold" color={colors.accent}>
        {tr('لم تجد الشعبة؟ أدخلها يدويًا', 'Not there? Type it by hand')}
      </AppText>
    </Pressable>
  );
}

const squash = (s: string) => s.toUpperCase().replace(/[\s.\-_]/g, '');

export function CoursePicker({
  groups,
  value,
  onPick,
  onManual,
}: {
  groups: CourseGroup[];
  /** The chosen course code and section number */
  value: { code: string; num: string } | null;
  onPick: (g: CourseGroup, c: Course) => void;
  onManual: () => void;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(value?.code ?? null);
  const query = q.trim();
  const shown = useMemo(() => {
    if (!query) return groups;
    const sq = squash(query);
    return groups.filter((g) => squash(g.code).includes(sq) || g.name.includes(query) || g.sections.some((s) => s.section.includes(query)));
  }, [groups, query]);
  return (
    <View style={{ gap: 8, paddingBottom: 8 }}>
      <SearchField value={q} onChange={setQ} />
      {shown.map((g) => {
        const isOpen = open === g.code || (!!query && shown.length <= 3);
        return (
          <View key={g.code}>
            <Pressable
              onPress={() => setOpen(isOpen ? null : g.code)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              style={[styles.course, { flexDirection: row }, isOpen && { backgroundColor: colors.surfaceMuted }]}>
              <View style={{ flex: 1 }}>
                <AppText size={14} weight="bold">
                  {g.code}
                </AppText>
                <AppText size={12} color={colors.muted} numberOfLines={1}>
                  {[g.name, tr(`${g.sections.length} شعب`, `${g.sections.length} sections`)].filter(Boolean).join(' · ')}
                </AppText>
              </View>
              <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={18} color={colors.faint} />
            </Pressable>
            {isOpen ? (
              <View style={{ gap: 4, paddingTop: 4 }}>
                {g.sections.map((c) => (
                  <SectionRow key={c.section} c={c} on={value?.code === g.code && value.num === c.section} onPress={() => onPick(g, c)} />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
      {shown.length === 0 ? (
        <AppText size={13} color={colors.muted} align="center" style={{ paddingVertical: 12 }}>
          {tr('لا يوجد مقرر بهذا البحث في تخصصك.', 'No course matches in your major.')}
        </AppText>
      ) : null}
      <ManualLink onPress={onManual} />
    </View>
  );
}

export function OwnSectionPicker({
  sections,
  wanted,
  value,
  onPick,
  onNone,
  onManual,
}: {
  sections: Course[];
  wanted: string;
  value: string | null;
  onPick: (c: Course) => void;
  onNone: () => void;
  onManual: () => void;
}) {
  return (
    <View style={{ gap: 4, paddingBottom: 8 }}>
      <Pressable
        onPress={onNone}
        accessibilityRole="radio"
        accessibilityState={{ selected: value === null }}
        style={[styles.section, { flexDirection: row }, value === null && styles.sectionOn]}>
        <Radio on={value === null} />
        <View style={{ flex: 1 }}>
          <AppText size={13.5} weight="semibold">
            {tr('لا أملك شعبة', 'I have no section')}
          </AppText>
          <AppText size={11.5} color={colors.faint}>
            {tr('غير مسجّل في المقرر', 'Not registered in the course')}
          </AppText>
        </View>
      </Pressable>
      {sections
        .filter((c) => c.section !== wanted)
        .map((c) => (
          <SectionRow key={c.section} c={c} on={value === c.section} onPress={() => onPick(c)} />
        ))}
      <ManualLink onPress={onManual} />
    </View>
  );
}

/** Typed by hand: the course code (unless it is fixed) and the section number. */
export function ManualEntry({ code: fixedCode, onDone }: { code?: string; onDone: (code: string, num: string) => void }) {
  const [code, setCode] = useState(fixedCode ?? '');
  const [num, setNum] = useState('');
  const [tried, setTried] = useState(false);
  const okCode = fixedCode ?? cleanCode(code);
  const okNum = cleanNum(num);
  return (
    <View style={{ gap: 12, paddingBottom: 8 }}>
      <AppText size={13} color={colors.muted}>
        {fixedCode
          ? tr(`رقم شعبتك في ${displayCode(fixedCode)}.`, `Your section number in ${displayCode(fixedCode)}.`)
          : tr('للمقررات التي ليست في صفحة تخصصك. لن نعرض وقت الشعبة لأنها ليست في القائمة.', 'For courses not on your major’s page. The section’s time isn’t shown, since it isn’t on the list.')}
      </AppText>
      {!fixedCode ? (
        <View style={{ gap: 6 }}>
          <AppText size={12.5} weight="semibold" color={colors.muted}>
            {tr('رمز المقرر', 'Course code')}
          </AppText>
          <TextInput
            value={code}
            onChangeText={setCode}
            placeholder={tr('مثال: CS 222', 'e.g. CS 222')}
            placeholderTextColor={colors.placeholder}
            autoCapitalize="characters"
            autoCorrect={false}
            style={[styles.box, { textAlign: textStart }, tried && !okCode && styles.boxBad]}
          />
          {tried && !okCode ? (
            <AppText size={12} color={colors.danger}>
              {tr('اكتب رمزًا مثل CS 222', 'Type a code like CS 222')}
            </AppText>
          ) : null}
        </View>
      ) : null}
      <View style={{ gap: 6 }}>
        <AppText size={12.5} weight="semibold" color={colors.muted}>
          {tr('رقم الشعبة', 'Section number')}
        </AppText>
        <TextInput
          value={num}
          onChangeText={setNum}
          placeholder={tr('مثال: 5989', 'e.g. 5989')}
          placeholderTextColor={colors.placeholder}
          keyboardType="number-pad"
          style={[styles.box, { textAlign: textStart }, tried && !okNum && styles.boxBad]}
        />
        {tried && !okNum ? (
          <AppText size={12} color={colors.danger}>
            {tr('أرقام فقط', 'Digits only')}
          </AppText>
        ) : null}
      </View>
      <Button
        label={tr('تم', 'Done')}
        onPress={() => {
          setTried(true);
          if (okCode && okNum) onDone(okCode, okNum);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.placeholder, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.accent },
  section: { alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: 'transparent' },
  sectionOn: { backgroundColor: colors.accentTint, borderColor: colors.accentBorder },
  course: { alignItems: 'center', gap: 10, padding: 12, borderRadius: 12 },
  search: { alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border },
  input: { flex: 1, height: 44, fontSize: 14, color: colors.text, fontFamily: fonts.regular },
  manual: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10 },
  box: { height: 48, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, fontSize: 15, color: colors.text, fontFamily: fonts.medium },
  boxBad: { borderColor: colors.danger },
});
