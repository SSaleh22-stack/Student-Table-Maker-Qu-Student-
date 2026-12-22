import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useRef, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { shareText, type ShareAnchor } from '../../../modules/text-share';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Icon, type IconName } from '@/components/Icon';
import { Logo } from '@/components/Logo';
import { SafeAreaView } from '@/components/SafeAreaView';
import { AppSwitch, Button, ScreenHeader } from '@/components/ui';
import { resetAppTours } from '@/lib/appTours';
import { arabicDate } from '@/lib/export/dates';
import { blackboardEnabled, lectureAlertEnabled } from '@/lib/features';
import { tr } from '@/lib/i18n';
import { useIsTablet } from '@/lib/layout';
import { ensureReminderPermission } from '@/lib/reminders';
import { row } from '@/lib/rtl';
import { formatTime } from '@/lib/tasks';
import { colors } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { notebookSupported } from '@/notebook/flags';
import { getNotebooksStore } from '@/notebook/store/hooks';
import { resetTours } from '@/notebook/tours/tourState';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';
import { useTasks } from '@/store/Tasks';

const SITE_URL = 'https://qustudent.net';
const PRIVACY_URL = `${SITE_URL}/privacy.html`;
const APP_STORE_URL = 'https://apps.apple.com/app/id6835769939';
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=net.qustudent.app';

/** What "Share the app" sends: both store links, so it works whatever phone the friend has. */
const shareMessage = () =>
  [
    `QU Student — ${tr('ابنِ جدولك الدراسي في دقائق', 'Build your class timetable in minutes')}`,
    '',
    `${tr('آيفون وآيباد', 'iPhone & iPad')}: ${APP_STORE_URL}`,
    `${tr('أندرويد', 'Android')}: ${PLAY_STORE_URL}`,
  ].join('\n');

/** "آخر استيراد: 27 نوفمبر 2026، 5:34 ص", with Western digits like every other date in the app. */
const formatDate = (iso?: string) => {
  if (!iso) return tr('لم تستورد بعد', 'Not imported yet');
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return tr('آخر استيراد: —', 'Last import: —');
  // A no-break space keeps «ص»/«م» with the time: it used to wrap onto a line of its own.
  const time = formatTime(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`).replace(/ (ص|م|AM|PM)$/, '\u00A0$1');
  return tr(`آخر استيراد: ${arabicDate(d)}، ${time}`, `Last import: ${arabicDate(d)}, ${time}`);
};

export default function MoreScreen() {
  const { importedAt, clearAll, settings, setSettings } = useAppData();
  const { tasks, deleteTasks } = useTasks();
  const tablet = useIsTablet();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const portalRef = useTourTarget(TOUR_TARGETS.morePortal);
  const toolsRef = useTourTarget(TOUR_TARGETS.moreTools);
  const settingsRef = useTourTarget(TOUR_TARGETS.moreSettings);

  /**
   * «إعادة جولات التعريف»: every tour (the app's and the notebook's) shows again the next time its
   * screen opens. This screen's own starts at once, from the top, which also shows that it worked.
   */
  const replayTours = () => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    resetAppTours();
    resetTours();
  };

  /**
   * Turning a lecture notification on (the after-lecture question, the before-lecture alert) needs
   * notifications; without them it stays off.
   */
  const setLectureNotification = async (key: 'lectureFollowUp' | 'lectureAlert', on: boolean) => {
    if (!on) {
      setSettings({ [key]: false });
      return;
    }
    if (await ensureReminderPermission()) {
      setSettings({ [key]: true });
      return;
    }
    appAlert(
      tr('الإشعارات غير مسموحة', 'Notifications are off'),
      tr(
        'اسمح لـ QU Student بإرسال الإشعارات من إعدادات الجهاز، ثم فعّل هذا الخيار مرة أخرى.',
        'Allow QU Student to send notifications in the device settings, then turn this on again.',
      ),
      // Named buttons: without them iOS shows its own English "OK".
      [
        { text: tr('حسناً', 'OK'), style: 'cancel' },
        { text: tr('الإعدادات', 'Settings'), onPress: () => void Linking.openSettings() },
      ],
    );
  };

  const confirmClear = () => {
    // Says it worked: before, the dialog closed and nothing on this screen changed.
    const doneTimetable = tr('حُذف جدولك ودرجاتك وغيابك.', 'Your timetable, grades and absences were deleted.');
    const doneAll = notebookSupported
      ? tr(
          'حُذف جدولك ودرجاتك وغيابك ومهامك، وانتقلت مذكراتك إلى «المحذوفة مؤخراً».',
          'Your timetable, grades, absences and tasks were deleted, and your notebooks moved to Recently deleted.',
        )
      : tr('حُذف جدولك ودرجاتك وغيابك ومهامك.', 'Your timetable, grades, absences and tasks were deleted.');
    const notice = (text: string) => {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined') window.alert(text);
      } else {
        appAlert(tr('حُذفت البيانات', 'Data deleted'), text, [{ text: tr('حسناً', 'OK') }]);
      }
    };
    const clearTimetable = () => {
      clearAll();
      notice(doneTimetable);
    };
    // «حذف كل شيء» also deletes the tasks (with their reminders) and moves every notebook to
    // Recently deleted, where it can still be brought back for 30 days. The name «حذف كل البيانات»
    // used to promise this while keeping both.
    const clearEverything = () => {
      clearAll();
      deleteTasks(tasks.map((t) => t.id));
      const nb = notebookSupported ? getNotebooksStore() : null;
      if (nb) {
        for (const e of nb.entries) if (!e.deletedAt) void nb.trashNotebook(e.id);
      }
      notice(doneAll);
    };
    if (Platform.OS === 'web') {
      // Alert buttons aren't supported on web: the timetable only, as before.
      if (
        typeof window !== 'undefined' &&
        window.confirm(
          tr(
            'حذف بيانات الجدول؟ سيُحذف جدولك ودرجاتك وغيابك من هذا الجهاز. تبقى مهامك.',
            'Delete timetable data? Your timetable, grades and absences will be removed from this device. Your tasks are kept.',
          ),
        )
      )
        clearTimetable();
      return;
    }
    const whatAll = notebookSupported
      ? tr('«حذف كل شيء» يحذف أيضاً مهامك وتذكيراتها، وينقل مذكراتك إلى «المحذوفة مؤخراً».', '“Delete everything” also deletes your tasks and their reminders, and moves your notebooks to Recently deleted.')
      : tr('«حذف كل شيء» يحذف أيضاً مهامك وتذكيراتها.', '“Delete everything” also deletes your tasks and their reminders.');
    appAlert(
      tr('حذف البيانات؟', 'Delete data?'),
      `${tr('«حذف الجدول والدرجات» يحذف جدولك ودرجاتك وغيابك من هذا الجهاز.', '“Delete timetable and grades” removes your timetable, grades and absences from this device.')}\n${whatAll}`,
      [
        { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
        { text: tr('حذف الجدول والدرجات', 'Delete timetable and grades'), style: 'destructive', onPress: clearTimetable },
        {
          text: tr('حذف كل شيء', 'Delete everything'),
          style: 'destructive',
          // A second, explicit step: tasks can't be brought back.
          onPress: () =>
            appAlert(
              tr('حذف كل شيء؟', 'Delete everything?'),
              tr('لا يمكن استعادة المهام بعد حذفها.', 'Deleted tasks can’t be brought back.'),
              [
                { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
                { text: tr('حذف كل شيء', 'Delete everything'), style: 'destructive', onPress: clearEverything },
              ],
            ),
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <ScrollView ref={scrollRef} contentContainerStyle={styles.content}>
        <ScreenHeader title={tr('المزيد', 'More')} />

        <View ref={portalRef} collapsable={false} style={[styles.card, { flexDirection: row, alignItems: 'center', gap: 12, padding: 12 }]}>
          <Logo size={44} />
          <View style={{ flex: 1 }}>
            <AppText weight="bold" size={15}>
              {tr('بيانات البوابة', 'Portal data')}
            </AppText>
            <AppText size={12} color={colors.muted}>
              {formatDate(importedAt)}
            </AppText>
          </View>
          <Button label={tr('تحديث', 'Refresh')} icon="refresh" variant="soft" size="sm" onPress={() => router.push('/import')} />
        </View>

        <Group title={tr('أدوات', 'Tools')} tourRef={toolsRef}>
          {!blackboardEnabled() ? null : (
            <Item
              icon="university"
              title={tr('ربط Blackboard', 'Connect Blackboard')}
              subtitle={tr('أضف الواجبات والاختبارات إلى مهامك تلقائيًا', 'Add homework and tests to your tasks on their own')}
              onPress={() => router.push('/blackboard')}
            />
          )}
          <Item
            icon="fileText"
            title={tr('ملخص الجدول', 'Timetable summary')}
            subtitle={tr('المقررات وفترات الاختبارات', 'Courses and exam periods')}
            onPress={() => router.push('/summary')}
          />
          <Item
            icon="calendarDays"
            title={tr('التقويم الأكاديمي', 'Academic calendar')}
            subtitle={tr('مواعيد الفصل والإجازات والاختبارات', 'Term dates, holidays and exams')}
            onPress={() => router.push('/calendar')}
          />
          <Item
            icon="share"
            title={tr('تصدير الجدول', 'Export timetable')}
            subtitle={tr('صورة، PDF، Excel، تقويم', 'Image, PDF, Excel, calendar')}
            onPress={() => router.push('/export')}
          />
          <Item
            icon="calculator"
            title={tr('حاسبة المعدل', 'GPA calculator')}
            subtitle={tr('معدلك الفصلي والتراكمي', 'Your term and cumulative GPA')}
            onPress={() => router.push('/gpa')}
          />
          <Item
            icon="userMinus"
            title={tr('حاسبة الغياب', 'Absence calculator')}
            subtitle={tr('نسبة غيابك قبل الحرمان', 'Your absence before the limit')}
            onPress={() => router.push('/absence')}
          />
          <Item
            icon="clipboardCheck"
            title={tr('تقييم المقررات', 'Course evaluations')}
            subtitle={tr('املأ استبيانات تقييم المقررات بضغطة', 'Fill in course evaluation surveys in one tap')}
            onPress={() => router.push('/reviews')}
          />
        </Group>

        {/* The next class card is only on the phone home screen (the iPad one has none), and the
            after-lecture notification needs the phone apps (no notifications on web). */}
        <Group title={tr('الإعدادات', 'Settings')} tourRef={settingsRef}>
          {tablet ? null : (
            <ToggleItem
              icon="sun"
              title={tr('بطاقة المحاضرة القادمة', 'Next class card')}
              subtitle={tr('تظهر في أعلى الصفحة الرئيسية', 'Shows at the top of the home screen')}
              value={settings.showTodayCard}
              onChange={(on) => setSettings({ showTodayCard: on })}
            />
          )}
          <ToggleItem
            icon="hourglass"
            title={tr('الوقت المتبقي للمهام', 'Time left on tasks')}
            subtitle={tr('يظهر بجانب كل مهمة: يومين، 3 ساعات', 'Shows next to every task: 2 days, 3 hours')}
            value={settings.taskRemaining}
            onChange={(on) => setSettings({ taskRemaining: on })}
          />
          {Platform.OS === 'web' ? null : (
            <ToggleItem
              icon="bell"
              title={tr('اسألني بعد كل محاضرة', 'Ask me after every lecture')}
              subtitle={tr(
                'إشعار عند نهاية المحاضرة: هل هناك ما تضيفه إلى مهامك؟ لا يصل في الإجازات.',
                'A notification when a lecture ends: anything to add to your tasks? Not on holidays.',
              )}
              value={settings.lectureFollowUp}
              onChange={(on) => void setLectureNotification('lectureFollowUp', on)}
            />
          )}
          {!lectureAlertEnabled() ? null : (
            <ToggleItem
              icon="clock"
              title={tr('نبّهني قبل كل محاضرة', 'Alert me before every lecture')}
              subtitle={tr(
                'قبلها بـ15 دقيقة، مع القاعة وزر الملاحة. يظهر في السيارة أيضاً. لا يصل في الإجازات.',
                '15 minutes before, with the room and a Navigate button. Shows in the car too. Not on holidays.',
              )}
              value={settings.lectureAlert}
              onChange={(on) => void setLectureNotification('lectureAlert', on)}
            />
          )}
        </Group>

        <Group title={tr('المساعدة', 'Help')}>
          <Item
            icon="play"
            title={tr('مقاطع شرح الاستخدام', 'How-to videos')}
            subtitle={tr('شاهد طريقة الاستخدام', 'See how to use the app')}
            onPress={() => router.push('/tutorials')} />
          <Item
            icon="help"
            title={tr('إعادة جولات التعريف', 'Show the tours again')}
            subtitle={tr('تظهر جولة كل شاشة مرة أخرى عند فتحها', 'Each screen’s tour shows again when you open it')}
            onPress={replayTours}
          />
          <Item
            icon="message"
            title={tr('أرسل مشكلة أو اقتراح', 'Report a problem or suggest')}
            subtitle={tr('تصلنا رسالتك مباشرة من داخل التطبيق', 'Reaches us directly from inside the app')}
            onPress={() => router.push('/feedback')}
          />
          <Item
            icon="mail"
            title={tr('تواصل معنا', 'Contact us')}
            subtitle={tr('واتساب، تيليجرام، إكس، البريد الإلكتروني', 'WhatsApp, Telegram, X, email')}
            onPress={() => router.push('/contact')}
          />
          <Item
            icon="share"
            title={tr('شارك التطبيق مع زملائك', 'Share the app with classmates')}
            subtitle={tr('أرسل رابط التطبيق في واتساب أو تيليجرام', 'Send the app link on WhatsApp or Telegram')}
            onPress={() => shareText(shareMessage()).catch(() => {})}
            onPressAt={(anchor) => shareText(shareMessage(), anchor).catch(() => {})}
          />
          <Item
            icon="lock"
            title={tr('سياسة الخصوصية', 'Privacy policy')}
            subtitle={tr('بياناتك تبقى على جهازك', 'Your data stays on your device')}
            onPress={() => WebBrowser.openBrowserAsync(PRIVACY_URL).catch(() => {})}
          />
        </Group>

        <Group title={tr('البيانات', 'Data')}>
          <Item icon="trash" title={tr('حذف كل البيانات', 'Delete all data')} danger onPress={confirmClear} />
        </Group>

        <AppText size={12} color={colors.faint} align="center">
          QU Student · v{Constants.expoConfig?.version ?? '1.0.0'}
        </AppText>
      </ScrollView>
      <FeatureTour name="more" />
    </SafeAreaView>
  );
}

/**
 * A titled group of rows. tourRef marks its title for the More tab's tour: the whole group can run
 * under the tab bar, which the spotlight would then light up too.
 */
function Group({ title, children, tourRef }: { title: string; children: ReactNode; tourRef?: Ref<ComponentRef<typeof View>> }) {
  return (
    <View style={{ gap: 6 }}>
      <View ref={tourRef} collapsable={tourRef ? false : undefined}>
        <AppText size={12.5} weight="semibold" color={colors.muted} style={{ paddingHorizontal: 6 }}>
          {title}
        </AppText>
      </View>
      <View style={[styles.card, { overflow: 'hidden' }]}>{children}</View>
    </View>
  );
}

/** A settings row with an on/off switch; tapping anywhere on the row flips it. */
function ToggleItem({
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
      style={({ pressed }) => [
        styles.item,
        { flexDirection: row },
        pressed && { backgroundColor: colors.surfaceMuted },
      ]}>
      <View style={styles.itemIcon}>
        <Icon name={icon} size={18} color={colors.accent} />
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

function Item({
  icon,
  title,
  subtitle,
  onPress,
  onPressAt,
  danger,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
  /** iOS: called instead of onPress with the row's frame, for a share popover that points at it. */
  onPressAt?: (anchor: ShareAnchor) => void;
  danger?: boolean;
}) {
  const ref = useRef<ComponentRef<typeof Pressable>>(null);
  const press = () => {
    const node = ref.current;
    if (!onPressAt || Platform.OS !== 'ios' || !node) return onPress();
    node.measureInWindow((x, y, width, height) => onPressAt({ x, y, width, height }));
  };
  return (
    <Pressable
      ref={ref}
      onPress={press}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.item,
        { flexDirection: row },
        pressed && { backgroundColor: colors.surfaceMuted },
      ]}>
      <View style={[styles.itemIcon, danger && { backgroundColor: colors.dangerSoft }]}>
        <Icon name={icon} size={18} color={danger ? colors.danger : colors.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText size={14} weight="semibold" color={danger ? colors.danger : colors.text}>
          {title}
        </AppText>
        {subtitle ? (
          <AppText size={12} color={colors.muted}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {!danger ? <Icon name="forward" size={16} color="#8A94A3" /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  card: { backgroundColor: colors.surface, borderRadius: 20 },
  item: { alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  itemIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
