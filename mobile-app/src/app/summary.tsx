import { router } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { SectionClashNotes } from '@/components/ClashNotes';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, Card, IconButton, ScreenHeader } from '@/components/ui';
import { tr } from '@/lib/i18n';
import {
  activityLabel,
  courseHours,
  creditHours,
  formatExam,
  formatMeetingLines,
  getCourseTheme,
  groupCourses,
  hoursLabel,
  sectionRooms,
} from '@/lib/courses';
import { row } from '@/lib/rtl';
import { clashPairs, conflictCodes, examClashes } from '@/lib/schedule';
import { goBack } from '@/lib/nav';
import { colors } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';
import { displayCode } from '@/lib/courseCode';

export default function SummaryScreen() {
  const { chosen } = useAppData();
  // Courses with a time clash or an exam-period clash
  const clashes = useMemo(() => conflictCodes(chosen), [chosen]);
  const pairs = useMemo(() => clashPairs(chosen), [chosen]);
  const exams = useMemo(() => examClashes(chosen), [chosen]);
  const courses = useMemo(() => groupCourses(chosen), [chosen]);
  const hours = courses.reduce((n, g) => n + courseHours(g.sections), 0);
  const statsRef = useTourTarget(TOUR_TARGETS.sumStats);
  const listRef = useTourTarget(TOUR_TARGETS.sumList);
  const exportRef = useTourTarget(TOUR_TARGETS.sumExport);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader title={tr('ملخص الجدول', 'Timetable summary')} leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={goBack} />} />
        <View ref={statsRef} collapsable={false} style={{ flexDirection: row, gap: 8 }}>
          <Stat value={courses.length} label={tr('مقررات', 'Courses')} />
          <Stat value={hours} label={tr('ساعة معتمدة', 'Credit hours')} />
          {/* Clashes, not the courses in them: one clash between two sections counted 2. */}
          <Stat value={pairs.length + exams.length} label={tr('تعارض', 'Clashes')} good={clashes.size === 0} />
        </View>

        <Card ref={listRef} style={{ padding: 0, overflow: 'hidden' }}>
          {chosen.length === 0 ? (
            <AppText size={13} color={colors.muted} align="center" style={{ padding: 24 }}>
              {tr('لم تُضف أي مقرر إلى جدولك بعد.', 'You haven’t added any course to your timetable yet.')}
            </AppText>
          ) : (
            chosen.map((c, i) => {
              const theme = getCourseTheme(c.code);
              const exam = formatExam(c.finalExam);
              // A section that meets in more than one room (a lecture in 201 ب, its other meeting in
              // 204 أ) shows each meeting with its room; a single room goes beside the instructor.
              const rooms = sectionRooms(c);
              const roomPerMeeting = rooms.length > 1;
              const footer = [roomPerMeeting ? null : rooms[0], c.instructor].filter(Boolean).join(' · ');
              return (
                <View key={c.id} style={[styles.row, { flexDirection: row }, i > 0 && styles.divider]}>
                  <View style={[styles.bar, { backgroundColor: theme.bar }]} />
                  <View style={{ flex: 1 }}>
                    <AppText size={13.5} weight="semibold" numberOfLines={1}>
                      {displayCode(c.code)} · {c.name}
                    </AppText>
                    <AppText size={11.5} color={colors.muted}>
                      {tr('الشعبة', 'Section')} {c.section}
                      {activityLabel(c) ? ` (${activityLabel(c)})` : ''}
                      {creditHours(c) ? ` · ${hoursLabel(creditHours(c))}` : ''}
                    </AppText>
                    {/* One line per meeting, with ص/م: a 7:00 class can be in the morning or the evening. */}
                    {formatMeetingLines(c, roomPerMeeting).map((line, j) => (
                      <AppText key={j} size={11.5} color={colors.muted}>
                        {line}
                      </AppText>
                    ))}
                    {footer ? (
                      <AppText size={11.5} color={colors.muted} numberOfLines={1}>
                        {footer}
                      </AppText>
                    ) : null}
                    <SectionClashNotes section={c} pairs={pairs} exams={exams} />
                  </View>
                  <View style={styles.exam}>
                    <AppText size={10.5} color={colors.muted} align="center">
                      {tr('الاختبار', 'Exam')}
                    </AppText>
                    <AppText size={12} weight="semibold" align="center">
                      {exam ?? '—'}
                    </AppText>
                  </View>
                </View>
              );
            })
          )}
        </Card>

        {chosen.length > 0 ? (
          <Button ref={exportRef} label={tr('تصدير ومشاركة', 'Export and share')} icon="share" onPress={() => router.push('/export')} />
        ) : null}
      </ScrollView>
      {chosen.length > 0 ? <FeatureTour name="summary" /> : null}
    </SafeAreaView>
  );
}

function Stat({ value, label, good }: { value: number; label: string; good?: boolean }) {
  return (
    <Card style={{ flex: 1, paddingVertical: 10 }}>
      <AppText size={24} weight="bold" color={good ? '#15803D' : colors.text}>
        {value}
      </AppText>
      <AppText size={12} color={colors.muted}>
        {label}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  row: { gap: 10, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'stretch' },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  bar: { width: 4, borderRadius: 2 },
  exam: {
    alignSelf: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
  },
});
