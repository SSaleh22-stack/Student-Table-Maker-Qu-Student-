import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour, TIMETABLE_WIDE_STEPS } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { ClashNotes } from '@/components/ClashNotes';
import { CourseDock } from '@/components/CourseDock';
import { CoursePanel } from '@/components/CoursePanel';
import { Icon, type IconName } from '@/components/Icon';
import { Logo } from '@/components/Logo';
import { SafeAreaView } from '@/components/SafeAreaView';
import { SectionDetails } from '@/components/SectionDetails';
import { Toast, type ToastData } from '@/components/Toast';
import { Button, Card, IconButton } from '@/components/ui';
import { VideoSheet } from '@/components/VideoSheet';
import { WeekGrid } from '@/components/WeekGrid';
import { deviceKind, videosFor } from '@/lib/howToVideos';
import { isEnglish, tr } from '@/lib/i18n';
import { padSides } from '@/lib/insets';
import { activityLabel, courseHours, coursesLabel, groupCourses, hoursLabel, slotsOf, wrongPairText } from '@/lib/courses';
import { fromEnd, pushToEnd, row } from '@/lib/rtl';
import { clashPairs, conflictCodes, examClashes, findClash, gridHours } from '@/lib/schedule';
import { newWrongPairs } from '@/lib/sectionLinks';
import { colors, shadow } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { BetaBadge } from '@/notebook/ui/BetaBadge';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';
import { codeAndSection, displayCode } from '@/lib/courseCode';
import { KEYBOARD_BEHAVIOR } from '@/lib/layout';

/** Day names row above the timetable (phone). */
const GRID_HEAD = 22;
const MIN_HOUR = 18;
const MAX_HOUR = 64;
/** iPad (or any screen at least this big): course list and timetable side by side. */
const WIDE_MIN_W = 700;
/** Room for the gaps and the "جدولي" title beside the iPad course panel, which a toast keeps clear of. */
const WIDE_TITLE_ROOM = 250;
/** The narrowest the iPad toast may get beside the title before it moves to the bottom. */
const WIDE_TOAST_MIN_W = 380;
const WIDE_MIN_H = 500;
/** Any window held sideways at least this wide is too short for the stacked phone layout. */
const WIDE_MIN_W_SIDEWAYS = 640;
/** Day names row above the large timetable. */
const WIDE_GRID_HEAD = 26;
/** High enough that the timetable reaches the bottom of the card on a tall iPad held upright. */
const WIDE_MAX_HOUR = 180;
/** Timetable width from which the iPad uses bigger text in the blocks (about 100pt per day). */
const LARGE_GRID_W = 560;
const TOAST_MS = 5000;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Whether the keyboard is up (on iOS from the moment it starts to rise, so the layout moves with it). */
function useKeyboardShown() {
  const [shown, setShown] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}

/** "CS101 · الشعبة 51 (عملي)" */
const sectionName = (s: Course) => {
  const a = activityLabel(s);
  return `${codeAndSection(s, tr('الشعبة', 'section'))}${a ? ` (${a})` : ''}`;
};

export default function TimetableScreen() {
  const { ready, groups, chosen, chooseSection, removeSection, addManualCourse, removeManualCourse } = useAppData();
  const [toast, setToast] = useState<ToastData | null>(null);
  // The section added last (red border while it clashes) and whether it was just added (teal outline).
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);
  // Section shown in the details card (kept while the card fades out).
  const [detail, setDetail] = useState<Course | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastId = useRef(0);
  const { width: winW, height: winH } = useWindowDimensions();
  // Side by side on iPad, and on a phone held sideways (too short for the timetable above the
  // course cards, e.g. iPhone Duo folded and turned: about 678x466). Only a real tablet gets the
  // bigger header.
  const landscape = winW > winH;
  const wide = landscape ? winW >= WIDE_MIN_W_SIDEWAYS : winW >= WIDE_MIN_W && winH >= WIDE_MIN_H;
  const tablet = Math.min(winW, winH) >= 600;
  const [wideGrid, setWideGrid] = useState({ w: 0, h: 0 });

  // Phone: the course whose section cards are shown, and the section previewed on the timetable.
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [phoneGridH, setPhoneGridH] = useState(0);
  const keyboardShown = useKeyboardShown();
  // The tour's targets (components/AppTours.tsx): the course list and the timetable card, in either layout.
  const coursesRef = useTourTarget(TOUR_TARGETS.ttCourses);
  const gridRef = useTourTarget(TOUR_TARGETS.ttGrid);

  // Time clashes and exam-period clashes both count as a conflict (tile, chips, course list).
  const clashCodes = useMemo(() => conflictCodes(chosen), [chosen]);
  const pairs = useMemo(() => clashPairs(chosen), [chosen]);
  const exams = useMemo(() => examClashes(chosen), [chosen]);
  const chosenCourses = useMemo(() => groupCourses(chosen), [chosen]);
  const totalHours = chosenCourses.reduce((n, g) => n + courseHours(g.sections), 0);
  const noTime = chosen.filter((c) => slotsOf(c).length === 0);

  // First open: start on the first course that has nothing added yet.
  const chosenIds = new Set(chosen.map((c) => c.id));
  const active =
    groups.find((g) => g.code === activeCode) ??
    groups.find((g) => !g.sections.some((s) => chosenIds.has(s.id))) ??
    groups[0] ??
    null;
  const preview = active?.sections.find((s) => s.id === previewId && !chosenIds.has(s.id)) ?? null;

  const { from, to } = gridHours(preview ? [...chosen, preview] : chosen);
  const hourCount = Math.max(1, to - from);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const dismissToast = () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(null);
    setFlash(false);
  };

  const showToast = (t: Omit<ToastData, 'id'>) => {
    toastId.current += 1;
    setToast({ ...t, id: toastId.current });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(dismissToast, TOAST_MS);
  };

  /**
   * A lab next to another lecture of its course that adding or removing `section` makes (the
   * timetable's ids become `after`), if any. Allowed, but the message warns about it.
   */
  const madeWrongPair = (section: Course, after: Set<string>) => {
    const sections = groups.find((g) => g.code === section.code)?.sections ?? [];
    return newWrongPairs(sections, chosenIds, after)[0] ?? null;
  };

  /**
   * Adds a section; the course's other chosen sections stay. A clash, or a lab with another lecture
   * than its own, is added too, with a warning.
   */
  const choose = (section: Course) => {
    const clash = findClash(section, chosen);
    const wrong = madeWrongPair(section, new Set([...chosenIds, section.id]));
    chooseSection(section);
    setLastAdded(section.id);
    setFlash(true);
    setPreviewId(null);
    showToast({
      text: tr(`أُضيفت ${sectionName(section)}`, `Added ${sectionName(section)}`),
      detail: clash
        ? `${tr('تتعارض مع', 'Clashes with')} ${codeAndSection(clash, tr('الشعبة', 'section'))}`
        : wrong
          ? wrongPairText(wrong)
          : undefined,
      tone: clash || wrong ? 'warn' : 'ok',
      undo: () => removeSection(section),
    });
  };

  const remove = (section: Course) => {
    // Removing a lecture can leave its lab next to the course's other lecture.
    const wrong = madeWrongPair(section, new Set([...chosenIds].filter((id) => id !== section.id)));
    removeSection(section);
    showToast({
      text: tr(`أُزيلت ${sectionName(section)}`, `Removed ${sectionName(section)}`),
      detail: wrong ? wrongPairText(wrong) : undefined,
      tone: wrong ? 'warn' : 'ok',
      undo: () => chooseSection(section),
    });
  };

  /** A course added by hand, deleted from its details card (it can be brought back from the toast). */
  const deleteManual = (section: Course) => {
    removeManualCourse(section.id);
    if (lastAdded === section.id) setLastAdded(null);
    showToast({
      text: tr(`حُذف ${displayCode(section.code)} · ${section.name}`, `Deleted ${displayCode(section.code)} · ${section.name}`),
      tone: 'ok',
      undo: () => addManualCourse(section),
    });
  };

  /** Tap a section: add it; tap it again to remove it. */
  const tapSection = (section: Course) => {
    if (chosenIds.has(section.id)) remove(section);
    else choose(section);
  };

  const openDetail = (section: Course) => {
    // The course search keeps its focus when only its keyboard is closed (Back on Android); closing
    // the sheet would then focus it again and bring the keyboard back up.
    Keyboard.dismiss();
    setDetail(section);
    setDetailOpen(true);
  };

  const details = (
    <SectionDetails
      section={detail}
      visible={detailOpen}
      chosen={chosen}
      onClose={() => setDetailOpen(false)}
      onRemove={(section) => {
        setDetailOpen(false);
        remove(section);
      }}
      onEdit={(section) => {
        setDetailOpen(false);
        router.push({ pathname: '/add-course', params: { id: section.id } });
      }}
      onDelete={(section) => {
        setDetailOpen(false);
        deleteManual(section);
      }}
    />
  );

  // iPad: the course list on the start side (right in Arabic), the timetable fills the rest.
  // A phone held sideways gets a narrower list, so the 5-day timetable keeps its room.
  const panelW = Math.round(clamp(winW * (tablet ? 0.36 : 0.4), tablet ? 300 : 260, 400));

  if (!ready) return <View style={styles.screen} />;
  if (groups.length === 0) return <EmptyTimetable wide={wide} tablet={tablet} panelW={panelW} />;

  const totals = {
    courses: chosenCourses.length,
    hours: totalHours,
    clash: clashCodes.size > 0,
    // Only the final exams clash (no two classes at the same time)
    examOnly: pairs.length === 0 && exams.length > 0,
  };

  const noTimeNote =
    noTime.length > 0 ? (
      <View style={[styles.noTime, { flexDirection: row }]}>
        <Icon name="clock" size={14} color={colors.muted} />
        <AppText size={11.5} color={colors.muted} style={{ flex: 1 }} numberOfLines={1}>
          {tr('بدون وقت:', 'No time:')} {noTime.map((c) => displayCode(c.code)).join(tr('، ', ', '))} · {tr('في الملخص فقط', 'in the summary only')}
        </AppText>
      </View>
    ) : null;

  // Both layouts share one outer tree (the body, then the toast and the details card), so folding,
  // unfolding or resizing a split only swaps the body: an open details card stays open.
  // Where the toast may start on a wide screen: past the panel and the timetable's title.
  const wideToastStart = panelW + WIDE_TITLE_ROOM;
  let body: ReactNode;
  if (wide) {
    const wideHour = wideGrid.h
      ? clamp(Math.floor((wideGrid.h - WIDE_GRID_HEAD) / hourCount), MIN_HOUR, WIDE_MAX_HOUR)
      : 40;
    body = (
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
        <View style={[styles.wide, { flexDirection: row }, !tablet && styles.wideShort]}>
          <View
            ref={coursesRef}
            collapsable={false}
            style={[styles.widePanel, shadow, { width: panelW }, !tablet && { paddingTop: 10, paddingHorizontal: 12 }]}>
            <CoursePanel groups={groups} chosen={chosen} clashCodes={clashCodes} onTapSection={tapSection} />
          </View>
          <View style={[styles.wideMain, !tablet && { gap: 8 }]}>
            <TimetableHeader {...totals} large={tablet} slim={!tablet} />
            <Card ref={gridRef} style={[styles.wideCard, !tablet && { padding: 10 }]}>
              {tablet ? <StatTiles {...totals} wide /> : null}
              <View
                style={{ flex: 1 }}
                onLayout={(e) => {
                  const { width, height } = e.nativeEvent.layout;
                  setWideGrid({ w: Math.round(width), h: Math.round(height) });
                }}>
                <WeekGrid
                  chosen={chosen}
                  lastAddedId={lastAdded}
                  flash={flash}
                  onPressBlock={openDetail}
                  hourHeight={wideHour}
                  compact={wideHour < 34}
                  large={wideGrid.w >= LARGE_GRID_W}
                />
              </View>
              <ClashNotes pairs={pairs} exams={exams} max={3} />
              {noTimeNote}
            </Card>
          </View>
        </View>
      </SafeAreaView>
    );
  } else {
    // Phone: the timetable fills the space above the course chips and section cards.
    const phoneHour = phoneGridH ? clamp(Math.floor((phoneGridH - GRID_HEAD) / hourCount), MIN_HOUR, MAX_HOUR) : 30;
    body = (
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={KEYBOARD_BEHAVIOR}>
          <View style={styles.top}>
            <TimetableHeader {...totals} />
            <StatTiles {...totals} />
          </View>

          {keyboardShown ? (
            // The search's keyboard leaves no room for the timetable: squeezed into a strip, it was
            // drawn on behind the search box and the course cards. It comes back when the keyboard
            // closes; meanwhile the empty space keeps the course cards just above the keyboard.
            <View style={{ flex: 1 }} />
          ) : (
            <Card ref={gridRef} style={styles.phoneCard}>
              {/* Clipped, so a short space (a split screen) never lets the hours spill over the cards. */}
              <View
                style={{ flex: 1, overflow: 'hidden' }}
                onLayout={(e) => setPhoneGridH(Math.round(e.nativeEvent.layout.height))}>
                <WeekGrid
                  chosen={chosen}
                  lastAddedId={lastAdded}
                  flash={flash}
                  onPressBlock={openDetail}
                  hourHeight={phoneHour}
                  compact
                  preview={preview}
                  onPressPreview={(section) => {
                    setActiveCode(section.code);
                    choose(section);
                  }}
                />
              </View>
              <ClashNotes pairs={pairs} exams={exams} />
              {noTimeNote}
            </Card>
          )}

          <View ref={coursesRef} collapsable={false} style={styles.dock}>
            <CourseDock
              groups={groups}
              chosen={chosen}
              clashCodes={clashCodes}
              activeCode={active?.code ?? null}
              onSelectCourse={(code) => {
                setActiveCode(code);
                setPreviewId(null);
              }}
              previewId={preview?.id ?? null}
              onPreview={(section) => {
                // Keep this course selected (the default would move on once it has a section).
                setActiveCode(section.code);
                setPreviewId((id) => (id === section.id ? null : section.id));
              }}
              onToggle={(section) => {
                setActiveCode(section.code);
                tapSection(section);
              }}
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.screen}>
      {body}
      {/* At the top, over the header, so it never covers the section cards. On an iPad it sits over
          the empty top of the timetable column only, clear of the title and the course panel's
          buttons (they stay tappable); when that strip is too narrow it goes to the bottom. */}
      {toast ? (
        wide ? (
          wideToastStart + WIDE_TOAST_MIN_W + 16 <= winW ? (
            <Toast toast={toast} onDismiss={dismissToast} inset={16} startInset={wideToastStart} position="top" />
          ) : (
            <Toast toast={toast} onDismiss={dismissToast} inset={Math.max(16, (winW - 560) / 2)} position="bottom" />
          )
        ) : (
          <Toast toast={toast} onDismiss={dismissToast} inset={16} position="top" />
        )
      ) : null}
      {details}
      <FeatureTour name="timetable" steps={wide ? TIMETABLE_WIDE_STEPS : undefined} />
    </View>
  );
}

/** Header width (iPad) from which the six named buttons fit beside the title. */
const BUTTONS_BESIDE_MIN_W = 840;
/** Width of one of those buttons, in a row of their own, from which its icon fits beside its name. */
const BUTTON_WITH_ICON_MIN_W = 120;

/** 3 → "مقررات", 1, 2, 11+ → "مقرر": the noun after a written number. */
const unit = (n: number, one: string, many: string) => (n >= 3 && n <= 10 ? many : one);

/**
 * Logo, title and the import / add / summary / export / delete actions (named buttons on iPad, one
 * "options" button on phones). The totals sit under the title as
 * small pills with bold numbers: easy to read, without taking height from the timetable.
 */
function TimetableHeader({
  courses,
  hours,
  clash,
  large = false,
  slim = false,
}: {
  courses: number;
  hours: number;
  clash: boolean;
  examOnly?: boolean;
  large?: boolean;
  /** Phone held sideways: one short row (title and totals side by side), smaller buttons. */
  slim?: boolean;
}) {
  const button = slim ? 34 : 40;
  const { clearTimetable } = useAppData();
  const [menuOpen, setMenuOpen] = useState(false);
  // iPad held upright leaves the header narrow: the named buttons then get their own row.
  const [headerW, setHeaderW] = useState(0);
  const buttonsBelow = large && headerW > 0 && headerW < BUTTONS_BESIDE_MIN_W;
  const actionsRef = useTourTarget(TOUR_TARGETS.ttActions);
  const actions: TimetableAction[] = [
    {
      key: 'import',
      icon: 'download',
      short: tr('استيراد', 'Import'),
      title: tr('استيراد من البوابة', 'Import from the portal'),
      subtitle: tr('المقررات المطروحة من MyQU', 'Offered courses from MyQU'),
      run: () => router.push('/import'),
    },
    {
      key: 'suggest',
      icon: 'sliders',
      short: tr('اقتراح', 'Suggest'),
      title: tr('اقترح لي جدولاً', 'Suggest a timetable'),
      subtitle: tr('أفضل الجداول بلا تعارض حسب تفضيلاتك', 'The best clash-free timetables for you'),
      // Only here (not on Home or More) while it is in beta.
      beta: true,
      run: () => router.push('/builder'),
    },
    {
      key: 'add',
      icon: 'plus',
      short: tr('إضافة', 'Add'),
      title: tr('إضافة مقرر يدوياً', 'Add a course by hand'),
      subtitle: tr('الرمز والاسم والمواعيد، بدون استيراد', 'Code, name and times, no import needed'),
      run: () => router.push('/add-course'),
    },
    {
      key: 'summary',
      icon: 'fileText',
      short: tr('ملخص', 'Summary'),
      title: tr('ملخص الجدول', 'Timetable summary'),
      subtitle: tr('المقررات وفترات الاختبارات', 'Courses and exam periods'),
      run: () => router.push('/summary'),
    },
    {
      key: 'export',
      icon: 'share',
      short: tr('تصدير', 'Export'),
      title: tr('تصدير الجدول', 'Export timetable'),
      subtitle: tr('صورة، PDF، Excel، تقويم', 'Image, PDF, Excel, calendar'),
      run: () => router.push('/export'),
    },
    {
      key: 'delete',
      icon: 'trash',
      short: tr('حذف', 'Delete'),
      title: tr('حذف الجدول', 'Delete timetable'),
      subtitle: courses
        ? tr('إزالة كل الشعب المختارة', 'Remove every section you picked')
        : tr('الجدول فارغ', 'The timetable is empty'),
      danger: true,
      disabled: courses === 0,
      run: () => confirmClearTimetable(clearTimetable),
    },
  ];
  return (
    <View
      style={[styles.header, { flexDirection: row }, large && { flexWrap: 'wrap', rowGap: 12 }]}
      onLayout={large ? (e) => setHeaderW(Math.round(e.nativeEvent.layout.width)) : undefined}>
      <Logo size={large ? 46 : slim ? 30 : 40} />
      <View style={slim ? { flexDirection: row, alignItems: 'center', gap: 8 } : { gap: 3, flexShrink: 1 }}>
        {/* Default line height and a little side room: a tighter box cuts off the dots under the
            final ي of «جدولي» on Android. */}
        <AppText weight="bold" size={large ? 24 : slim ? 18 : 20} style={{ paddingHorizontal: 2 }}>
          {tr('جدولي', 'My timetable')}
        </AppText>
        {/* Elsewhere the totals are tiles next to the timetable (StatTiles). */}
        {slim ? (
        <View style={[{ flexDirection: row, flexWrap: 'wrap', columnGap: 5, rowGap: 3, alignItems: 'center' }]}>
          <Total
            value={courses}
            unit={isEnglish() ? (courses === 1 ? 'course' : 'courses') : unit(courses, 'مقرر', 'مقررات')}
            a11y={courses ? coursesLabel(courses) : tr('لا مقررات', 'No courses')}
            large={large}
          />
          <Total value={hours} unit={isEnglish() ? (hours === 1 ? 'hour' : 'hours') : unit(hours, 'ساعة', 'ساعات')} a11y={hoursLabel(hours)} large={large} />
          <View
            style={[styles.clashPill, { flexDirection: row }, clash ? styles.clashOn : styles.clashOff]}
            accessible
            accessibilityLabel={clash ? tr('يوجد تعارض', 'Clash found') : tr('لا تعارض', 'No clash')}>
            <Icon
              name={clash ? 'alert' : 'check'}
              size={13}
              color={clash ? colors.clash : colors.success}
              strokeWidth={2.5}
            />
            {clash || large ? (
              <AppText size={11.5} weight="bold" color={clash ? colors.clash : colors.success}>
                {clash ? tr('تعارض', 'Clash') : tr('لا تعارض', 'No clash')}
              </AppText>
            ) : null}
          </View>
        </View>
        ) : null}
      </View>
      {large ? (
        // iPad: every action as a button with its name, beside the title.
        <View ref={actionsRef} collapsable={false} style={[{ flexDirection: row, gap: 8 }, buttonsBelow ? { width: '100%' } : pushToEnd]}>
          {actions.map((a) => (
            <View key={a.key} style={buttonsBelow ? { flex: 1 } : undefined}>
              <Button
                label={a.short}
                // Sharing a narrow row, the buttons keep their names and drop the icons (which would be squeezed).
                icon={buttonsBelow && headerW / actions.length < BUTTON_WITH_ICON_MIN_W ? undefined : a.icon}
                variant={a.key === 'import' ? 'primary' : a.danger ? 'danger' : 'outline'}
                disabled={a.disabled}
                onPress={a.run}
              />
              {a.beta ? (
                <View pointerEvents="none" style={[styles.betaCorner, fromEnd(-8)]}>
                  <BetaBadge size={10} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : (
        // Phone: one "options" button that opens a sheet listing the actions with a description.
        <Pressable
          ref={actionsRef}
          collapsable={false}
          onPress={() => {
            // As with the details sheet: closing the sheet must not focus the course search again.
            Keyboard.dismiss();
            setMenuOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={tr('خيارات الجدول', 'Timetable options')}
          hitSlop={4}
          style={({ pressed }) => [
            styles.optionsBtn,
            { flexDirection: row, height: button },
            pushToEnd,
            pressed && { opacity: 0.7 },
          ]}>
          <Icon name="more" size={18} color={colors.accentDark} strokeWidth={3} />
          <AppText size={slim ? 13 : 14} weight="bold" color={colors.accentDark}>
            {tr('خيارات', 'Options')}
          </AppText>
        </Pressable>
      )}
      {large ? null : <ActionsSheet visible={menuOpen} actions={actions} onClose={() => setMenuOpen(false)} />}
    </View>
  );
}

interface TimetableAction {
  key: 'import' | 'suggest' | 'add' | 'summary' | 'export' | 'delete';
  icon: IconName;
  /** Button text on iPad */
  short: string;
  /** Row title in the phone sheet */
  title: string;
  subtitle: string;
  danger?: boolean;
  disabled?: boolean;
  /** Shows the 'تجريبي' / 'Beta' tag */
  beta?: boolean;
  /** Opens an alert: run once the sheet has closed */
  delay?: boolean;
  run: () => void;
}

/** Asks before emptying the timetable; the imported courses stay, so sections can be picked again. */
function confirmClearTimetable(clear: () => void) {
  const title = tr('حذف الجدول؟', 'Delete the timetable?');
  const message = tr(
    'ستُزال كل الشعب التي اخترتها من جدولك. تبقى المقررات المستوردة ويمكنك اختيار الشعب من جديد.',
    'All the sections you picked will be removed from your timetable. The imported courses stay, so you can pick sections again.',
  );
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n${message}`)) clear();
    return;
  }
  appAlert(title, message, [
    { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
    { text: tr('حذف', 'Delete'), style: 'destructive', onPress: clear },
  ]);
}

/** Phone: the timetable actions in a sheet from the bottom, each with its name and what it does. */
function ActionsSheet({
  visible,
  actions,
  onClose,
}: {
  visible: boolean;
  actions: TimetableAction[];
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.sheetBackdrop, padSides(insets.left, insets.right)]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={tr('إغلاق', 'Close')}
        />
        <View style={[styles.sheet, shadow, { paddingBottom: Math.max(16, insets.bottom + 8) }]} accessibilityViewIsModal>
          <View style={styles.sheetGrab} />
          <View style={[{ flexDirection: row, alignItems: 'center', marginTop: 6 }]}>
            <AppText size={18} weight="bold" style={{ flex: 1 }} accessibilityRole="header">
              {tr('خيارات الجدول', 'Timetable options')}
            </AppText>
            <IconButton icon="x" label={tr('إغلاق', 'Close')} tone="muted" size={34} onPress={onClose} />
          </View>
          {actions.map((a, i) => (
            <Pressable
              key={a.key}
              disabled={a.disabled}
              onPress={() => {
                onClose();
                // Deleting asks first; an alert can't open while the sheet is still closing (iOS).
                if (a.key === 'delete' || a.delay) setTimeout(a.run, 350);
                else a.run();
              }}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!a.disabled }}
              accessibilityHint={a.subtitle}
              style={({ pressed }) => [
                styles.sheetRow,
                { flexDirection: row },
                i > 0 && styles.sheetDivider,
                a.disabled && { opacity: 0.45 },
                pressed && { opacity: 0.6 },
              ]}>
              <View style={[styles.sheetIcon, a.danger && { backgroundColor: colors.dangerSoft }]}>
                <Icon name={a.icon} size={21} color={a.danger ? colors.danger : colors.accentDark} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
                  <AppText size={15.5} weight="bold" color={a.danger ? colors.danger : colors.text} style={{ flexShrink: 1 }}>
                    {a.title}
                  </AppText>
                  {a.beta ? <BetaBadge size={11} /> : null}
                </View>
                <AppText size={12.5} color={colors.muted}>
                  {a.subtitle}
                </AppText>
              </View>
              {a.danger ? null : <Icon name="forward" size={16} color={colors.faint} />}
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  );
}

/**
 * The timetable totals as three tiles: courses, credit hours and whether anything clashes.
 * Phone: small tiles (number over its word) between the header and the timetable.
 * iPad (`wide`): the first row inside the timetable card, icon, number and word in one line.
 */
function StatTiles({
  courses,
  hours,
  clash,
  examOnly = false,
  wide = false,
}: {
  courses: number;
  hours: number;
  clash: boolean;
  /** Only final exams share a period (no class times overlap) */
  examOnly?: boolean;
  wide?: boolean;
}) {
  const totalsRef = useTourTarget(TOUR_TARGETS.ttTotals);
  const items: { key: string; icon: IconName; value: string; word: string; a11y: string; fg: string; tint: string; ok?: boolean }[] = [
    {
      key: 'courses',
      icon: 'book',
      value: String(courses),
      word: isEnglish() ? (courses === 1 ? 'course' : 'courses') : unit(courses, 'مقرر', 'مقررات'),
      a11y: courses ? coursesLabel(courses) : tr('لا مقررات', 'No courses'),
      fg: colors.accentDark,
      tint: colors.accentTint,
    },
    {
      key: 'hours',
      icon: 'clock',
      value: String(hours),
      word: isEnglish() ? (hours === 1 ? 'hour' : 'hours') : unit(hours, 'ساعة', 'ساعات'),
      a11y: hoursLabel(hours),
      fg: colors.accentDark,
      tint: colors.accentTint,
    },
    {
      key: 'clash',
      icon: clash ? 'alert' : 'check',
      value: !clash ? tr('لا', 'No') : examOnly ? tr('تعارض', 'Exam') : tr('يوجد', 'Clash'),
      word: !clash ? tr('تعارض', 'clash') : examOnly ? tr('اختبار', 'clash') : tr('تعارض', 'found'),
      a11y: !clash
        ? tr('لا تعارض', 'No clash')
        : examOnly
          ? tr('تعارض في فترة الاختبار', 'Exam period clash')
          : tr('يوجد تعارض', 'Clash found'),
      fg: clash ? colors.clash : colors.success,
      tint: clash ? colors.clashSoft : colors.successSoft,
      ok: true,
    },
  ];

  if (wide) {
    return (
      <View ref={totalsRef} collapsable={false} style={[styles.tilesWide, { flexDirection: row }]}>
        {items.map((it) => (
          <View
            key={it.key}
            accessible
            accessibilityLabel={it.a11y}
            style={[styles.tileWide, { flexDirection: row }, it.ok && { backgroundColor: it.tint }]}>
            <View style={[styles.tileIcon, { backgroundColor: it.ok ? colors.surface : it.tint }]}>
              <Icon name={it.icon} size={17} color={it.fg} strokeWidth={2.2} />
            </View>
            <AppText size={20} weight="bold" color={it.fg} style={{ lineHeight: 26 }}>
              {it.value}
            </AppText>
            <AppText size={13.5} weight="semibold" color={colors.muted}>
              {it.word}
            </AppText>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View ref={totalsRef} collapsable={false} style={[styles.tiles, { flexDirection: row }]}>
      {items.map((it) => (
        <View
          key={it.key}
          accessible
          accessibilityLabel={it.a11y}
          style={[styles.tile, it.ok && { backgroundColor: it.tint }]}>
          <View style={{ flexDirection: row, alignItems: 'center', gap: 5 }}>
            <Icon name={it.icon} size={14} color={it.fg} strokeWidth={2.2} />
            <AppText size={17} weight="bold" color={it.fg} style={{ lineHeight: 22 }}>
              {it.value}
            </AppText>
          </View>
          <AppText size={11.5} weight="semibold" color={colors.muted}>
            {it.word}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** A small pill: bold number, then its unit ("3 مقررات"). */
function Total({ value, unit, a11y, large }: { value: number; unit: string; a11y: string; large: boolean }) {
  return (
    <View style={[styles.total, { flexDirection: row }]} accessible accessibilityLabel={a11y}>
      <AppText size={large ? 16 : 14.5} weight="bold" color={colors.accentDark} style={{ lineHeight: large ? 20 : 18 }}>
        {value}
      </AppText>
      <AppText
        size={large ? 12.5 : 11.5}
        weight="semibold"
        color={colors.muted}
        style={{ lineHeight: large ? 18 : 16 }}>
        {unit}
      </AppText>
    </View>
  );
}

/** No courses yet: an empty timetable with the ways to add courses. */
function EmptyTimetable({ wide, tablet, panelW }: { wide: boolean; tablet: boolean; panelW: number }) {
  const [grid, setGrid] = useState({ w: 0, h: 0 });

  const importButton = (
    <Button label={tr('استيراد من البوابة', 'Import from the portal')} icon="download" onPress={() => router.push('/import')} />
  );
  const addButton = (
    <Button
      label={tr('إضافة مقرر يدوياً', 'Add a course by hand')}
      icon="plus"
      variant="outline"
      onPress={() => router.push('/add-course')}
    />
  );
  // The third way to start: watch how importing works (this device's videos, in a sheet).
  const [videoOpen, setVideoOpen] = useState(false);
  const videoButton = (
    <Button label={tr('شاهد مقطع الشرح', 'Watch the how-to video')} icon="play" variant="soft" onPress={() => setVideoOpen(true)} />
  );
  const videoSheet = <VideoSheet videos={videosFor(deviceKind())} visible={videoOpen} onClose={() => setVideoOpen(false)} />;
  const message = (
    <>
      <View style={styles.emptyIcon}>
        <Icon name="calendarPlus" size={28} color={colors.accent} />
      </View>
      <AppText weight="bold" size={17} align="center" style={{ marginTop: 8 }}>
        {tr('جدولك فارغ', 'Your timetable is empty')}
      </AppText>
      <AppText size={13} color={colors.muted} align="center">
        {tr('استورد المقررات من البوابة أو أضفها يدوياً لتبدأ', 'Import your courses from the portal, or add them by hand, to start')}
      </AppText>
    </>
  );

  if (wide) {
    // iPad (and a phone held sideways): the split of a filled timetable. The ways to add courses sit
    // where the course list will be, and the timetable gets the rest of the screen at full height,
    // instead of the phone's column stretched across the iPad (the grid was a thin strip).
    const { from, to } = gridHours([]);
    const hour = grid.h ? clamp(Math.floor((grid.h - WIDE_GRID_HEAD) / Math.max(1, to - from)), MIN_HOUR, WIDE_MAX_HOUR) : 40;
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
        <View style={[styles.wide, { flexDirection: row }, !tablet && styles.wideShort]}>
          <View
            style={[styles.widePanel, shadow, { width: panelW }, !tablet && { paddingTop: 10, paddingHorizontal: 12 }]}>
            <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
              <View>
                <AppText weight="bold" size={16}>
                  {tr('المقررات المطروحة', 'Offered courses')}
                </AppText>
                <AppText size={12} color={colors.muted}>
                  {tr('لا توجد مقررات بعد', 'No courses yet')}
                </AppText>
              </View>
              {importButton}
              {addButton}
              {videoButton}
              <View style={styles.stepsBox}>
                <ImportSteps />
              </View>
            </ScrollView>
          </View>
          <View style={[styles.wideMain, !tablet && { gap: 8 }]}>
            <View style={[styles.header, { flexDirection: row }]}>
              <Logo size={tablet ? 46 : 30} />
              {/* A little side room: a tighter box cuts off the dots under the final ي on Android. */}
              <AppText weight="bold" size={tablet ? 24 : 18} style={{ paddingHorizontal: 2 }}>
                {tr('جدولي', 'My timetable')}
              </AppText>
            </View>
            <Card style={[styles.wideCard, !tablet && { padding: 10 }]}>
              <View
                style={{ flex: 1, overflow: 'hidden' }}
                onLayout={(e) => {
                  const { width, height } = e.nativeEvent.layout;
                  setGrid({ w: Math.round(width), h: Math.round(height) });
                }}>
                <WeekGrid chosen={[]} hourHeight={hour} compact={hour < 34} large={grid.w >= LARGE_GRID_W} />
                <View style={[styles.emptyCenter, { top: WIDE_GRID_HEAD }]} pointerEvents="none">
                  <View style={styles.emptyBubble}>{message}</View>
                </View>
              </View>
            </Card>
          </View>
        </View>
        {videoSheet}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <View style={[styles.top, { gap: 12 }]}>
        <View style={[styles.header, { flexDirection: row }]}>
          <Logo size={38} />
          <View>
            <AppText weight="bold" size={21}>
              {tr('جدولي', 'My timetable')}
            </AppText>
            <AppText size={12} color={colors.muted}>
              {tr('لا توجد مقررات بعد', 'No courses yet')}
            </AppText>
          </View>
        </View>
        <Card style={styles.gridCard}>
          <WeekGrid chosen={[]} hourHeight={24} />
          <View style={styles.emptyOverlay} pointerEvents="none">
            {message}
          </View>
        </Card>
        {importButton}
        {addButton}
        {videoButton}
        <Card>
          <ImportSteps />
        </Card>
      </View>
      {videoSheet}
    </SafeAreaView>
  );
}

/** "How does importing work?" and its three numbered steps. */
function ImportSteps() {
  return (
    <>
      <AppText weight="bold" size={15} style={{ marginBottom: 8 }}>
        {tr('كيف يعمل الاستيراد؟', 'How does importing work?')}
      </AppText>
      {[
        tr('سجّل دخولك في MyQU من داخل التطبيق.', 'Sign in to MyQU inside the app.'),
        tr('افتح صفحة «المقررات المطروحة وفق الخطة».', 'Open the “Offered courses by plan” page.'),
        tr('اضغط «استخراج المقررات» ثم اختر شعبك.', 'Tap “Extract courses”, then pick your sections.'),
      ].map((text, i) => (
        <View key={i} style={{ flexDirection: row, gap: 10, alignItems: 'flex-start', marginTop: i ? 8 : 0 }}>
          <View style={styles.stepNum}>
            <AppText size={12} weight="bold" color="#FFFFFF" align="center">
              {i + 1}
            </AppText>
          </View>
          <AppText size={13} color="#3D4A5C" style={{ flex: 1 }}>
            {text}
          </AppText>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: 14, paddingTop: 8 },
  header: { alignItems: 'center', gap: 10 },
  total: {
    alignItems: 'baseline',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: colors.surface,
  },
  clashPill: {
    alignItems: 'center',
    gap: 3,
    height: 22,
    minWidth: 22,
    paddingHorizontal: 5,
    borderRadius: 999,
    justifyContent: 'center',
  },
  clashOn: { backgroundColor: colors.clashSoft },
  clashOff: { backgroundColor: colors.successSoft },
  gridCard: { marginTop: 12, padding: 10 },
  phoneCard: { flex: 1, marginHorizontal: 14, marginTop: 8, padding: 8 },
  dock: { paddingTop: 8, paddingBottom: 8 },
  wide: { flex: 1, gap: 16, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  /** Phone held sideways: less space around, so the timetable keeps its height. */
  wideShort: { gap: 10, paddingTop: 4, paddingBottom: 6 },
  widePanel: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingTop: 16,
    overflow: 'hidden',
  },
  wideMain: { flex: 1, gap: 12 },
  tiles: { gap: 8, marginTop: 10 },
  tile: { flex: 1, alignItems: 'center', gap: 1, paddingVertical: 8, borderRadius: 14, backgroundColor: colors.surface },
  tilesWide: {
    gap: 10,
    paddingBottom: 12,
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  tileWide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.bg,
  },
  tileIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  optionsBtn: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.35)' },
  sheet: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
  },
  sheetGrab: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: '#CBD5E1', marginTop: 10 },
  sheetRow: { alignItems: 'center', gap: 13, paddingVertical: 12 },
  betaCorner: { position: 'absolute', top: -9 },
  sheetDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  sheetIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: colors.accentTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wideCard: { flex: 1, padding: 14 },
  noTime: {
    marginTop: 8,
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
  },
  emptyOverlay: {
    position: 'absolute',
    top: 40,
    left: 14,
    right: 40,
    bottom: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** iPad: the empty message centred over the timetable's hours. */
  emptyCenter: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 16 },
  emptyBubble: {
    alignItems: 'center',
    maxWidth: 380,
    paddingHorizontal: 24,
    paddingVertical: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  /** The import steps inside the white iPad panel, set apart from it. */
  stepsBox: { padding: 14, borderRadius: 16, backgroundColor: colors.bg },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: colors.accentSoft,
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
});
