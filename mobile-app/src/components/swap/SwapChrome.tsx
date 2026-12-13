/**
 * The «تبديل الشعب» screens' shared chrome (app/swap.tsx, swap-add.tsx, swap-mine.tsx): the header,
 * the search box, section labels, the server's error texts and the screens' swapStyles.
 */
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { SafeAreaView } from '@/components/SafeAreaView';
import { UniversityLogo } from '@/components/UniversityPicker';
import { Icon } from '@/components/Icon';
import { IconButton } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { QU_ID, universityById } from '@/lib/portal/universities';
import { row, textStart } from '@/lib/rtl';
import type { SwapFailure } from '@/lib/swapApi';
import { colors, fonts } from '@/lib/theme';

export function swapFailureText(f: SwapFailure): string {
  if (f === 'network') return tr('تعذّر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.', 'Couldn’t connect. Check the internet and try again.');
  if (f === 'busy') return tr('طلبات كثيرة في وقت قصير. حاول بعد دقيقة.', 'Too many tries in a short time. Try again in a minute.');
  if (f === 'gone') return tr('هذا الطلب لم يعد متاحًا.', 'This request is no longer there.');
  if (f === 'too-many') return tr('لديك 10 طلبات نشطة في هذا المقر. احذف أحدها أو علّمه «تم التبديل» أولًا.', 'You have 10 active requests on this campus. Delete one or mark it swapped first.');
  return tr('حدث خطأ في الخادم. حاول مرة أخرى بعد قليل.', 'Something went wrong on the server. Try again in a moment.');
}

export function Header({ title, onBack, children }: { title: string; onBack: () => void; children?: ReactNode }) {
  return (
    <View style={[swapStyles.top, { flexDirection: row }]}>
      <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
      <AppText weight="bold" size={15} align="center" style={{ flex: 1 }} accessibilityRole="header" numberOfLines={1}>
        {title}
      </AppText>
      {children ?? <View style={{ width: 40 }} />}
    </View>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <View style={[swapStyles.search, { flexDirection: row }, !!value && { borderColor: colors.accent }]}>
      <Icon name="search" size={18} color={colors.faint} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        style={[swapStyles.searchInput, { textAlign: textStart }]}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        autoCorrect={false}
      />
      {value ? (
        <Pressable onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel={tr('مسح', 'Clear')} hitSlop={8}>
          <Icon name="x" size={16} color={colors.faint} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function SectionLabel({ children }: { children: string }) {
  return (
    <AppText size={12.5} weight="semibold" color={colors.faint} style={{ paddingHorizontal: 6, paddingTop: 4 }}>
      {children}
    </AppText>
  );
}

const QU = universityById(QU_ID)!;

/** «اختر جامعتك»: the first page of the swap and the watch (Qassim only for now; more later). */
export function UniversityStep({ title, text, onBack, onPick }: { title: string; text: string; onBack: () => void; onPick: () => void }) {
  return (
    <SafeAreaView style={swapStyles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <Header title={title} onBack={onBack} />
      <ScrollView contentContainerStyle={swapStyles.body}>
        <View style={{ gap: 4 }}>
          <AppText size={18} weight="bold">
            {tr('اختر جامعتك', 'Choose your university')}
          </AppText>
          <AppText size={13} color={colors.muted}>
            {text}
          </AppText>
        </View>
        <View style={{ flexDirection: row, gap: 10 }}>
          <Pressable
            onPress={onPick}
            accessibilityRole="button"
            accessibilityLabel={tr(QU.name, QU.nameEn)}
            style={({ pressed }) => [swapStyles.uniTile, swapStyles.uniTileOn, pressed && { backgroundColor: colors.surfaceMuted }]}>
            <UniversityLogo id={QU.id} width={130} height={44} />
            <AppText size={14} weight="bold" align="center">
              {tr(QU.name, QU.nameEn)}
            </AppText>
          </Pressable>
          <View style={[swapStyles.uniTile, swapStyles.uniSoon]}>
            <View style={swapStyles.soonIcon}>
              <Icon name="university" size={22} color={colors.faint} />
            </View>
            <AppText size={13} color={colors.muted} align="center">
              {tr('جامعات أخرى قريبًا', 'More universities soon')}
            </AppText>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export const swapStyles = StyleSheet.create({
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
  body: { padding: 16, gap: 10 },
  bottom: { gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  group: { borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
  divider: { height: 1, backgroundColor: colors.border },
  choice: { alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.placeholder, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.accent },
  search: { alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  searchInput: { flex: 1, height: 44, fontSize: 14, color: colors.text, fontFamily: fonts.regular },
  chip: { alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  count: { minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
  mineBtn: { alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.accentTint },
  mineCount: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  uniTile: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 18, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  uniTileOn: { borderColor: colors.accent, borderWidth: 2 },
  uniSoon: { backgroundColor: colors.surfaceMuted },
  soonIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 32, paddingHorizontal: 16 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accentTint, alignItems: 'center', justifyContent: 'center' },
});
