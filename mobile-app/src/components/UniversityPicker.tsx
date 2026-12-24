/**
 * «اختر جامعتك أو كليتك»: the import's first step (app/import.tsx). The universities the import
 * offers (PICKER_UNIVERSITIES in lib/portal/universities.ts: those publishing sections), as a grid of logo tiles with a search box for the name. QU
 * always comes first; the university picked last time right after it, tagged «آخر استخدام» (the
 * picker still shows each time).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type LayoutChangeEvent } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { Tag } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { PICKER_UNIVERSITIES, universityById, type University } from '@/lib/portal/universities';
import { pickerOrder, searchUniversities } from '@/lib/portal/universitySearch';
import { UNIVERSITY_LOGOS } from '@/lib/portal/universityLogos';
import { row, textStart } from '@/lib/rtl';
import { colors } from '@/lib/theme';

/** The university picked last time (its id) */
const LAST_KEY = 'qu-student:import-university';
const GAP = 10;

/** The university picked last time, or null. */
export async function lastUniversity(): Promise<string | null> {
  try {
    const id = await AsyncStorage.getItem(LAST_KEY);
    return id && universityById(id) ? id : null;
  } catch {
    return null;
  }
}

export const rememberUniversity = (id: string) => AsyncStorage.setItem(LAST_KEY, id).catch(() => {});

/** A university's logo, fitted into its box (a white logo on a dark tile). */
export function UniversityLogo({ id, width, height }: { id: string; width: number; height: number }) {
  const logo = UNIVERSITY_LOGOS[id];
  if (!logo) return <View style={{ width, height }} />;
  return (
    <View style={[{ width, height, alignItems: 'center', justifyContent: 'center' }, logo.dark && styles.dark]}>
      <Image source={logo.source} contentFit="contain" style={{ width: logo.dark ? width - 12 : width, height: logo.dark ? height - 8 : height }} accessibilityIgnoresInvertColors />
    </View>
  );
}

/** The university picked in the first step, with «تغيير» to pick again. */
export function ChosenUniversity({ university, onChange }: { university: University; onChange: () => void }) {
  return (
    <View style={[styles.chosen, { flexDirection: row }]}>
      <UniversityLogo id={university.id} width={76} height={34} />
      <AppText size={14} weight="semibold" style={{ flex: 1 }} numberOfLines={2}>
        {tr(university.name, university.nameEn)}
      </AppText>
      <Pressable onPress={onChange} accessibilityRole="button" hitSlop={8}>
        <AppText size={13} weight="semibold" color={colors.accent}>
          {tr('تغيير', 'Change')}
        </AppText>
      </Pressable>
    </View>
  );
}

export function UniversityPicker({
  onPick,
  remember = true,
  current,
  universities = PICKER_UNIVERSITIES,
}: {
  onPick: (university: University) => void;
  /** Keep the pick as the import's «آخر استخدام» (the calendar keeps its own choice instead) */
  remember?: boolean;
  /** Marked «الحالية» instead of the import's last pick (the calendar's chosen university) */
  current?: string | null;
  /** The ones to choose from (the study plan has fewer than the import) */
  universities?: University[];
}) {
  const [importLast, setImportLast] = useState<string | null>(null);
  const last = current !== undefined ? current : importLast;
  const [q, setQ] = useState('');
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (current === undefined) void lastUniversity().then(setImportLast);
  }, [current]);

  const query = q.trim();
  const shown = useMemo(() => searchUniversities(pickerOrder(universities, last), query), [universities, last, query]);

  const columns = width >= 680 ? 4 : width >= 480 ? 3 : 2;
  const tileWidth = width ? Math.floor((width - GAP * (columns - 1)) / columns) : 0;

  const pick = (u: University) => {
    if (remember) void rememberUniversity(u.id);
    onPick(u);
  };
  const lastLabel = current !== undefined ? tr('الحالية', 'Current') : tr('آخر استخدام', 'Last used');

  return (
    <View style={{ gap: 12 }}>
      <AppText size={12.5} weight="semibold" color={colors.faint} style={styles.label}>
        {tr('اختر جامعتك أو كليتك', 'Choose your university or college')}
      </AppText>
      <View style={[styles.search, { flexDirection: row }]}>
        <Icon name="search" size={18} color={colors.faint} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder={tr('ابحث باسم الجامعة أو الكلية', 'Search by university or college name')}
          placeholderTextColor={colors.placeholder}
          style={[styles.searchInput, { textAlign: textStart }]}
          accessibilityLabel={tr('بحث', 'Search')}
          returnKeyType="search"
        />
      </View>
      <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={[styles.grid, { flexDirection: row }]}>
        {tileWidth > 0
          ? shown.map(({ university: u, alias }) => {
              const isLast = u.id === last && !query;
              // Found by another of its names (Jubail Industrial College): say so under its own.
              const also = alias ? tr(`ومنها ${alias.name}`, `Includes ${alias.nameEn}`) : null;
              return (
                <Pressable
                  key={u.id}
                  onPress={() => pick(u)}
                  accessibilityRole="button"
                  accessibilityLabel={[tr(u.name, u.nameEn), also, isLast ? lastLabel : null].filter(Boolean).join('، ')}
                  style={({ pressed }) => [
                    styles.tile,
                    { width: tileWidth },
                    isLast && styles.tileLast,
                    pressed && { backgroundColor: colors.surfaceMuted },
                  ]}>
                  <UniversityLogo id={u.id} width={tileWidth - 24} height={53} />
                  <AppText size={12.5} weight="semibold" align="center" numberOfLines={2}>
                    {tr(u.name, u.nameEn)}
                  </AppText>
                  {also ? (
                    <AppText size={11.5} weight="semibold" color={colors.accent} align="center" numberOfLines={2}>
                      {also}
                    </AppText>
                  ) : null}
                  {isLast ? (
                    <View style={styles.tag}>
                      <Tag label={lastLabel} tone="accent" />
                    </View>
                  ) : null}
                </Pressable>
              );
            })
          : null}
      </View>
      {shown.length === 0 ? (
        <AppText size={13} color={colors.muted} align="center" style={{ paddingVertical: 24 }}>
          {tr('لا توجد جامعة بهذا الاسم', 'No university by that name')}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { paddingHorizontal: 6 },
  search: { alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.inputBg },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, color: colors.text, fontFamily: 'IBMPlexSansArabic_400Regular' },
  grid: { flexWrap: 'wrap', gap: GAP },
  tile: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 26,
    paddingBottom: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tileLast: { borderColor: colors.accent, borderWidth: 1.5, backgroundColor: colors.accentTint },
  tag: { position: 'absolute', top: 6, end: 6 },
  dark: { backgroundColor: '#1C3354', borderRadius: 10 },
  chosen: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
});
