/**
 * The timetable builder's sheets: lock sections of a course, add a busy time, and choose
 * instructors for certain courses.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { ChoiceChips, Field, TickBox } from '@/components/builder/parts';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { Button, Chip, Tag } from '@/components/ui';
import { instructorsOf, type BusyTime, type InstructorChoice, type InstructorPick } from '@/lib/builder/build';
import { isLecture } from '@/lib/builder/linked';
import { activityLabel, dayName, formatSchedule, fromMinutes, WEEK_DAYS, type CourseGroup } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { padStart, row } from '@/lib/rtl';
import { formatTime } from '@/lib/tasks';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { displayCode } from '@/lib/courseCode';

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
      title={group ? tr(`قفل شعبة في ${displayCode(group.code)}`, `Lock a section of ${displayCode(group.code)}`) : ''}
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

const PICK_LABELS: { pick: InstructorPick; label: () => string }[] = [
  { pick: 'only', label: () => tr('فقط', 'Only') },
  { pick: 'prefer', label: () => tr('أفضّله', 'Prefer') },
  { pick: 'avoid', label: () => tr('أتجنّبه', 'Avoid') },
];

/** "الشعبة 1" or "الشعب 1، 51 (عملي)": the sections an instructor teaches in one course. */
const sectionsLine = (sections: Course[]) => {
  const list = sections
    .map((s) => {
      const activity = activityLabel(s);
      return activity && !isLecture(s) ? `${s.section} (${activity})` : s.section;
    })
    .join(tr('، ', ', '));
  return sections.length === 1 ? `${tr('الشعبة', 'Section')} ${list}` : `${tr('الشعب', 'Sections')} ${list}`;
};

/**
 * Instructors for certain courses: the student picks a course first, then marks any of its
 * instructors "only", "prefer" or "avoid". A choice belongs to that course only.
 */
export function InstructorsSheet({
  visible,
  groups,
  choices,
  onChange,
  onClose,
}: {
  visible: boolean;
  /** The picked courses */
  groups: CourseGroup[];
  choices: InstructorChoice[];
  onChange: (choices: InstructorChoice[]) => void;
  onClose: () => void;
}) {
  // With one course there is nothing to choose between: it is open from the start.
  const [code, setCode] = useState<string | null>(null);
  const group = groups.find((g) => g.code === code) ?? (groups.length === 1 ? groups[0] : null);
  const people = useMemo(() => (group ? instructorsOf(group.sections) : []), [group]);

  const pickOf = (name: string) => choices.find((c) => c.code === group?.code && c.name === name)?.pick ?? null;
  const set = (name: string, pick: InstructorPick | null) => {
    if (!group) return;
    const rest = choices.filter((c) => !(c.code === group.code && c.name === name));
    onChange(pick ? [...rest, { code: group.code, name, pick }] : rest);
  };
  const countFor = (c: string) => choices.filter((x) => x.code === c).length;

  return (
    <PickerSheet
      visible={visible}
      title={tr('المدرّسون', 'Instructors')}
      onClose={onClose}
      closeLabel={tr('إغلاق', 'Close')}>
      <View style={{ gap: 2, paddingBottom: 8 }}>
        <AppText size={12.5} color={colors.muted} style={{ marginBottom: 6 }}>
          {tr(
            'اختر مقرراً ثم حدّد مدرّسيه. «فقط»: لا نستخدم لهذا المقرر إلا شعب هذا المدرّس. «أفضّله»: جداوله أولاً. «أتجنّبه»: جداوله أخيراً.',
            'Pick a course, then mark its instructors. Only: we use just this instructor’s sections for the course. Prefer: their timetables come first. Avoid: theirs come last.',
          )}
        </AppText>
        {groups.length === 0 ? (
          <AppText size={13} color={colors.muted} align="center" style={{ padding: 16 }}>
            {tr('اختر مقرراتك أولاً.', 'Pick your courses first.')}
          </AppText>
        ) : (
          <View style={{ flexDirection: row, gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            {groups.map((g) => {
              const n = countFor(g.code);
              return (
                <Chip
                  key={g.code}
                  label={n ? `${displayCode(g.code)} · ${n}` : displayCode(g.code)}
                  selected={g.code === group?.code}
                  onPress={() => setCode(g.code)}
                />
              );
            })}
          </View>
        )}
        {groups.length > 0 && !group ? (
          <AppText size={13} color={colors.muted} align="center" style={{ padding: 16 }}>
            {tr('اختر مقرراً لترى مدرّسيه.', 'Pick a course to see its instructors.')}
          </AppText>
        ) : null}
        {group ? (
          <>
            <AppText size={13} weight="bold" numberOfLines={1} style={{ marginTop: 4 }}>
              {displayCode(group.code)} · {group.name}
            </AppText>
            {people.length === 0 ? (
              <AppText size={13} color={colors.muted} align="center" style={{ padding: 16 }}>
                {tr('لا توجد أسماء مدرّسين لهذا المقرر.', 'This course has no instructor names.')}
              </AppText>
            ) : (
              people.map((p, i) => {
                const current = pickOf(p.name);
                return (
                  <View key={p.name} style={[styles.personRow, i > 0 && styles.divider]}>
                    <View style={{ flex: 1 }}>
                      <AppText size={13.5} weight="semibold">
                        {p.name}
                      </AppText>
                      <AppText size={11.5} color={colors.muted}>
                        {sectionsLine(p.sections)}
                      </AppText>
                    </View>
                    <View style={{ flexDirection: row, gap: 6, flexWrap: 'wrap' }}>
                      {PICK_LABELS.map(({ pick, label }) => (
                        <Chip
                          key={pick}
                          label={label()}
                          selected={current === pick}
                          onPress={() => set(p.name, current === pick ? null : pick)}
                        />
                      ))}
                    </View>
                  </View>
                );
              })
            )}
          </>
        ) : null}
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
