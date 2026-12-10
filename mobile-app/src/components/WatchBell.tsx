/**
 * The section watch on the course lists (lib/sectionWatch.ts):
 * - WatchBell: on every course. Opens a sheet where the student picks what to hear about: a section
 *   opened, closed, was added or removed, or its time or instructor changed.
 * - SectionBell: on a closed section (and on any section already watched), for that section alone:
 *   it opens, closes, or is removed.
 * - WatchStatusLine: under the list while something is watched — when the page was last read, or that
 *   the portal wants the student to sign in again (with a button for it).
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { AppSwitch, Button } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { activityLabel } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { ensureReminderPermission } from '@/lib/reminders';
import { row } from '@/lib/rtl';
import { requestCheck, useWatchStatus } from '@/lib/sectionAlerts';
import {
  COURSE_EVENTS,
  DEFAULT_EVENTS,
  MAX_WATCHED,
  sameTarget,
  SECTION_EVENTS,
  WATCH_INTERVAL_MS,
  watchKey,
  type Watch,
  type WatchEvent,
} from '@/lib/sectionWatch';
import {
  askServerConsent,
  connectServerWatch,
  consentAsked,
  serverWatchAvailable,
  serverWatchSupported,
  useServerStatus,
} from '@/lib/serverWatch';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { useAppData } from '@/store/AppData';

/** The bell on a course: any of its sections. */
export function WatchBell({ code, name, size = 30 }: { code: string; name?: string; size?: number }) {
  return (
    <Bell
      target={{ code }}
      size={size}
      choices={COURSE_EVENTS}
      title={tr(`تنبيهات ${displayCode(code)}`, `${displayCode(code)} alerts`)}
      subtitle={name ?? null}
      label={tr(`تنبيهات الشعب في ${displayCode(code)}`, `Section alerts for ${displayCode(code)}`)}
    />
  );
}

/** The bell on one section: shown on a closed section, or one already watched. */
export function SectionBell({ section, size = 22 }: { section: Course; size?: number }) {
  const activity = activityLabel(section);
  return (
    <Bell
      target={{ code: section.code, section: watchKey(section) }}
      size={size}
      choices={SECTION_EVENTS}
      onlyWhenOn={section.status !== 'closed'}
      title={tr(`تنبيهات الشعبة ${section.section}`, `Section ${section.section} alerts`)}
      subtitle={[displayCode(section.code), activity, section.instructor].filter(Boolean).join(' · ')}
      label={tr(`تنبيهات الشعبة ${section.section}`, `Alerts for section ${section.section}`)}
    />
  );
}

/** How each choice reads, for a course and for one section. */
const CHOICE_LABELS: Record<WatchEvent, { course: () => string; section: () => string }> = {
  opened: { course: () => tr('فتح شعبة مغلقة', 'A closed section opens'), section: () => tr('تُفتح الشعبة', 'It opens') },
  closed: { course: () => tr('إغلاق شعبة مفتوحة', 'An open section closes'), section: () => tr('تُغلق الشعبة', 'It closes') },
  added: { course: () => tr('إضافة شعبة جديدة', 'A new section is added'), section: () => '' },
  removed: { course: () => tr('حذف شعبة', 'A section is removed'), section: () => tr('تُحذف الشعبة', "It's removed") },
  changed: { course: () => tr('تغيّر موعد شعبة أو مدرّسها', "A section's time or instructor changes"), section: () => '' },
};

function Bell({
  target,
  size,
  choices,
  title,
  subtitle,
  label,
  onlyWhenOn = false,
}: {
  target: { code: string; section?: string };
  size: number;
  choices: readonly WatchEvent[];
  title: string;
  subtitle: string | null;
  label: string;
  /** Hidden unless already watched */
  onlyWhenOn?: boolean;
}) {
  const { watches, setWatch } = useAppData();
  const watch = watches.find((w) => sameTarget(w, target));
  const on = !!watch;
  const status = useWatchStatus();
  const [sheet, setSheet] = useState(false);
  // The website preview has no watcher (no portal page, no notifications).
  if (Platform.OS === 'web' || (onlyWhenOn && !on)) return null;
  const paused = on && status.state === 'signedOut';

  const press = () => {
    // Paused (the portal signed the student out): signing in is what they most likely want.
    if (paused) {
      appAlert(
        tr('توقفت متابعة الشعب', 'Section watch paused'),
        tr(
          'انتهت جلستك في بوابة الطالب. سجّل دخولك مرة أخرى لنواصل متابعة الشعب.',
          'Your student portal session ended. Sign in again so we can keep watching your sections.',
        ),
        [
          { text: tr('إيقاف المتابعة', 'Stop watching'), style: 'destructive', onPress: () => setWatch(target, []) },
          { text: tr('تسجيل الدخول', 'Sign in'), onPress: () => router.push('/import') },
        ],
      );
      return;
    }
    setSheet(true);
  };

  const save = async (events: WatchEvent[]) => {
    setSheet(false);
    if (on || events.length === 0) {
      setWatch(target, events);
      return;
    }
    if (watches.length >= MAX_WATCHED) {
      appAlert(
        tr('وصلت إلى الحد', 'Limit reached'),
        tr(`يمكنك متابعة ${MAX_WATCHED} مقرراً أو شعبة في الوقت نفسه.`, `You can watch up to ${MAX_WATCHED} courses or sections at a time.`),
        [{ text: tr('حسناً', 'OK') }],
      );
      return;
    }
    if (!(await ensureReminderPermission())) {
      appAlert(
        tr('الإشعارات غير مسموحة', 'Notifications are off'),
        tr(
          'اسمح لـ QU Student بإرسال الإشعارات من إعدادات الجهاز، ثم اضغط الجرس مرة أخرى.',
          'Allow QU Student to send notifications in the device settings, then tap the bell again.',
        ),
        [
          { text: tr('حسناً', 'OK'), style: 'cancel' },
          { text: tr('الإعدادات', 'Settings'), onPress: () => void Linking.openSettings() },
        ],
      );
      return;
    }
    if (!setWatch(target, events)) return;
    // The first watch: offer to keep watching while the app is closed (only where the server serves this phone).
    if (serverWatchSupported() && !(await consentAsked()) && (await serverWatchAvailable())) await askServerConsent();
    requestCheck();
  };

  return (
    <>
      <Pressable
        onPress={press}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        accessibilityLabel={label}
        style={({ pressed }) => [
          styles.bell,
          { width: size, height: size, borderRadius: size / 2 },
          on ? (paused ? styles.bellPaused : styles.bellOn) : styles.bellOff,
          pressed && { opacity: 0.7 },
        ]}>
        <Icon name="bell" size={Math.round(size * 0.53)} color={on ? (paused ? colors.clash : colors.accent) : colors.muted} strokeWidth={on ? 2.4 : 2} />
      </Pressable>
      <PickerSheet visible={sheet} title={title} onClose={() => setSheet(false)}>
        <WatchChoices
          subtitle={subtitle}
          kind={target.section ? 'section' : 'course'}
          choices={choices}
          initial={watch?.events ?? DEFAULT_EVENTS}
          on={on}
          onSave={(events) => void save(events)}
        />
      </PickerSheet>
    </>
  );
}

/** The switches in the bell's sheet, then Save (or Turn on) and, when watched, Stop watching. */
function WatchChoices({
  subtitle,
  kind,
  choices,
  initial,
  on,
  onSave,
}: {
  subtitle: string | null;
  kind: 'course' | 'section';
  choices: readonly WatchEvent[];
  initial: readonly WatchEvent[];
  on: boolean;
  onSave: (events: WatchEvent[]) => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<WatchEvent>>(() => new Set(initial));
  const flip = (e: WatchEvent) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(e)) next.delete(e);
      else next.add(e);
      return next;
    });
  return (
    <View style={{ gap: 4 }}>
      {subtitle ? (
        <AppText size={13} color={colors.muted} style={{ marginBottom: 4 }}>
          {subtitle}
        </AppText>
      ) : null}
      <AppText size={13} weight="semibold" color={colors.accentDark} style={{ marginBottom: 2 }}>
        {tr('نبّهني عند:', 'Tell me when:')}
      </AppText>
      {choices.map((e) => {
        const text = CHOICE_LABELS[e][kind]();
        return (
          <Pressable
            key={e}
            onPress={() => flip(e)}
            accessibilityRole="switch"
            accessibilityState={{ checked: picked.has(e) }}
            accessibilityLabel={text}
            style={({ pressed }) => [styles.choice, { flexDirection: row }, pressed && { backgroundColor: colors.surfaceMuted }]}>
            <AppText size={14.5} style={{ flex: 1 }}>
              {text}
            </AppText>
            <AppSwitch
              value={picked.has(e)}
              onValueChange={() => flip(e)}
              trackColor={{ true: colors.accent, false: '#CBD5E1' }}
              thumbColor="#FFFFFF"
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </Pressable>
        );
      })}
      <View style={{ gap: 8, marginTop: 10 }}>
        <Button
          label={on ? tr('حفظ', 'Save') : tr('تشغيل التنبيه', 'Turn on alerts')}
          icon="bell"
          disabled={picked.size === 0}
          onPress={() => onSave(choices.filter((e) => picked.has(e)))}
        />
        {on ? <Button label={tr('إيقاف المتابعة', 'Stop watching')} variant="danger" onPress={() => onSave([])} /> : null}
      </View>
    </View>
  );
}

/** "منذ 3 د" */
const agoWords = (ms: number): string => {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return tr('الآن', 'just now');
  return tr(`قبل ${min} د`, `${min} min ago`);
};

/** "CS 101", or "CS 101 (الشعبة 51)" for one section. */
const watchName = (w: Watch): string => {
  const code = displayCode(w.code);
  if (!w.section) return code;
  const number = w.section.split('|')[1] ?? '';
  return tr(`${code} (الشعبة ${number})`, `${code} (Sec. ${number})`);
};

export function WatchStatusLine({ compact = false }: { compact?: boolean }) {
  const { watches } = useAppData();
  const status = useWatchStatus();
  const server = useServerStatus();
  // The clock, moved every half minute so "قبل 3 د" keeps up (a read since then counts as "now").
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (watches.length === 0) return;
    const t = setInterval(() => setClock(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [watches.length]);
  const now = Math.max(clock, status.lastRead ?? 0);
  if (Platform.OS === 'web' || watches.length === 0) return null;

  const names = watches.map(watchName).join(tr('، ', ', '));
  const every = Math.round(WATCH_INTERVAL_MS / 60_000);

  // Signed out in the app, or the server gave up after an hour without the portal: sign in again.
  const lost = server.state === 'lost';
  if (status.state === 'signedOut' || lost) {
    return (
      <View style={[styles.line, styles.linePaused, { flexDirection: row }]} accessibilityLiveRegion="polite">
        <Icon name="bell" size={14} color={colors.clash} />
        <AppText size={11.5} color={colors.clash} style={{ flex: 1 }} numberOfLines={compact ? 1 : 2}>
          {lost
            ? tr('انقطع الاتصال بالبوابة: سجّل دخولك لإعادة الاتصال', 'Lost the portal connection: sign in to reconnect')
            : tr('توقفت متابعة الشعب: سجّل دخولك في البوابة لنواصل', 'Section watch paused: sign in to the portal to continue')}
        </AppText>
        <Pressable onPress={() => router.push('/import')} accessibilityRole="button" hitSlop={8} style={styles.action}>
          <AppText size={11.5} weight="bold" color={colors.accent}>
            {tr('تسجيل الدخول', 'Sign in')}
          </AppText>
        </Pressable>
      </View>
    );
  }

  const state =
    status.state === 'checking'
      ? tr('جارٍ التحقق…', 'Checking…')
      : status.state === 'failed'
        ? tr('تعذّر التحقق، سنحاول مجدداً', "Couldn't check, will retry")
        : status.lastRead
          ? tr(`آخر تحقق ${agoWords(now - status.lastRead)}`, `Checked ${agoWords(now - status.lastRead)}`)
          : null;

  return (
    <View style={[styles.line, { flexDirection: row }]} accessibilityLiveRegion="polite">
      <Icon name="bell" size={14} color={colors.accent} />
      <AppText size={11.5} color={colors.accentDark} style={{ flex: 1 }} numberOfLines={compact ? 1 : 3}>
        {[
          tr(`نتابع ${names}`, `Watching ${names}`),
          state,
          compact
            ? null
            : server.state === 'ok'
              ? tr(`نتحقق كل ${every} دقائق حتى والتطبيق مغلق`, `Checked every ${every} minutes, even with the app closed`)
              : tr(`نتحقق كل ${every} دقائق والتطبيق مفتوح`, `Checked every ${every} minutes while the app is open`),
        ]
          .filter(Boolean)
          .join(' · ')}
      </AppText>
      {!compact && server.state === 'off' && serverWatchSupported() ? (
        <Pressable onPress={() => void connectServerWatch()} accessibilityRole="button" hitSlop={8} style={styles.action}>
          <AppText size={11.5} weight="bold" color={colors.accent}>
            {tr('تشغيلها والتطبيق مغلق', 'Also when closed')}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bell: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  bellOff: { backgroundColor: colors.surface, borderColor: colors.border },
  bellOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder },
  bellPaused: { backgroundColor: colors.clashSoft, borderColor: colors.clashBorder },
  choice: { alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 10 },
  line: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: colors.accentTint,
    marginBottom: 8,
  },
  linePaused: { backgroundColor: colors.clashSoft },
  action: { paddingHorizontal: 4 },
});
