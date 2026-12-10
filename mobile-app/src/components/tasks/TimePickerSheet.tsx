/**
 * Time wheel in a bottom sheet: hour, minute and AM/PM columns that snap to the middle row,
 * plus quick choices. Minutes go in steps of 5, but a task's existing odd minute (say 11:59)
 * is kept in the list so opening and closing the picker never changes it.
 */
import { useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';

import { AppText } from '@/components/AppText';
import { Button, Chip } from '@/components/ui';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { tr } from '@/lib/i18n';
import { leftToRightRow, row } from '@/lib/rtl';
import { dateKey, formatTime, todayKey } from '@/lib/tasks';
import { colors } from '@/lib/theme';

const ITEM = 44;
/** Rows visible in a wheel; the middle one is the picked value. */
const VISIBLE = 5;
const PAD = ITEM * ((VISIBLE - 1) / 2);

const nowMs = () => Date.now();
const pad2 = (n: number) => String(n).padStart(2, '0');
const toHHmm = (h24: number, m: number) => `${pad2(h24)}:${pad2(m)}`;

/** A time as the three wheels show it. */
export interface TimeParts {
  hour: number; // 1–12
  minute: number;
  pm: boolean;
}

type Parts = TimeParts;

export const fromHHmm = (hhmm: string): Parts => {
  const [h, m] = hhmm.split(':').map(Number);
  return { hour: h % 12 === 0 ? 12 : h % 12, minute: m || 0, pm: h >= 12 };
};

const toH24 = (p: Parts) => (p.hour % 12) + (p.pm ? 12 : 0);

/** The wheels' time back as 'HH:mm' (24h). */
export const partsToHHmm = (p: Parts) => toHHmm(toH24(p), p.minute);

/** Minutes in steps of 5, plus `own` when it is off that grid, so an existing 11:59 stays as it is. */
export const wheelMinutes = (own: number): number[] => {
  const list = Array.from({ length: 12 }, (_, i) => i * 5);
  if (!list.includes(own)) list.push(own);
  return list.sort((a, b) => a - b);
};

/**
 * The next whole hour, a sensible first guess for a new task. After 23:00 that is midnight, which
 * belongs to tomorrow: the date comes with it, or the task would be due (and late) at 00:00 today.
 */
const nextHour = (): { time: string; date?: string } => {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const key = dateKey(d);
  return { time: toHHmm(d.getHours(), 0), date: key === todayKey() ? undefined : key };
};

export function TimePickerSheet({
  visible,
  value,
  onClose,
  onDone,
}: {
  visible: boolean;
  /** Current time 'HH:mm' (24h), if any. */
  value?: string;
  onClose: () => void;
  /** `date` is set only when the time rolls over to tomorrow ("in an hour", or the first guess after 23:00). */
  onDone: (time: string, date?: string) => void;
}) {
  return (
    <PickerSheet visible={visible} title={tr('وقت المهمة', 'Task time')} onClose={onClose}>
      <TimeBody
        value={value}
        onDone={(time, date) => {
          onDone(time, date);
          onClose();
        }}
      />
    </PickerSheet>
  );
}

function TimeBody({ value, onDone }: { value?: string; onDone: (time: string, date?: string) => void }) {
  const [guess] = useState(nextHour);
  const [parts, setParts] = useState<Parts>(() => fromHHmm(value ?? guess.time));
  // Set by "in an hour" (or the first guess) so the date follows past midnight; any wheel change drops it.
  const [quickDate, setQuickDate] = useState<string | undefined>(value ? undefined : guess.date);

  // Steps of 5, plus the minute the task already had.
  const [minutes] = useState(() => wheelMinutes(fromHHmm(value ?? guess.time).minute));

  const set = (patch: Partial<Parts>) => {
    setQuickDate(undefined);
    setParts((p) => ({ ...p, ...patch }));
  };

  const quick = (h24: number, m: number, date?: string) => {
    // Quick picks land on the 5-minute grid, so the minute is always in the list.
    setParts({ hour: h24 % 12 === 0 ? 12 : h24 % 12, minute: m, pm: h24 >= 12 });
    setQuickDate(date);
  };

  const inAnHour = () => {
    const d = new Date(Date.now() + 60 * 60 * 1000);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    quick(d.getHours(), d.getMinutes(), dateKey(d));
  };

  const current = partsToHHmm(parts);

  return (
    <View style={{ gap: 14 }}>
      <TimeWheels parts={parts} minutes={minutes} onChange={set} />

      <View style={{ gap: 8 }}>
        <AppText size={13} weight="semibold" color={colors.muted}>
          {tr('اختيارات سريعة', 'Quick picks')}
        </AppText>
        <View style={[styles.chips, { flexDirection: row }]}>
          <Chip label={formatTime('08:00')} selected={current === '08:00' && !quickDate} onPress={() => quick(8, 0)} />
          <Chip label={formatTime('12:00')} selected={current === '12:00' && !quickDate} onPress={() => quick(12, 0)} />
          <Chip label={formatTime('20:00')} selected={current === '20:00' && !quickDate} onPress={() => quick(20, 0)} />
          <Chip label={tr('بعد ساعة', 'In an hour')} selected={!!quickDate} onPress={inAnHour} />
        </View>
      </View>

      <Button label={tr('تم', 'Done')} onPress={() => onDone(current, quickDate)} />
    </View>
  );
}

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);

/**
 * The hour, minute and AM/PM wheels on a highlighted middle row. Shared with the custom reminder
 * sheet; `minutes` is the list from wheelMinutes, and each change reports only the part that moved.
 */
export function TimeWheels({
  parts,
  minutes,
  onChange,
}: {
  parts: TimeParts;
  minutes: number[];
  onChange: (patch: Partial<TimeParts>) => void;
}) {
  const amPm = [tr('ص', 'AM'), tr('م', 'PM')];
  return (
    <View style={styles.wheels}>
      <View style={styles.band} pointerEvents="none" />
      {/* Read like the time it sets ("8:30 م"): hour then minute, left to right in both languages,
          and AM/PM after them in reading order (on the left in Arabic, the right in English). */}
      <View style={[styles.wheelRow, { flexDirection: row }]}>
        <View style={[styles.clock, { flexDirection: leftToRightRow() }]}>
          <Wheel
            items={HOURS.map(String)}
            index={HOURS.indexOf(parts.hour)}
            onChange={(i) => onChange({ hour: HOURS[i] })}
            label={tr('الساعة', 'Hour')}
          />
          <AppText size={22} weight="semibold" style={styles.colon}>
            :
          </AppText>
          <Wheel
            items={minutes.map(pad2)}
            index={Math.max(0, minutes.indexOf(parts.minute))}
            onChange={(i) => onChange({ minute: minutes[i] })}
            label={tr('الدقيقة', 'Minute')}
          />
        </View>
        <Wheel
          items={amPm}
          index={parts.pm ? 1 : 0}
          onChange={(i) => onChange({ pm: i === 1 })}
          label={tr('صباحاً أو مساءً', 'AM or PM')}
        />
      </View>
    </View>
  );
}

/**
 * One snapping column. The value changes when a row is tapped, or when a drag or fling comes to
 * rest (the row in the middle band is taken then). It scrolls itself when the value changes from
 * outside (a quick pick).
 *
 * It used to take the middle row from every scroll event once the wheel had been dragged. On the
 * iPad the wheel's own animated scroll to a tapped row then counted as the student's choice partway
 * (taps moved two rows: 1 → 3, so 2 could not be tapped), and the bold value could end up a row
 * off the band (the band showed 1:50 while 2:45 was saved). Only a resting wheel picks now, and a
 * wheel that comes to rest between rows is lined up again.
 */
function Wheel({
  items,
  index,
  onChange,
  label,
}: {
  items: string[];
  index: number;
  onChange: (index: number) => void;
  label: string;
}) {
  const ref = useRef<ScrollViewInstance>(null);
  // The row it opens on (kept: see contentOffset below).
  const [startIndex] = useState(index);
  // The row this wheel last showed, so its own scrolling doesn't trigger a scroll back.
  const shown = useRef(index);
  // Row being scrolled to by code; resting on the way there is not the student's choice. It expires
  // on its own in case no event comes (the wheel was already there).
  const target = useRef<{ i: number; until: number } | null>(null);
  // While the sheet opens the ScrollView can report a position at the very top (before it lands on
  // its starting row), which used to pick the first item: 1 instead of 8. Until the student has
  // dragged it, only taps and quick picks change a wheel. The web has no drag event for a mouse
  // wheel, so it relies on `target` alone.
  const dragged = useRef(Platform.OS === 'web');
  // The last offset seen, and a timer that treats a lift without a fling as the wheel resting.
  const lastY = useRef(index * ITEM);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSettle = () => {
    if (settle.current) clearTimeout(settle.current);
    settle.current = null;
  };
  const clamp = (i: number) => Math.min(items.length - 1, Math.max(0, i));

  const aim = (i: number) => {
    target.current = { i, until: nowMs() + 700 };
    ref.current?.scrollTo({ y: i * ITEM, animated: true });
  };

  useEffect(() => {
    if (index !== shown.current) {
      shown.current = index;
      aim(index);
    }
  }, [index]);

  useEffect(() => clearSettle, []);

  /** The wheel stopped at offset y: take the middle row, and line it up if it rests between rows. */
  const rest = (y: number) => {
    clearSettle();
    const i = clamp(Math.round(y / ITEM));
    const t = target.current;
    if (t && nowMs() < t.until) {
      // Our own scroll: done once it is there; anything earlier is a step on the way.
      if (Math.abs(y - t.i * ITEM) < 1) target.current = null;
      return;
    }
    target.current = null;
    if (!dragged.current) return;
    if (Math.abs(y - i * ITEM) > 1) aim(i);
    if (i !== shown.current) {
      shown.current = i;
      onChange(i);
    }
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    lastY.current = e.nativeEvent.contentOffset.y;
    // The web has no momentum events: rest once the scroll events stop.
    if (Platform.OS === 'web') {
      clearSettle();
      const y = lastY.current;
      settle.current = setTimeout(() => rest(y), 120);
    }
  };

  const pick = (i: number) => {
    clearSettle();
    shown.current = i;
    onChange(i);
    aim(i);
  };

  return (
    <View style={styles.wheel} accessibilityLabel={label}>
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM}
        decelerationRate="fast"
        scrollEventThrottle={16}
        onScroll={onScroll}
        onScrollBeginDrag={() => {
          dragged.current = true;
          target.current = null;
          clearSettle();
        }}
        onScrollEndDrag={(e) => {
          const y = e.nativeEvent.contentOffset.y;
          lastY.current = y;
          // A fling sends onMomentumScrollBegin within a moment and rests later; a plain lift rests now.
          clearSettle();
          settle.current = setTimeout(() => rest(y), 90);
        }}
        onMomentumScrollBegin={clearSettle}
        onMomentumScrollEnd={(e) => rest(e.nativeEvent.contentOffset.y)}
        // Only the starting row: on iOS a contentOffset that changes with every pick moved the wheel
        // again on top of its own animated scroll, so a tap went two rows (1 → 3) and the value sat
        // a row off the band. After the first layout the wheel scrolls itself (aim).
        contentOffset={{ x: 0, y: startIndex * ITEM }}
        onLayout={() => {
          target.current = { i: shown.current, until: nowMs() + 700 };
          ref.current?.scrollTo({ y: shown.current * ITEM, animated: false });
        }}
        contentContainerStyle={{ paddingVertical: PAD }}
        nestedScrollEnabled>
        {items.map((item, i) => {
          const dist = Math.abs(i - index);
          return (
            <Pressable
              key={`${i}-${item}`}
              onPress={() => pick(i)}
              accessibilityRole="button"
              accessibilityState={{ selected: dist === 0 }}
              accessibilityLabel={`${label} ${item}`}
              style={styles.item}>
              <AppText
                size={dist === 0 ? 22 : dist === 1 ? 18 : 15}
                weight={dist === 0 ? 'semibold' : 'regular'}
                color={dist === 0 ? colors.text : dist === 1 ? '#8A94A3' : '#B4BCC7'}
                align="center">
                {item}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wheels: { height: ITEM * VISIBLE, justifyContent: 'center' },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: PAD,
    height: ITEM,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
  },
  wheelRow: { height: ITEM * VISIBLE, alignItems: 'center', justifyContent: 'center', gap: 4 },
  clock: { alignItems: 'center', gap: 4 },
  wheel: { width: 76, height: ITEM * VISIBLE },
  colon: { width: 16, textAlign: 'center' },
  item: { height: ITEM, alignItems: 'center', justifyContent: 'center' },
  chips: { flexWrap: 'wrap', gap: 8 },
});
