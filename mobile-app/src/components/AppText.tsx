import { Platform, StyleSheet, Text, type TextProps } from 'react-native';

import { isRTL, textStart } from '@/lib/rtl';
import { colors, fonts, type FontWeightName } from '@/lib/theme';

interface AppTextProps extends TextProps {
  weight?: FontWeightName;
  size?: number;
  color?: string;
  align?: 'start' | 'center' | 'end';
}

/**
 * IBM Plex Sans Arabic draws down to 0.60em below the baseline (the dots under ي, ب, ج), but its
 * line box only reaches 0.415em. With a lineHeight set, Android and iOS cut the text at that box, so
 * the lowest dots come out clipped (on iOS the dots under a final ي lose their bottom half). This is
 * the extra room the glyphs need below the line box, for a given size and line height (a line height
 * under 1.5em trims the box further). The web draws past the box, so it needs none.
 */
const bottomRoom = (size: number, lineHeight: number) =>
  Math.ceil(size * 0.2 + Math.max(0, size * 1.5 - lineHeight) / 2);

/**
 * Text in IBM Plex Sans Arabic (it covers Latin too). Custom fonts pick their weight by family name
 * (fontWeight doesn't switch files on Android), so weight is a prop here.
 */
export function AppText({
  weight = 'regular',
  size = 14,
  color = colors.text,
  align = 'start',
  style,
  children,
  ...props
}: AppTextProps) {
  const textAlign = align === 'center' ? 'center' : align === 'start' ? textStart : textStart === 'right' ? 'left' : 'right';
  // Android measures IBM Plex Arabic a few pixels short of what it then draws, so the last word of a
  // one-line label dropped to a hidden second line («إضافة مقرر يدوياً» showed as «إضافة مقرر», «لا يتكرر»
  // as «لا»). A trailing space is measured but may hang past the edge, which gives the words that room.
  const hangingSpace = Platform.OS === 'android' && (typeof children === 'string' || Array.isArray(children)) ? ' ' : null;
  let fix = null;
  if (Platform.OS !== 'web') {
    const own = StyleSheet.flatten(style) ?? {};
    const room = bottomRoom(size, typeof own.lineHeight === 'number' ? own.lineHeight : Math.round(size * 1.5));
    const num = (...v: unknown[]) => (v.find((x) => typeof x === 'number') as number | undefined) ?? 0;
    // Added on top of any bottom padding/margin the caller already set.
    fix = {
      paddingBottom: num(own.paddingBottom, own.paddingVertical, own.padding) + room,
      marginBottom: num(own.marginBottom, own.marginVertical, own.margin) - room,
    };
  }
  return (
    <Text
      {...props}
      style={[
        {
          fontFamily: fonts[weight],
          fontSize: size,
          lineHeight: Math.round(size * 1.5),
          color,
          textAlign,
          writingDirection: isRTL ? 'rtl' : 'ltr',
        },
        style,
        // Padding lets the dots draw; the matching negative margin keeps the layout as it was.
        fix,
      ]}>
      {children}
      {hangingSpace}
    </Text>
  );
}
