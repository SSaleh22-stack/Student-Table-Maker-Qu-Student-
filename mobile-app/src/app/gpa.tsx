import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, Card, CodeBadge, IconButton, ScreenHeader, Tag } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { courseHours, getCourseTheme, groupCourses } from '@/lib/courses';
import {
  calcNewCumulativeGpa,
  calcQualityPoints,
  calcSemesterGpa,
  calcTotalHours,
  getDefaultGradePoints,
  type CourseGrade,
  type GPAScale,
  type GradeLetter,
} from '@/lib/gpa';
import { padSides } from '@/lib/insets';
import { useIsTablet, KEYBOARD_BEHAVIOR } from '@/lib/layout';
import { goBack } from '@/lib/nav';
import { inputDir, leftToRightRow, ltr, numberInputDir, row } from '@/lib/rtl';
import { colors, fonts } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';
import { displayCode } from '@/lib/courseCode';

const GRADES: GradeLetter[] = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F', 'DN', ''];

/** Standard grade names for Saudi universities. */
const gpaLabel = (gpa: number, scale: GPAScale): string => {
  const [excellent, veryGood, good, pass] = scale === 5 ? [4.5, 3.75, 2.75, 2] : [3.5, 2.75, 1.75, 1];
  if (gpa >= excellent) return tr('ممتاز', 'Excellent');
  if (gpa >= veryGood) return tr('جيد جداً', 'Very good');
  if (gpa >= good) return tr('جيد', 'Good');
  if (gpa >= pass) return tr('مقبول', 'Pass');
  return tr('أقل من مقبول', 'Below pass');
};

/**
 * A typed number (Arabic digits, '٫' or ',' as the decimal point): null when the field is empty, NaN
 * when it is not one number ('4.2574.25' was read as 4.2574 and accepted).
 */
const toNumber = (s: string): number | null => {
  const t = s
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٫,]/g, '.');
  if (t === '') return null;
  return /^(\d*[.]?\d+|\d+[.])$/.test(t) ? Number(t) : NaN;
};

/** Asks before deleting a course added by hand: its grade goes with it. */
function confirmRemove(name: string, remove: () => void) {
  const title = tr(`حذف «${name}»؟`, `Delete “${name}”?`);
  const message = tr('سيُحذف المقرر ودرجته من الحاسبة.', 'The course and its grade will be removed from the calculator.');
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n${message}`)) remove();
    return;
  }
  appAlert(title, message, [
    { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
    { text: tr('حذف', 'Delete'), style: 'destructive', onPress: remove },
  ]);
}

export default function GpaScreen() {
  const { chosen, gpa, setGpa, setGrade, addManualGpa, removeManualGpa } = useAppData();
  /** The row whose grade is being chosen (a course code, or a manual course's id) */
  const [picking, setPicking] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scaleRef = useTourTarget(TOUR_TARGETS.gpaScale);
  const prevRef = useTourTarget(TOUR_TARGETS.gpaPrev);
  const coursesRef = useTourTarget(TOUR_TARGETS.gpaCourses);
  const resultRef = useTourTarget(TOUR_TARGETS.gpaResult);

  // The add form sits at the end of the page: keep it above the keyboard while it's open
  useEffect(() => {
    if (!adding) return;
    const toEnd = () => scrollRef.current?.scrollToEnd({ animated: true });
    const frame = requestAnimationFrame(toEnd);
    const sub = Keyboard.addListener('keyboardDidShow', toEnd);
    return () => {
      cancelAnimationFrame(frame);
      sub.remove();
    };
  }, [adding]);
  const insets = useSafeAreaInsets();
  // Tablets get bigger numbers, rows and text, so the page uses the screen
  const tablet = useIsTablet();
  const t = (phone: number, tab: number) => (tablet ? tab : phone);

  const map = getDefaultGradePoints(gpa.scale);
  const rows: (CourseGrade & {
    code: string;
    name: string;
    manual: boolean;
  })[] = useMemo(
    () => [
      // One row per course, even when its نظري and عملي sections are both chosen
      ...groupCourses(chosen).map((g) => ({
        id: g.code,
        code: g.code,
        name: g.name,
        title: g.name,
        hours: courseHours(g.sections),
        grade: gpa.grades[g.code] ?? '',
        manual: false,
      })),
      // Added here by hand: for a course not in the timetable, or no timetable at all
      ...gpa.manual.map((m) => ({
        id: m.id,
        code: m.code,
        name: m.name,
        title: m.name,
        hours: m.hours,
        grade: gpa.grades[m.id] ?? '',
        manual: true,
      })),
    ],
    [chosen, gpa.grades, gpa.manual],
  );
  const pickingRow = rows.find((r) => r.id === picking);
  const fromTimetable = rows.some((r) => !r.manual);

  // The previous record counts only when both fields hold a usable number. A GPA above the scale
  // (a typo, or the other scale's GPA) is flagged instead of being quietly cut down to the scale.
  const typedGpa = toNumber(gpa.prevGpa);
  const typedHours = toNumber(gpa.prevHours);
  const gpaError =
    typedGpa !== null && !(typedGpa >= 0 && typedGpa <= gpa.scale)
      ? tr(`المعدل بين 0 و${gpa.scale}`, `Enter a GPA from 0 to ${gpa.scale}`)
      : null;
  const hoursError = typedHours !== null && !(typedHours >= 0) ? tr('أدخل عدداً موجباً', 'Enter a positive number') : null;
  const gpaOk = typedGpa !== null && !gpaError;
  const hoursOk = typedHours !== null && !hoursError;
  // What is still missing from the previous record (one field filled, the other empty or wrong).
  const prevMissing =
    gpa.prevGpa.trim() === '' && gpa.prevHours.trim() === ''
      ? null
      : !gpaOk
        ? tr('أدخل معدلك السابق', 'Enter your previous GPA')
        : !hoursOk
          ? tr('أدخل عدد الساعات السابقة', 'Enter your previous credit hours')
          : null;
  const prevGpa = gpaOk && hoursOk ? (typedGpa ?? 0) : 0;
  const prevHours = gpaOk && hoursOk ? Math.round(typedHours ?? 0) : 0;
  const graded = rows.filter((r) => r.grade !== '');
  const semester = calcSemesterGpa(graded, map);
  const cumulative = prevMissing ? null : calcNewCumulativeGpa(prevGpa, prevHours, graded, map);
  const delta = cumulative !== null && prevHours > 0 ? cumulative - prevGpa : null;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={KEYBOARD_BEHAVIOR}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.content, tablet && styles.contentTablet]}
          keyboardShouldPersistTaps="handled">
          <ScreenHeader
            title={tr('حاسبة المعدل', 'GPA calculator')}
            leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={goBack} />}
            trailing={
              <View
                ref={scaleRef}
                collapsable={false}
                style={[styles.seg, { flexDirection: row }]}
                accessibilityRole="radiogroup"
                accessibilityLabel={tr('نظام المعدل', 'GPA scale')}>
                {([5, 4] as GPAScale[]).map((s) => (
                  <Pressable
                    key={s}
                    onPress={() => setGpa({ scale: s })}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: gpa.scale === s }}
                    style={[styles.segBtn, tablet && styles.segBtnTablet, gpa.scale === s && styles.segOn]}>
                    <AppText size={t(13, 15)} weight="semibold" color={gpa.scale === s ? '#FFFFFF' : colors.muted}>
                      {tr('من', 'Out of')} {s}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            }
          />

          <View ref={resultRef} collapsable={false} style={{ flexDirection: row, gap: t(8, 14) }}>
            <View style={[styles.result, tablet && styles.resultTablet, { backgroundColor: colors.accent }]}>
              <AppText size={t(12, 15)} color="#E6F6FA">
                {tr('معدل الفصل', 'Term GPA')}
              </AppText>
              <AppText size={t(34, 56)} weight="bold" color="#FFFFFF">
                {semester !== null ? semester.toFixed(2) : '—'}
              </AppText>
              <AppText size={t(12, 15)} weight="semibold" color="#CFF1F7">
                {semester !== null ? gpaLabel(semester, gpa.scale) : tr('أدخل درجاتك', 'Enter your grades')}
              </AppText>
            </View>
            <View style={[styles.result, tablet && styles.resultTablet, { backgroundColor: colors.surface }]}>
              <AppText size={t(12, 15)} color={colors.muted}>
                {tr('المعدل التراكمي الجديد', 'New cumulative GPA')}
              </AppText>
              <AppText size={t(34, 56)} weight="bold">
                {cumulative !== null && (prevHours > 0 || graded.length > 0) ? cumulative.toFixed(2) : '—'}
              </AppText>
              <AppText size={t(12, 15)} weight="semibold" color={delta !== null && delta < 0 ? colors.danger : '#15803D'}>
                {cumulative !== null && (prevHours > 0 || graded.length > 0)
                  ? `${delta !== null ? `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(2)} · ` : ''}${gpaLabel(cumulative, gpa.scale)}`
                  : (prevMissing ?? tr('أدخل معدلك السابق', 'Enter your previous GPA'))}
              </AppText>
            </View>
          </View>

          <Card ref={prevRef} style={{ flexDirection: row, gap: 10 }}>
            <Field
              label={tr('المعدل التراكمي السابق', 'Previous cumulative GPA')}
              value={gpa.prevGpa}
              onChange={(v) => setGpa({ prevGpa: v })}
              placeholder={tr('مثال: 4.25', 'e.g. 4.25')}
              large={tablet}
              error={gpaError}
            />
            <Field
              label={tr('عدد الساعات السابقة', 'Previous credit hours')}
              value={gpa.prevHours}
              onChange={(v) => setGpa({ prevHours: v })}
              placeholder={tr('مثال: 64', 'e.g. 64')}
              large={tablet}
              error={hoursError}
            />
          </Card>

          <Card ref={coursesRef}>
            <View
              style={{
                flexDirection: row,
                alignItems: 'center',
                gap: 8,
                marginBottom: 4,
              }}>
              <AppText weight="bold" size={t(15, 18)}>
                {tr('مقررات الفصل الحالي', 'This term’s courses')}
              </AppText>
              {fromTimetable ? (
                <View style={styles.fromTag}>
                  <AppText size={t(11, 13)} weight="semibold" color={colors.accentDark}>
                    {tr('من جدولك', 'From your timetable')}
                  </AppText>
                </View>
              ) : null}
            </View>
            {rows.length === 0 ? (
              <AppText size={t(13, 15)} color={colors.muted} style={{ paddingVertical: 12 }}>
                {tr(
                  'مقررات جدولك تظهر هنا لتختار درجاتها، ويمكنك إضافة أي مقرر يدوياً من الزر أدناه.',
                  'Your timetable’s courses show here so you can pick their grades, and you can add any course by hand with the button below.',
                )}
              </AppText>
            ) : (
              rows.map((r) => {
                const theme = getCourseTheme(r.code || r.name);
                return (
                  <View key={r.id} style={[styles.courseRow, tablet && styles.courseRowTablet, { flexDirection: row }]}>
                    {r.code ? <CodeBadge code={r.code} bg={theme.bg} fg={theme.text} large={tablet} /> : null}
                    <AppText size={t(13, 16)} numberOfLines={1} style={{ flex: 1 }}>
                      {r.name}
                    </AppText>
                    {r.manual ? <Tag label={tr('يدوي', 'Manual')} tone="muted" /> : null}
                    {r.manual ? (
                      <Pressable
                        onPress={() => confirmRemove(r.name, () => removeManualGpa(r.id))}
                        accessibilityRole="button"
                        accessibilityLabel={tr(`حذف ${r.name}`, `Delete ${r.name}`)}
                        hitSlop={8}>
                        <Icon name="trash" size={t(16, 18)} color={colors.danger} />
                      </Pressable>
                    ) : null}
                    <AppText size={t(12, 14)} color={colors.muted}>
                      {r.hours} {tr('س', 'h')}
                    </AppText>
                    <Pressable
                      onPress={() => setPicking(r.id)}
                      accessibilityRole="button"
                      accessibilityLabel={tr(`درجة ${r.code || r.name}`, `Grade for ${r.code || r.name}`)}
                      style={[styles.grade, tablet && styles.gradeTablet, { flexDirection: row }]}>
                      <AppText size={t(13, 16)} weight="bold">
                        {r.grade ? ltr(r.grade) : '—'}
                      </AppText>
                      <Icon name="chevronDown" size={t(13, 15)} color={colors.muted} />
                    </Pressable>
                  </View>
                );
              })
            )}
            <View style={[styles.totals, { flexDirection: row }]}>
              <AppText size={t(12.5, 15)} color={colors.muted}>
                {tr('ساعات الفصل:', 'Term hours:')}{' '}
                <AppText size={t(12.5, 15)} weight="bold">
                  {calcTotalHours(graded)}
                </AppText>
              </AppText>
              <AppText size={t(12.5, 15)} color={colors.muted}>
                {tr('النقاط:', 'Points:')}{' '}
                <AppText size={t(12.5, 15)} weight="bold">
                  {calcQualityPoints(graded, map).toFixed(2)}
                </AppText>
              </AppText>
            </View>
          </Card>

          {adding ? (
            <AddCourseForm
              large={tablet}
              onCancel={() => setAdding(false)}
              onAdd={(course) => {
                addManualGpa(course);
                setAdding(false);
              }}
            />
          ) : (
            <Button
              label={tr('إضافة مقرر يدوياً', 'Add a course by hand')}
              icon="plus"
              variant="soft"
              onPress={() => setAdding(true)}
            />
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={picking !== null} transparent animationType="fade" onRequestClose={() => setPicking(null)}>
        <Pressable style={styles.dim} onPress={() => setPicking(null)} accessibilityLabel={tr('إغلاق', 'Close')}>
          <Pressable
            style={[
              styles.picker,
              { paddingBottom: Math.max(34, insets.bottom + 16) },
              padSides(18 + insets.left, 18 + insets.right),
            ]}
            onPress={() => {}}>
            <AppText weight="bold" size={16} style={{ marginBottom: 10 }}>
              {tr('اختر الدرجة', 'Choose a grade')} · {pickingRow ? displayCode(pickingRow.code) || pickingRow.name : ''}
            </AppText>
            <View style={[styles.gradeGrid, { flexDirection: row }]}>
              {GRADES.map((g) => {
                const on = picking ? (gpa.grades[picking] ?? '') === g : false;
                return (
                  <View key={g || 'none'} style={styles.gradeCell}>
                    <Pressable
                      onPress={() => {
                        if (picking) setGrade(picking, g);
                        setPicking(null);
                      }}
                      accessibilityRole="button"
                      style={[styles.gradeOpt, on && styles.gradeOptOn]}>
                      <AppText size={15} weight="bold" color={on ? '#FFFFFF' : colors.text} align="center">
                        {g ? ltr(g) : tr('بدون', 'None')}
                      </AppText>
                      <AppText size={11} color={on ? '#E6F6FA' : colors.muted} align="center">
                        {g ? map[g].toFixed(2) : '—'}
                      </AppText>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      <FeatureTour name="gpa" />
    </SafeAreaView>
  );
}

/** A course for this calculator only: its name, an optional code, and its credit hours. */
function AddCourseForm({
  onAdd,
  onCancel,
  large,
}: {
  onAdd: (course: { code: string; name: string; hours: number }) => void;
  onCancel: () => void;
  /** Tablet size */
  large?: boolean;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [hours, setHours] = useState(3);
  const ready = name.trim().length > 0 && hours > 0;
  return (
    <Card style={{ gap: 10 }}>
      <AppText size={large ? 18 : 15} weight="bold">
        {tr('إضافة مقرر لحساب المعدل', 'Add a course to the GPA')}
      </AppText>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder={tr('اسم المقرر (مطلوب)', 'Course name (required)')}
        placeholderTextColor={colors.placeholder}
        style={[styles.formInput, large && styles.formInputTablet, inputDir()]}
        accessibilityLabel={tr('اسم المقرر', 'Course name')}
        autoFocus
      />
      <TextInput
        value={code}
        onChangeText={setCode}
        placeholder={tr('رمز المقرر (اختياري)، مثل CS101', 'Course code (optional), e.g. CS101')}
        placeholderTextColor={colors.placeholder}
        style={[styles.formInput, large && styles.formInputTablet, inputDir()]}
        accessibilityLabel={tr('رمز المقرر', 'Course code')}
        autoCapitalize="characters"
      />
      <View style={[styles.stepper, { flexDirection: row }]} accessibilityLabel={tr('الساعات المعتمدة', 'Credit hours')}>
        <AppText size={large ? 15 : 12.5} color={colors.muted} style={{ flex: 1, paddingHorizontal: 10 }}>
          {tr('الساعات المعتمدة', 'Credit hours')}
        </AppText>
        {/* − value + in this order in both languages (minus on the left, like iOS) */}
        <View style={{ flexDirection: leftToRightRow(), alignItems: 'center' }}>
          <Pressable
            onPress={() => setHours((h) => Math.max(1, h - 1))}
            accessibilityRole="button"
            accessibilityLabel={tr('إنقاص', 'Decrease')}
            style={styles.stepBtn}>
            <Icon name="minus" size={14} />
          </Pressable>
          <AppText size={large ? 16 : 14} weight="bold" align="center" style={{ minWidth: 30 }}>
            {hours}
          </AppText>
          <Pressable
            onPress={() => setHours((h) => Math.min(12, h + 1))}
            accessibilityRole="button"
            accessibilityLabel={tr('زيادة', 'Increase')}
            style={styles.stepBtn}>
            <Icon name="plus" size={14} />
          </Pressable>
        </View>
      </View>
      <View style={{ flexDirection: row, gap: 8 }}>
        <Button
          label={tr('إضافة', 'Add')}
          icon="plus"
          disabled={!ready}
          onPress={() => onAdd({ code, name, hours })}
          style={{ flex: 1 }}
        />
        <Button label={tr('إلغاء', 'Cancel')} variant="outline" onPress={onCancel} style={{ flex: 1 }} />
      </View>
    </Card>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  large,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  /** Tablet size */
  large?: boolean;
  /** Shown under the field, with a red border, when the value cannot be used. */
  error?: string | null;
}) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const selection = useRef({ start: 0, end: 0 });
  // A tap on the empty part of the field, beside the right-aligned number, put the caret in front
  // of it, so new digits landed before the old ones (iOS ignores selectTextOnFocus here). After a
  // tap, a caret left before the first digit goes to the end; a tap inside the number keeps its
  // place. The short wait lets iOS place its own caret for the tap first.
  const caretToEnd = () => {
    const end = value.length;
    setTimeout(() => {
      const s = selection.current;
      if (end > 0 && s.start === 0 && s.end === 0) inputRef.current?.setSelection(end, end);
    }, 80);
  };
  return (
    <View style={{ flex: 1 }}>
      <AppText size={large ? 14 : 12} weight="semibold" color={colors.muted} style={{ marginBottom: large ? 6 : 4 }}>
        {label}
      </AppText>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        ref={inputRef}
        keyboardType="decimal-pad"
        onSelectionChange={(e) => {
          selection.current = e.nativeEvent.selection;
        }}
        onFocus={caretToEnd}
        onPressOut={caretToEnd}
        accessibilityLabel={label}
        accessibilityHint={error ?? undefined}
        style={[styles.input, numberInputDir(), large && styles.inputTablet, error ? styles.inputError : null]}
      />
      {error ? (
        <AppText size={large ? 13 : 11.5} color={colors.danger} style={{ marginTop: 4 }} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  contentTablet: { padding: 24, gap: 16 },
  seg: { padding: 3, borderRadius: 12, backgroundColor: colors.surface },
  segBtn: {
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 9,
    justifyContent: 'center',
  },
  segBtnTablet: { minHeight: 40, paddingHorizontal: 16 },
  segOn: { backgroundColor: colors.accent },
  result: {
    flex: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  resultTablet: {
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingVertical: 22,
    gap: 4,
  },
  input: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.inputBg,
    paddingHorizontal: 12,
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.text,
  },
  inputTablet: {
    height: 54,
    borderRadius: 14,
    paddingHorizontal: 16,
    fontSize: 18,
  },
  inputError: { borderColor: colors.danger },
  formInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.inputBg,
    paddingHorizontal: 12,
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.text,
  },
  formInputTablet: { minHeight: 52, fontSize: 17, paddingHorizontal: 16 },
  stepper: {
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  stepBtn: {
    width: 40,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inputBg,
  },
  fromTag: {
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: colors.accentSoft,
  },
  courseRow: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  courseRowTablet: { gap: 14, paddingVertical: 16 },
  grade: {
    minWidth: 64,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.inputBg,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
  },
  gradeTablet: {
    minWidth: 96,
    height: 46,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  totals: {
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  dim: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  picker: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 18,
  },
  // Four equal columns across the whole sheet (a 22% width left a band empty on one side).
  gradeGrid: { flexWrap: 'wrap', marginHorizontal: -4 },
  gradeCell: { width: '25%', padding: 4 },
  gradeOpt: {
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  gradeOptOn: { backgroundColor: colors.accent, borderColor: colors.accent },
});
