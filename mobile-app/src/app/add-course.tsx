/**
 * Add courses by hand, without importing from the portal. The form stays open for the next
 * course, and the same screen lists every course added this way, each with Edit and Delete.
 * Only the code and the name are required; a course with no time shows in the summary only.
 * Opened with `{ id }` (Edit on a section's details card) to edit that course straight away.
 */
import { useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance, type StyleProp, type TextInputInstance, type ViewStyle } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { ClassTimeSheet } from '@/components/ClassTimeSheet';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, Card, Chip, CodeBadge, IconButton, ScreenHeader, Tag } from '@/components/ui';
import {
  activityName,
  dayName,
  formatDays,
  formatDaysCompact,
  formatTimeRange,
  fromMinutes,
  getCourseTheme,
  slotsOf,
  toMinutes,
} from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { useIsTablet, KEYBOARD_BEHAVIOR } from '@/lib/layout';
import {
  courseFromDraft,
  draftFromCourse,
  emptyDraft,
  emptySlot,
  FORM_ACTIVITIES,
  FORM_DAYS,
  hasErrors,
  isManualCourse,
  newManualId,
  validateDraft,
  type ManualDraft,
  type SlotDraft,
  type SlotError,
} from '@/lib/manualCourses';
import { goBack } from '@/lib/nav';
import { alignStart, inputDir, numberInputDir, pushToEnd, row } from '@/lib/rtl';
import { findClash, findExamClash } from '@/lib/schedule';
import { formatTime } from '@/lib/tasks';
import { colors, fonts } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';
import { codeAndSection, displayCode } from '@/lib/courseCode';

/** At most this many weekly times per course (the portal never shows more than a few). */
const MAX_SLOTS = 6;

const SLOT_ERROR: Record<SlotError, () => string> = {
  noDays: () => tr('اختر يوماً واحداً على الأقل', 'Choose at least one day'),
  noStart: () => tr('اختر وقت البداية', 'Choose the start time'),
  noEnd: () => tr('اختر وقت النهاية', 'Choose the end time'),
  endBeforeStart: () => tr('وقت النهاية يجب أن يكون بعد وقت البداية', 'The end time must be after the start time'),
};

function confirmDelete(c: Course, run: () => void) {
  const title = tr(`حذف ${displayCode(c.code)}؟`, `Delete ${displayCode(c.code)}?`);
  const message = tr('سيُحذف المقرر من جدولك ومن قائمة المقررات.', 'The course will be removed from your timetable and your course list.');
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n${message}`)) run();
    return;
  }
  appAlert(title, message, [
    { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
    { text: tr('حذف', 'Delete'), style: 'destructive', onPress: run },
  ]);
}

export default function AddCourseScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { ready } = useAppData();
  // Wait for the saved courses, so a course opened for editing fills the form.
  if (!ready) return <View style={styles.screen} />;
  return <ManualCourses key={id ?? 'new'} openId={id} />;
}

interface Notice {
  text: string;
  undo?: () => void;
}

function ManualCourses({ openId }: { openId?: string }) {
  // On an iPad the form uses the whole width, with a little more room at the sides.
  const tablet = useIsTablet();
  const { courses, chosen, chosenIds, addManualCourse, updateManualCourse, removeManualCourse } = useAppData();
  const manual = courses.filter(isManualCourse);
  const opened = openId ? manual.find((c) => c.id === openId) : undefined;

  const [editingId, setEditingId] = useState<string | null>(opened?.id ?? null);
  const [draft, setDraft] = useState<ManualDraft>(() => (opened ? draftFromCourse(opened) : emptyDraft()));
  // Errors show once the student tries to save, then update as they type.
  const [tried, setTried] = useState(false);
  const detailsRef = useTourTarget(TOUR_TARGETS.addDetails);
  const timesRef = useTourTarget(TOUR_TARGETS.addTimes);
  const saveRef = useTourTarget(TOUR_TARGETS.addSave);
  const [notice, setNotice] = useState<Notice | null>(null);
  // The slot and end whose time is being picked; kept while the sheet fades out, so its title stays.
  const [picker, setPicker] = useState<{ slot: number; which: 'start' | 'end' }>({ slot: 0, which: 'start' });
  const [pickerOpen, setPickerOpen] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const codeInput = useRef<TextInputInstance>(null);
  const nameInput = useRef<TextInputInstance>(null);

  const editing = editingId ? manual.find((c) => c.id === editingId) : undefined;
  const errors = validateDraft(draft);
  const shown = tried ? errors : { slots: draft.slots.map(() => null) };

  // What the timetable would say about this course once saved (it is saved anyway).
  const candidate = courseFromDraft(draft, editingId ?? 'draft');
  const others = chosen.filter((c) => c.id !== editingId);
  const clash = findClash(candidate, others);
  const examClash = findExamClash(candidate, others);

  const set = (patch: Partial<ManualDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setSlot = (i: number, patch: Partial<SlotDraft>) =>
    setDraft((d) => ({ ...d, slots: d.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  const toTop = () => scroll.current?.scrollTo({ y: 0, animated: true });

  const reset = () => {
    setEditingId(null);
    setDraft(emptyDraft());
    setTried(false);
  };

  const save = () => {
    if (hasErrors(errors)) {
      setTried(true);
      if (errors.code || errors.name) toTop();
      return;
    }
    if (editing) {
      const course = courseFromDraft(draft, editing.id);
      updateManualCourse(course);
      // Came from the course's details card: back to the timetable.
      if (editing.id === openId) {
        goBack();
        return;
      }
      setNotice({ text: tr(`حُفظت التعديلات على ${displayCode(course.code)}`, `Saved the changes to ${displayCode(course.code)}`) });
    } else {
      const course = courseFromDraft(draft, newManualId());
      addManualCourse(course);
      setNotice({
        text: tr(`أُضيف ${displayCode(course.code)} إلى جدولك. أدخل المقرر التالي أو ارجع للجدول.`, `Added ${displayCode(course.code)} to your timetable. Enter the next course, or go back to the timetable.`),
        undo: () => {
          removeManualCourse(course.id);
          setNotice(null);
        },
      });
    }
    reset();
    toTop();
    // Ready for the next course.
    if (!editing) codeInput.current?.focus();
  };

  const cancelEdit = () => {
    if (openId && editing?.id === openId) {
      goBack();
      return;
    }
    reset();
    setNotice(null);
  };

  const startEdit = (c: Course) => {
    setEditingId(c.id);
    setDraft(draftFromCourse(c));
    setTried(false);
    setNotice(null);
    toTop();
  };

  const remove = (c: Course) =>
    confirmDelete(c, () => {
      if (c.id === editingId) reset();
      removeManualCourse(c.id);
      setNotice({ text: tr(`حُذف ${displayCode(c.code)}`, `Deleted ${displayCode(c.code)}`) });
    });

  const slot = draft.slots[picker.slot] as SlotDraft | undefined;
  const pickerStart = slot?.startTime;
  // The end wheel starts an hour after the start time.
  const endGuess = pickerStart ? fromMinutes(Math.min(23 * 60 + 55, toMinutes(pickerStart) + 60)) : '09:00';

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={KEYBOARD_BEHAVIOR}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={[styles.content, tablet && styles.contentTablet]}
          keyboardShouldPersistTaps="handled">
          <ScreenHeader
            title={editing ? tr('تعديل مقرر', 'Edit course') : tr('إضافة مقرر يدوياً', 'Add a course by hand')}
            subtitle={
              editing
                ? `${displayCode(editing.code)} · ${editing.name}`
                : tr('بدون استيراد من البوابة. الرمز والاسم فقط مطلوبان.', 'No portal import needed. Only the code and name are required.')
            }
            leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={goBack} />}
          />

          {notice ? (
            <View style={[styles.notice, { flexDirection: row }]} accessibilityLiveRegion="polite">
              <Icon name="check" size={16} color={colors.success} strokeWidth={2.6} />
              <AppText size={13} weight="medium" color={colors.success} style={{ flex: 1 }}>
                {notice.text}
              </AppText>
              {notice.undo ? (
                <Pressable onPress={notice.undo} accessibilityRole="button" hitSlop={8}>
                  <AppText size={13} weight="bold" color={colors.accentDark}>
                    {tr('تراجع', 'Undo')}
                  </AppText>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => setNotice(null)}
                accessibilityRole="button"
                accessibilityLabel={tr('إخفاء', 'Dismiss')}
                hitSlop={8}>
                <Icon name="x" size={14} color={colors.muted} />
              </Pressable>
            </View>
          ) : null}

          <Card ref={detailsRef} style={styles.card}>
            <SectionTitle text={tr('بيانات المقرر', 'Course details')} />
            <Field label={tr('رمز المقرر', 'Course code')} required error={shown.code ? tr('اكتب رمز المقرر', 'Enter the course code') : undefined}>
              <TextInput
                ref={codeInput}
                value={draft.code}
                onChangeText={(code) => set({ code })}
                placeholder={tr('مثال: CS101', 'e.g. CS101')}
                placeholderTextColor={colors.placeholder}
                style={[styles.input, shown.code && styles.inputError, inputDir()]}
                accessibilityLabel={tr('رمز المقرر', 'Course code')}
                autoCapitalize="characters"
                autoCorrect={false}
                autoFocus={!editing}
                maxLength={20}
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => nameInput.current?.focus()}
              />
            </Field>
            <Field label={tr('اسم المقرر', 'Course name')} required error={shown.name ? tr('اكتب اسم المقرر', 'Enter the course name') : undefined}>
              <TextInput
                ref={nameInput}
                value={draft.name}
                onChangeText={(name) => set({ name })}
                placeholder={tr('مثال: مقدمة في علوم الحاسب', 'e.g. Introduction to Computer Science')}
                placeholderTextColor={colors.placeholder}
                style={[styles.input, shown.name && styles.inputError, inputDir()]}
                accessibilityLabel={tr('اسم المقرر', 'Course name')}
                maxLength={120}
                returnKeyType="done"
              />
            </Field>
            <View style={{ flexDirection: row, gap: 10 }}>
              <Field label={tr('الشعبة', 'Section')} style={{ flex: 1 }}>
                <TextInput
                  value={draft.section}
                  onChangeText={(section) => set({ section })}
                  placeholder={tr('مثال: 01', 'e.g. 01')}
                  placeholderTextColor={colors.placeholder}
                  style={[styles.input, inputDir()]}
                  accessibilityLabel={tr('الشعبة', 'Section')}
                  autoCorrect={false}
                  maxLength={20}
                />
              </Field>
              <Field
                label={tr('الساعات المعتمدة', 'Credit hours')}
                style={{ flex: 1 }}
                error={shown.hours ? tr('رقم من 0 إلى 12', 'A number from 0 to 12') : undefined}>
                <TextInput
                  value={draft.hours}
                  onChangeText={(hours) => set({ hours })}
                  placeholder={tr('مثال: 3', 'e.g. 3')}
                  placeholderTextColor={colors.placeholder}
                  style={[styles.input, shown.hours && styles.inputError, numberInputDir()]}
                  accessibilityLabel={tr('الساعات المعتمدة', 'Credit hours')}
                  keyboardType="number-pad"
                  maxLength={2}
                />
              </Field>
            </View>
            <Field label={tr('النشاط', 'Type')}>
              <View style={[styles.chips, { flexDirection: row }]}>
                {FORM_ACTIVITIES.map((a) => (
                  <Chip
                    key={a}
                    label={activityName(a)}
                    selected={draft.activity === a}
                    onPress={() => set({ activity: draft.activity === a ? '' : a })}
                  />
                ))}
              </View>
            </Field>
          </Card>

          <Card ref={timesRef} style={styles.card}>
            <View style={{ flexDirection: row, alignItems: 'center' }}>
              <SectionTitle text={tr('المواعيد', 'Class times')} />
              <AppText size={12} color={colors.faint} style={pushToEnd}>
                {tr('اختياري', 'Optional')}
              </AppText>
            </View>
            {draft.slots.map((s, i) => (
              <SlotEditor
                key={i}
                index={i}
                slot={s}
                numbered={draft.slots.length > 1}
                error={shown.slots[i] ?? null}
                onChange={(patch) => setSlot(i, patch)}
                onPick={(which) => {
                  setPicker({ slot: i, which });
                  setPickerOpen(true);
                }}
                // The only slot is emptied rather than removed, so a course can go back to having no time.
                onRemove={() =>
                  setDraft((d) => ({
                    ...d,
                    slots: d.slots.length > 1 ? d.slots.filter((_, j) => j !== i) : [emptySlot()],
                  }))
                }
              />
            ))}
            {draft.slots.length < MAX_SLOTS ? (
              <Button
                label={tr('إضافة موعد آخر', 'Add another time')}
                icon="plus"
                variant="soft"
                size="sm"
                onPress={() => set({ slots: [...draft.slots, emptySlot()] })}
                style={{ alignSelf: alignStart }}
              />
            ) : null}
            {/* Always shown (a rule, true either way): hiding it once a day was picked shortened the
                form, and at the bottom of the page everything moved down under the next tap. */}
            <Hint text={tr('بدون موعد يظهر المقرر في الملخص فقط، لا في الجدول الأسبوعي.', 'With no time, the course shows in the summary only, not on the weekly timetable.')} />
          </Card>

          <Card style={styles.card}>
            <View style={{ flexDirection: row, alignItems: 'center' }}>
              <SectionTitle text={tr('معلومات إضافية', 'More details')} />
              <AppText size={12} color={colors.faint} style={pushToEnd}>
                {tr('اختياري', 'Optional')}
              </AppText>
            </View>
            <Field label={tr('المدرّس', 'Instructor')}>
              <TextInput
                value={draft.instructor}
                onChangeText={(instructor) => set({ instructor })}
                placeholder={tr('اسم المدرّس', 'Instructor name')}
                placeholderTextColor={colors.placeholder}
                style={[styles.input, inputDir()]}
                accessibilityLabel={tr('المدرّس', 'Instructor')}
                maxLength={80}
              />
            </Field>
            <Field
              label={tr('فترة الاختبار النهائي', 'Final exam period')}
              error={shown.exam ? tr('رقم الفترة، مثل 2', 'The period number, e.g. 2') : undefined}>
              <TextInput
                value={draft.examPeriod}
                onChangeText={(examPeriod) => set({ examPeriod })}
                placeholder={tr('مثال: 2', 'e.g. 2')}
                placeholderTextColor={colors.placeholder}
                style={[styles.input, shown.exam && styles.inputError, numberInputDir()]}
                accessibilityLabel={tr('فترة الاختبار النهائي', 'Final exam period')}
                keyboardType="number-pad"
                maxLength={2}
              />
            </Field>
          </Card>

          <View style={styles.actions}>
            {/* The buttons end the form, so the keyboard never pushes them up over a field. An error can be
              off screen (say, the course code at the top): say so where the button is. */}
            {tried && hasErrors(errors) ? (
              <View style={[styles.warn, { flexDirection: row }]}>
                <Icon name="alert" size={15} color={colors.danger} />
                <AppText size={12.5} color={colors.danger} style={{ flex: 1 }}>
                  {tr('صحّح الحقول المعلّمة بالأحمر ثم حاول مرة أخرى.', 'Fix the fields marked in red, then try again.')}
                </AppText>
              </View>
            ) : clash || examClash ? (
              <View style={[styles.warn, { flexDirection: row }]}>
                <Icon name="alert" size={15} color={colors.clash} />
                <AppText size={12.5} color={colors.clash} style={{ flex: 1 }}>
                  {clash
                    ? tr(`يتعارض مع ${codeAndSection(clash, 'الشعبة')} في جدولك`, `Clashes with ${codeAndSection(clash, 'section')} in your timetable`)
                    : tr(`فترة الاختبار نفسها مثل ${displayCode(examClash?.code ?? '')}`, `Same exam period as ${displayCode(examClash?.code ?? '')}`)}
                </AppText>
              </View>
            ) : null}
            <View style={{ flexDirection: row, gap: 10 }}>
              {editing ? (
                <Button label={tr('إلغاء', 'Cancel')} variant="outline" onPress={cancelEdit} style={{ flex: 1 }} />
              ) : null}
              <Button
                ref={saveRef}
                label={editing ? tr('حفظ التعديلات', 'Save changes') : tr('إضافة المقرر', 'Add course')}
                icon={editing ? 'check' : 'plus'}
                onPress={save}
                style={{ flex: 2 }}
              />
            </View>
          </View>

          {manual.length > 0 ? (
            <Card style={[styles.card, { gap: 0 }]}>
              <SectionTitle text={tr(`مقررات أضفتها يدوياً (${manual.length})`, `Courses you added by hand (${manual.length})`)} />
              {manual.map((c, i) => (
                <ManualRow
                  key={c.id}
                  course={c}
                  first={i === 0}
                  editing={c.id === editingId}
                  inTimetable={chosenIds.includes(c.id)}
                  onEdit={() => startEdit(c)}
                  onDelete={() => remove(c)}
                />
              ))}
            </Card>
          ) : null}
        </ScrollView>

      </KeyboardAvoidingView>

      <ClassTimeSheet
        visible={pickerOpen && !!slot}
        title={picker.which === 'end' ? tr('وقت النهاية', 'End time') : tr('وقت البداية', 'Start time')}
        value={picker.which === 'end' ? slot?.endTime : slot?.startTime}
        initial={picker.which === 'end' ? endGuess : '08:00'}
        onClose={() => setPickerOpen(false)}
        onDone={(time) => setSlot(picker.slot, picker.which === 'end' ? { endTime: time } : { startTime: time })}
      />
      <FeatureTour name="addCourse" />
    </SafeAreaView>
  );
}

/** One weekly time: its days, start and end, and the room. */
function SlotEditor({
  index,
  slot,
  numbered,
  error,
  onChange,
  onPick,
  onRemove,
}: {
  index: number;
  slot: SlotDraft;
  numbered: boolean;
  error: SlotError | null;
  onChange: (patch: Partial<SlotDraft>) => void;
  onPick: (which: 'start' | 'end') => void;
  onRemove: () => void;
}) {
  const toggle = (day: string) =>
    onChange({ days: slot.days.includes(day) ? slot.days.filter((d) => d !== day) : [...slot.days, day] });
  return (
    <View style={[styles.slot, error && styles.slotError]}>
      {/* Always shown (not only once something is filled in), so picking the first day doesn't push
          the days and times down under the student's finger. */}
      <View style={{ flexDirection: row, alignItems: 'center' }}>
        <AppText size={12.5} weight="semibold" color={colors.muted} style={{ flex: 1 }}>
          {numbered ? tr(`الموعد ${index + 1}`, `Time ${index + 1}`) : tr('الموعد', 'Time')}
        </AppText>
        <Pressable
          onPress={onRemove}
          accessibilityRole="button"
          accessibilityLabel={
            numbered ? tr(`حذف الموعد ${index + 1}`, `Remove time ${index + 1}`) : tr('مسح الموعد', 'Clear this time')
          }
          hitSlop={8}
          style={styles.slotRemove}>
          <Icon name="x" size={13} color={colors.muted} strokeWidth={2.6} />
        </Pressable>
      </View>
      <View style={{ flexDirection: row, gap: 6 }} accessibilityLabel={tr('الأيام', 'Days')}>
        {FORM_DAYS.map((d) => {
          const on = slot.days.includes(d);
          return (
            <Pressable
              key={d}
              onPress={() => toggle(d)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={dayName(d)}
              style={({ pressed }) => [styles.day, on && styles.dayOn, pressed && { opacity: 0.8 }]}>
              <AppText size={12.5} weight={on ? 'bold' : 'medium'} color={on ? '#FFFFFF' : colors.text} numberOfLines={1}>
                {formatDaysCompact([d])}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: row, gap: 10 }}>
        <TimeButton label={tr('من', 'From')} value={slot.startTime} onPress={() => onPick('start')} />
        <TimeButton label={tr('إلى', 'To')} value={slot.endTime} onPress={() => onPick('end')} />
      </View>
      <TextInput
        value={slot.location}
        onChangeText={(location) => onChange({ location })}
        placeholder={tr('القاعة (اختياري)، مثل مبنى 5 · 201', 'Room (optional), e.g. Building 5 · 201')}
        placeholderTextColor={colors.placeholder}
        style={[styles.input, styles.inputSmall, inputDir()]}
        accessibilityLabel={tr('القاعة', 'Room')}
        maxLength={80}
      />
      {error ? <ErrorText text={SLOT_ERROR[error]()} /> : null}
    </View>
  );
}

function TimeButton({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}: ${formatTime(value)}` : tr(`اختيار وقت ${label}`, `Choose the “${label}” time`)}
      style={({ pressed }) => [styles.time, { flexDirection: row }, pressed && { opacity: 0.8 }]}>
      <AppText size={12.5} color={colors.muted}>
        {label}
      </AppText>
      <AppText size={14.5} weight="semibold" color={value ? colors.accentDark : colors.placeholder} style={{ flex: 1 }} align="center">
        {value ? formatTime(value) : tr('اختر', 'Choose')}
      </AppText>
      <Icon name="clock" size={16} color={value ? colors.accent : colors.placeholder} />
    </Pressable>
  );
}

function ManualRow({
  course,
  first,
  editing,
  inTimetable,
  onEdit,
  onDelete,
}: {
  course: Course;
  first: boolean;
  editing: boolean;
  inTimetable: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const theme = getCourseTheme(course.code);
  const slots = slotsOf(course);
  return (
    <View style={[styles.manualRow, { flexDirection: row }, !first && styles.divider, editing && styles.manualRowOn]}>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
          <CodeBadge code={course.code} bg={theme.bg} fg={theme.text} />
          <AppText size={13.5} weight="semibold" numberOfLines={1} style={{ flex: 1 }}>
            {course.name}
          </AppText>
        </View>
        {slots.length > 0 ? (
          slots.map((s, i) => (
            <AppText key={i} size={12} color={colors.muted} numberOfLines={1}>
              {formatDays(s.days)} · {formatTimeRange(s.startTime, s.endTime)}
            </AppText>
          ))
        ) : (
          <AppText size={12} color={colors.muted}>
            {tr('بدون وقت، في الملخص فقط', 'No set time, in the summary only')}
          </AppText>
        )}
        {editing || !inTimetable ? (
          <View style={{ flexDirection: row }}>
            {editing ? (
              <Tag label={tr('قيد التعديل', 'Editing')} tone="accent" />
            ) : (
              <Tag label={tr('ليس في جدولك', 'Not in your timetable')} tone="muted" />
            )}
          </View>
        ) : null}
      </View>
      <IconButton icon="pen" label={tr(`تعديل ${course.code}`, `Edit ${course.code}`)} tone="soft" size={36} onPress={onEdit} />
      <Pressable
        onPress={onDelete}
        accessibilityRole="button"
        accessibilityLabel={tr(`حذف ${course.code}`, `Delete ${course.code}`)}
        hitSlop={6}
        style={({ pressed }) => [styles.deleteBtn, pressed && { opacity: 0.8 }]}>
        <Icon name="trash" size={16} color={colors.danger} />
      </Pressable>
    </View>
  );
}

function SectionTitle({ text }: { text: string }) {
  return (
    <AppText size={15} weight="bold" accessibilityRole="header">
      {text}
    </AppText>
  );
}

function Field({
  label,
  required,
  error,
  style,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <View style={[{ gap: 6 }, style]}>
      <AppText size={13} weight="semibold" color={colors.muted}>
        {label}
        {required ? <AppText size={13} weight="bold" color={colors.danger}> *</AppText> : null}
      </AppText>
      {children}
      {error ? <ErrorText text={error} /> : null}
    </View>
  );
}

function ErrorText({ text }: { text: string }) {
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 5 }}>
      <Icon name="alert" size={13} color={colors.danger} />
      <AppText size={12} color={colors.danger} style={{ flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}

function Hint({ text }: { text: string }) {
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 6 }}>
      <Icon name="info" size={14} color={colors.faint} />
      <AppText size={12} color={colors.faint} style={{ flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 24 },
  contentTablet: { paddingHorizontal: 24 },
  card: { gap: 12 },
  notice: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: colors.successSoft,
  },
  input: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
    paddingHorizontal: 14,
    fontFamily: fonts.medium,
    fontSize: 15,
    color: colors.text,
  },
  inputSmall: { minHeight: 44, fontSize: 14, fontFamily: fonts.regular },
  inputError: { borderColor: colors.danger },
  chips: { flexWrap: 'wrap', gap: 8 },
  slot: {
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slotError: { borderColor: colors.dangerBorder },
  slotRemove: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  day: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  dayOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  time: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
  },
  manualRow: { alignItems: 'center', gap: 10, paddingVertical: 12 },
  manualRowOn: { backgroundColor: colors.accentTint, marginHorizontal: -14, paddingHorizontal: 14 },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: 14,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warn: { alignItems: 'center', gap: 6, paddingBottom: 8 },
  actions: { paddingTop: 4 },
});
