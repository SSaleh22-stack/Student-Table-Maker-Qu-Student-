/**
 * The page counter pill (Figma 06 pageFooter: the layers icon and '3 / 8', 14 semibold muted, white
 * pill with a small shadow). NB-49a: the page number lives here, not in a title bar.
 *
 * The editor places it (the reading-start bottom corner, in the footer band that editorFrames keeps
 * under the page area, so a bottom toolbar sits above it). A tap opens the pages view.
 *
 * The total is the counted pages (core/pages/autoPage.ts): the empty page at the end is not counted,
 * as in the pages panel's title and the library card, and while it is on screen the pill reads
 * 'صفحة جديدة' instead of a number past the total.
 */
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { tr } from '@/lib/i18n';
import { ltr, row } from '@/lib/rtl';
import { shadow } from '@/lib/theme';
import { pageNumbering } from '@/notebook/core/pages/autoPage';
import { nbColors } from '@/notebook/theme';

export interface PageCounterProps {
  /** 0-based index of the page on screen. */
  index: number;
  /** Every page of the notebook (the empty page at the end included). */
  count: number;
  /** The last page is an empty paper page (not counted). */
  lastBlank?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** '3 / 8' (numbers kept left to right inside Arabic text), or 'صفحة جديدة' on the uncounted last page. */
export function pageCounterText(index: number, count: number, lastBlank = false): string {
  const p = pageNumbering(index, count, lastBlank);
  return p.next ? tr('صفحة جديدة', 'New page') : ltr(`${p.n} / ${p.total}`);
}

function counterA11yLabel(index: number, count: number, lastBlank: boolean): string {
  const p = pageNumbering(index, count, lastBlank);
  if (p.next) return tr(`صفحة جديدة بعد الصفحة ${p.total}`, `New page after page ${p.total}`);
  return tr(`الصفحة ${p.n} من ${p.total}`, `Page ${p.n} of ${p.total}`);
}

export function PageCounter({ index, count, lastBlank = false, onPress, style }: PageCounterProps) {
  return (
    <View style={style} pointerEvents="box-none">
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={counterA11yLabel(index, count, lastBlank)}
        accessibilityHint={onPress ? tr('يفتح صفحات المذكرة', 'Opens the notebook pages') : undefined}
        style={({ pressed }) => [styles.pill, { flexDirection: row }, pressed && styles.pressed]}>
        <Icon name="layers" size={16} color={nbColors.muted} />
        <AppText size={14} weight="semibold" color={nbColors.muted} style={styles.num}>
          {pageCounterText(index, count, lastBlank)}
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: nbColors.surface,
    ...shadow,
  },
  num: { fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.8 },
});
