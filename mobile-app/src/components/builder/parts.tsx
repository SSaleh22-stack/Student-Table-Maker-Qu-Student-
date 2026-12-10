/**
 * Small pieces shared by the timetable builder's screens: a tick box, a step title, chips that
 * pick one value, a switch row and a small on/off pill.
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon, type IconName } from '@/components/Icon';
import { AppSwitch, Chip } from '@/components/ui';
import { row } from '@/lib/rtl';
import { colors } from '@/lib/theme';

/** A square tick box (the row around it handles the press). */
export function TickBox({ on, size = 22 }: { on: boolean; size?: number }) {
  return (
    <View
      style={[
        styles.tick,
        { width: size, height: size, borderRadius: Math.round(size * 0.3) },
        on && { backgroundColor: colors.accent, borderColor: colors.accent },
      ]}>
      {on ? <Icon name="check" size={Math.round(size * 0.68)} color="#FFFFFF" strokeWidth={3} /> : null}
    </View>
  );
}

/** "1  المقررات" with a line about the step under it. */
export function StepTitle({ n, title, text }: { n: number; title: string; text?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <View style={[{ flexDirection: row, alignItems: 'center', gap: 8 }]}>
        <View style={styles.stepNum}>
          <AppText size={12} weight="bold" color="#FFFFFF" align="center">
            {n}
          </AppText>
        </View>
        <AppText size={16} weight="bold" accessibilityRole="header" style={{ flex: 1 }}>
          {title}
        </AppText>
      </View>
      {text ? (
        <AppText size={12.5} color={colors.muted}>
          {text}
        </AppText>
      ) : null}
    </View>
  );
}

/** A labelled setting: its name over its control. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <AppText size={13} weight="semibold">
        {label}
      </AppText>
      {children}
    </View>
  );
}

/** One value out of a few, as chips that wrap. */
export function ChoiceChips<T>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={{ flexDirection: row, flexWrap: 'wrap', gap: 6 }}>
      {options.map((o) => (
        <Chip key={String(o.value)} label={o.label} selected={o.value === value} onPress={() => onChange(o.value)} />
      ))}
    </View>
  );
}

/** A setting with a switch; the whole row toggles it. */
export function SwitchRow({
  icon,
  title,
  subtitle,
  value,
  onChange,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      style={({ pressed }) => [styles.switchRow, { flexDirection: row }, pressed && { opacity: 0.7 }]}>
      <View style={styles.rowIcon}>
        <Icon name={icon} size={17} color={colors.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText size={14} weight="semibold">
          {title}
        </AppText>
        {subtitle ? (
          <AppText size={12} color={colors.muted}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <AppSwitch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.accent, false: '#CBD5E1' }}
        thumbColor="#FFFFFF"
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    </Pressable>
  );
}

/** A row that opens something (a sheet). */
export function NavRow({ icon, title, subtitle, onPress }: { icon: IconName; title: string; subtitle?: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      style={({ pressed }) => [styles.switchRow, { flexDirection: row }, pressed && { opacity: 0.7 }]}>
      <View style={styles.rowIcon}>
        <Icon name={icon} size={17} color={colors.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText size={14} weight="semibold">
          {title}
        </AppText>
        {subtitle ? (
          <AppText size={12} color={colors.muted}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <Icon name="forward" size={16} color={colors.faint} />
    </Pressable>
  );
}

/** A small pill that is on or off, e.g. "ضروري". */
export function TogglePill({
  icon,
  label,
  on,
  onPress,
  a11y,
}: {
  icon: IconName;
  label: string;
  on: boolean;
  onPress: () => void;
  a11y?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={a11y ?? label}
      hitSlop={4}
      style={({ pressed }) => [
        styles.pill,
        { flexDirection: row },
        on && { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
        pressed && { opacity: 0.7 },
      ]}>
      <Icon name={icon} size={13} color={on ? colors.accentDark : colors.muted} strokeWidth={2.2} />
      <AppText size={12} weight="semibold" color={on ? colors.accentDark : colors.muted}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tick: {
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.accentTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
});
