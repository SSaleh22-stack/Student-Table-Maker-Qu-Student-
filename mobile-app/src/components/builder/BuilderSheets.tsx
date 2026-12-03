/**
 * The timetable builder's sheets: lock sections of a course, add a busy time, and mark
 * instructors to prefer or avoid.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { ChoiceChips, Field, TickBox } from '@/components/builder/parts';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { Button, Chip, Tag } from '@/components/ui';
import type { BusyTime } from '@/lib/builder/build';
import { isLecture } from '@/lib/builder/linked';
import { activityLabel, dayName, formatSchedule, fromMinutes, WEEK_DAYS, type CourseGroup } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { padStart, row } from '@/lib/rtl';
import { formatTime } from '@/lib/tasks';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';

/** Pick sections of one course that every suggested timetable must use. */
export function LockSheet({
  group,
  locked,
  onToggle,
  onClose,
}: {
  /** The course whose sections are shown; null keeps the sheet closed */
  group: CourseGroup | null;
  locked: Set<string>;
  onToggle: (section: Course) => void;
  onClose: () => void;
}) {
  return (
    <PickerSheet
      visible={!!group}
      title={group ? tr(`قفل شعبة في ${group.code}`, `Lock a section of ${group.code}`) : ''}
      onClose={onClose}
      closeLabel={tr('إغلاق', 'Close')}>
      {group ? (
        <View style={{ gap: 4, paddingBottom: 8 }}>
          <AppText size={12.5} color={colors.muted} style={{ marginBottom: 6 }}>
            {tr(
              'الشعبة المقفلة تكون في كل جدول مقترح. الشعب العملية والتدريب تتبع الشعبة النظرية المكتوبة فوقها.',
              'A locked section is in every suggested timetable. Labs and tutorials go with the lecture listed above them.',
            )}
          </AppText>
          {group.sections.map((s) => {
            const on = locked.has(s.id);
            const activity = activityLabel(s);
            return (
              <Pressable
                key={s.id}
                onPress={() => onToggle(s)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${tr('الشعبة', 'Section')} ${s.section}${activity ? ` ${activity}` : ''}، ${formatSchedule(s)}`}
                style={({ pressed }) => [
                  styles.lockRow,
                  { flexDirection: row },
                  !isLecture(s) && padStart(30),
                  pressed && { opacity: 0.7 },
                ]}>
                <TickBox on={on} size={20} />
                <View style={{ flex: 1 }}>
                  <AppText size={13.5} weight="semibold">
                    {tr('الشعبة', 'Section')} {s.section}
                    {activity ? ` (${activity})` : ''}
                  </AppText>
                  <AppText size={11.5} color={colors.muted}>
                    {formatSchedule(s)}
                    {s.instructor ? ` · ${s.instructor}` : ''}
                  </AppText>
                </View>
                {s.status === 'closed' ? <Tag label={tr('مغلقة', 'Closed')} tone="danger" /> : null}
              </Pressable>
            );
          })}
          <Button label={tr('تم', 'Done')} onPress={onClose} style={{ marginTop: 10 }} />
        </View>
      ) : null}
    </PickerSheet>
  );
}

const FROM_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const TO_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];

/** "7:00 ص" and "7:00 م": the list runs from morning to night, so each hour says which. */
const hourLabel = (h: number) => formatTime(fromMinutes(h * 60));

/** A day and a time range the student can't attend (a job, a family commitment). */
export function BusySheet({ visible, onAdd, onClose }: { visible: boolean; onAdd: (b: BusyTime) => void; onClose: () => void }) {
  const [day, setDay] = useState<string>('Sun');
  const [from, setFrom] = useState(13);
  const [to, setTo] = useState(16);
  return (
    <PickerSheet visible={visible} title={tr('وقت لا يناسبك', 'A time that doesn’t work')} onClose={onClose}>
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <Field label={tr('اليوم', 'Day')}>
          <ChoiceChips options={WEEK_DAYS.map((d) => ({ value: d as string, label: dayName(d) }))} value={day} onChange={setDay} />
        </Field>
        <Field label={tr('من', 'From')}>
          <ChoiceChips
            options={FROM_HOURS.map((h) => ({ value: h, label: hourLabel(h) }))}
            value={from}
            onChange={(h) => {
              setFrom(h);
              if (to <= h) setTo(h + 1);
            }}
          />
        </Field>
        <Field label={tr('إلى', 'To')}>
          <ChoiceChips
            options={TO_HOURS.filter((h) => h > from).map((h) => ({ value: h, label: hourLabel(h) }))}
            value={to}
            onChange={setTo}
          />
        </Field>
        <Button
          label={tr('إضافة', 'Add')}
          icon="plus"
          onPress={() => {
            onAdd({ day, start: from * 60, end: to * 60 });
            onClose();
          }}
        />
      </View>
    </PickerSheet>
  );
}

type Feeling = 'liked' | 'avoided' | 'none';

/** The instructors of the picked courses, each to prefer, avoid or leave as it is. */
export function InstructorsSheet({
  visible,
  sections,
  liked,
  avoided,
  onChange,
  onClose,
}: {
  visible: boolean;
  /** Sections of the picked courses */
  sections: Course[];
  liked: string[];
  avoided: string[];
  onChange: (liked: string[], avoided: string[]) => void;
  onClose: () => void;
}) {
  // Each instructor once, with the courses they teach.
  const people = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const s of sections) {
      const name = s.instructor?.trim().replace(/\s+/g, ' ');
      if (!name) continue;
      const codes = map.get(name) ?? new Set<string>();
      codes.add(s.code);
      map.set(name, codes);
    }
    return [...map].map(([name, codes]) => ({ name, codes: [...codes] }));
  }, [sections]);

  const feeling = (name: string): Feeling => (liked.includes(name) ? 'liked' : avoided.includes(name) ? 'avoided' : 'none');
  const set = (name: string, f: Feeling) => {
    const l = liked.filter((n) => n !== name);
    const a = avoided.filter((n) => n !== name);
    if (f === 'liked') l.push(name);
    if (f === 'avoided') a.push(name);
    onChange(l, a);
  };

  return (
    <PickerSheet
      visible={visible}
      title={tr('المدرّسون', 'Instructors')}
      onClose={onClose}
      closeLabel={tr('إغلاق', 'Close')}>
      <View style={{ gap: 2, paddingBottom: 8 }}>
        <AppText size={12.5} color={colors.muted} style={{ marginBottom: 6 }}>
          {tr(
            'الجداول التي فيها مدرّس تفضّله تأتي أولاً، والتي فيها مدرّس تتجنّبه تأتي أخيراً.',
            'Timetables with an instructor you prefer come first; those with one you avoid come last.',
          )}
        </AppText>
        {people.length === 0 ? (
          <AppText size={13} color={colors.muted} align="center" style={{ padding: 16 }}>
            {tr('لا توجد أسماء مدرّسين في المقررات المختارة.', 'The picked courses have no instructor names.')}
          </AppText>
        ) : (
          people.map((p, i) => {
            const f = feeling(p.name);
            return (
              <View key={p.name} style={[styles.personRow, i > 0 && styles.divider]}>
                <View style={{ flex: 1 }}>
                  <AppText size={13.5} weight="semibold">
                    {p.name}
                  </AppText>
                  <AppText size={11.5} color={colors.muted}>
                    {p.codes.join(tr('، ', ', '))}
                  </AppText>
                </View>
                <View style={{ flexDirection: row, gap: 6, flexWrap: 'wrap' }}>
                  <Chip label={tr('أفضّله', 'Prefer')} selected={f === 'liked'} onPress={() => set(p.name, f === 'liked' ? 'none' : 'liked')} />
                  <Chip label={tr('أتجنّبه', 'Avoid')} selected={f === 'avoided'} onPress={() => set(p.name, f === 'avoided' ? 'none' : 'avoided')} />
                </View>
              </View>
            );
          })
        )}
        <Button label={tr('تم', 'Done')} onPress={onClose} style={{ marginTop: 10 }} />
      </View>
    </PickerSheet>
  );
}

const styles = StyleSheet.create({
  lockRow: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  personRow: { gap: 6, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
});
