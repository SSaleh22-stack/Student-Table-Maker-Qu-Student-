import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { Button, CodeBadge, Tag } from '@/components/ui';
import { codeAndSection } from '@/lib/courseCode';
import { coursesLabel, getCourseTheme, groupCourses, hasSchedule, sectionsLabel } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { row } from '@/lib/rtl';
import { colors, radius } from '@/lib/theme';
import type { Course } from '@/lib/types';

/** The list of imported courses, shown after any import (in-app portal, Safari, a saved page). */
export function ImportedSheet({
  courses,
  short,
  onDone,
  onAgain,
  againLabel,
  lost = [],
  lostReason = 'portal',
  notice,
  placed = false,
}: {
  /**
   * The sections are already in the timetable: the student's registered timetable was imported
   * (Al Baha's portal), so there is nothing to pick.
   */
  placed?: boolean;
  /** Why `lost` sections left the timetable: the portal stopped offering them, or this import didn't take them */
  lostReason?: 'portal' | 'notPicked';
  courses: Course[];
  /** Something this import left out, shown above the list's notes (the guest import: no exam periods) */
  notice?: string;
  /** Sections of the timetable the new import no longer offers (they were taken off it). */
  lost?: Course[];
  /** A short window (phone on its side): the whole sheet scrolls, so the list and buttons stay reachable. */
  short: boolean;
  onDone: () => void;
  onAgain: () => void;
  againLabel?: string;
}) {
  const groups = groupCourses(courses);
  // Short window: one scroll for the whole sheet (the list inside does not scroll); else as before.
  const List = short ? View : ScrollView;
  const Body = short ? ScrollView : View;
  return (
    <View style={styles.dim}>
      <View style={[styles.sheet, short && styles.sheetShort]}>
        <Body {...(short ? { style: styles.sheetScroll, bounces: false } : { style: styles.sheetPlain })}>
        <View style={styles.okCircle}>
          <Icon name="check" size={28} color={colors.accent} strokeWidth={2.6} />
        </View>
        <AppText weight="bold" size={21} align="center" style={{ marginTop: 10 }}>
          {placed ? tr('تم استيراد جدولك', 'Your timetable was imported') : tr('تم استخراج المقررات', 'Courses extracted')}
        </AppText>
        <AppText size={13} color={colors.muted} align="center">
          {coursesLabel(groups.length)} · {courses.length} {tr('شعبة', 'sections')}
        </AppText>
        {lost.length > 0 ? (
          <View style={[styles.lost, { flexDirection: row }]}>
            <Icon name="alert" size={16} color={colors.danger} />
            <AppText size={12.5} color={colors.danger} style={{ flex: 1 }}>
              {lostReason === 'notPicked'
                ? tr(
                    `أُزيلت هذه الشعب من جدولك لأنك لم تختر مقرراتها في هذا الاستيراد: ${lost.map((c) => codeAndSection(c)).join('، ')}`,
                    `These sections were taken off your timetable because you didn’t choose their courses in this import: ${lost.map((c) => codeAndSection(c)).join(', ')}`,
                  )
                : tr(
                    `لم تعد هذه الشعب من جدولك في البوابة، فأُزيلت منه: ${lost.map((c) => codeAndSection(c)).join('، ')}`,
                    `These sections from your timetable are no longer on the portal, so they were taken off it: ${lost.map((c) => codeAndSection(c)).join(', ')}`,
                  )}
            </AppText>
          </View>
        ) : null}
        <List style={styles.list} {...(short ? {} : { contentContainerStyle: { paddingVertical: 2 } })}>
          {groups.map((g) => {
            const theme = getCourseTheme(g.code);
            const noTime = g.sections.every((s) => !hasSchedule(s));
            return (
              <View key={g.code} style={[styles.listRow, { flexDirection: row }]}>
                <CodeBadge code={g.code} bg={theme.bg} fg={theme.text} />
                <AppText size={13} weight="medium" numberOfLines={1} style={{ flex: 1 }}>
                  {g.name}
                </AppText>
                {noTime ? (
                  <Tag label={tr('بدون وقت', 'No time')} tone="muted" />
                ) : (
                  <AppText size={12} color={colors.muted}>
                    {sectionsLabel(g.sections.length)}
                  </AppText>
                )}
              </View>
            );
          })}
        </List>
        {notice ? (
          <View style={[styles.info, styles.notice, { flexDirection: row }]}>
            <Icon name="info" size={16} color={colors.warning} />
            <AppText size={12.5} color={colors.warning} style={{ flex: 1 }}>
              {notice}
            </AppText>
          </View>
        ) : null}
        <View style={[styles.info, { flexDirection: row }]}>
          <Icon name="clock" size={16} color={colors.muted} />
          <AppText size={12.5} color={colors.muted} style={{ flex: 1 }}>
            {tr('المقررات التي ليس لها وقت محدد تظهر في الملخص فقط ولا تُضاف إلى الجدول.', 'Courses without a set time show in the summary only and are not added to the timetable.')}
          </AppText>
        </View>
        <Button
          label={placed ? tr('عرض الجدول', 'Open the timetable') : tr('ابدأ بناء الجدول', 'Start building the timetable')}
          onPress={onDone}
          style={{ marginTop: 12 }}
        />
        <Button label={againLabel ?? tr('إعادة الاستخراج', 'Extract again')} variant="ghost" onPress={onAgain} />
        </Body>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 18,
    paddingBottom: 28,
    maxHeight: '86%',
  },
  sheetShort: { maxHeight: '94%', paddingBottom: 12 },
  sheetScroll: { flexGrow: 0 },
  sheetPlain: { flexShrink: 1, minHeight: 0 },
  okCircle: {
    alignSelf: 'center',
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: { marginTop: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, flexGrow: 0 },
  listRow: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  lost: {
    marginTop: 12,
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.dangerSoft,
    alignItems: 'flex-start',
  },
  info: {
    marginTop: 12,
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'flex-start',
  },
  notice: { backgroundColor: colors.warningSoft },
});
