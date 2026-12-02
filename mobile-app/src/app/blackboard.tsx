/**
 * "Blackboard": connects the student's Blackboard calendar (its private share link) and their
 * university Outlook, so homework, quizzes and deadlines are added to the tasks on their own
 * (lib/blackboard, components/BlackboardSync.tsx).
 */
import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon, type IconName } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, Card, IconButton, ScreenHeader, Tag } from '@/components/ui';
import { readCalendar, readCourseRefs } from '@/lib/blackboard/collect';
import { outlookAccount, outlookAvailable, signInOutlook, signOutOutlook } from '@/lib/blackboard/outlookAuth';
import {
  cleanCalendarLink,
  forgetMail,
  getCalendarLink,
  isBlackboardHost,
  requestSync,
  setCalendarLink,
  useBlackboardLive,
  type SourceStatus,
  type SyncError,
} from '@/lib/blackboard/state';
import { tr } from '@/lib/i18n';
import { useIsTablet } from '@/lib/layout';
import { goBack } from '@/lib/nav';
import { ensureReminderPermission } from '@/lib/reminders';
import { inputDir, row } from '@/lib/rtl';
import { dateKey, formatTaskDate, formatTime } from '@/lib/tasks';
import { colors, fonts } from '@/lib/theme';

const BLACKBOARD_URL = 'https://lms.qu.edu.sa';

const errorText = (e: SyncError | 'host' | 'invalid'): string => {
  switch (e) {
    case 'invalid':
      return tr('هذا ليس رابطًا. انسخ رابط مشاركة التقويم من Blackboard والصقه هنا.', "That isn't a link. Copy the calendar share link from Blackboard and paste it here.");
    case 'host':
      return tr('هذا الرابط ليس من Blackboard. انسخ رابط مشاركة التقويم من Blackboard.', "This link isn't from Blackboard. Copy the calendar share link from Blackboard.");
    case 'offline':
      return tr('تعذّر الاتصال. تأكد من اتصالك بالإنترنت.', "Couldn't connect. Check your internet connection.");
    case 'not-calendar':
      return tr('هذا الرابط لا يعطي تقويمًا. انسخ رابط مشاركة التقويم (وليس رابط الصفحة).', "This link doesn't give a calendar. Copy the calendar share link, not the page address.");
    case 'expired':
      return tr('رفض Blackboard هذا الرابط. ربما أنشأت رابطًا جديدًا؛ انسخه والصقه مرة أخرى.', 'Blackboard refused this link. If you made a new one, copy and paste it again.');
    case 'signed-out':
      return tr('انتهى تسجيل الدخول. سجّل الدخول مرة أخرى.', 'Your sign-in expired. Sign in again.');
    case 'denied':
      return tr(
        'لا تسمح الجامعة للتطبيقات بقراءة البريد. تبقى المهام تُضاف من تقويم Blackboard.',
        "The university doesn't let apps read mail. Tasks still come from the Blackboard calendar.",
      );
    case 'server':
      return tr('حدث خطأ عند Blackboard أو Microsoft. سنحاول مرة أخرى لاحقًا.', 'Something went wrong at Blackboard or Microsoft. We will try again later.');
  }
};

/** 'آخر تحقق: اليوم 5:34 م · 6 عناصر' */
const statusLine = (s?: SourceStatus): string | null => {
  if (!s) return null;
  const d = new Date(s.at);
  if (Number.isNaN(d.getTime())) return null;
  const when = `${formatTaskDate(dateKey(d))} ${formatTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)}`;
  return tr(`آخر تحقق: ${when}`, `Last checked: ${when}`);
};

export default function BlackboardScreen() {
  const tablet = useIsTablet();
  const { status, running } = useBlackboardLive();
  const [link, setLink] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [linkError, setLinkError] = useState<SyncError | 'host' | 'invalid' | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [mailError, setMailError] = useState<SyncError | null>(null);

  useEffect(() => {
    Promise.all([getCalendarLink(), outlookAccount()]).then(([l, a]) => {
      setLink(l);
      setAccount(a);
      setLoaded(true);
    });
  }, []);

  if (Platform.OS === 'web') {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
        <View style={styles.content}>
          <ScreenHeader title="Blackboard" leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={goBack} />} />
          <AppText size={14} color={colors.muted}>
            {tr('ربط Blackboard متوفر في تطبيق الجوال فقط.', 'Connecting Blackboard is only in the phone app.')}
          </AppText>
        </View>
      </SafeAreaView>
    );
  }

  const paste = async () => {
    const text = await Clipboard.getStringAsync().catch(() => '');
    if (text) {
      setDraft(text.trim());
      setLinkError(null);
    }
  };

  const saveLink = async () => {
    const clean = cleanCalendarLink(draft);
    if (!clean) return setLinkError('invalid');
    if (!isBlackboardHost(clean)) return setLinkError('host');
    setSaving(true);
    setLinkError(null);
    // Read it once before saving, so a wrong link is caught here and not in the background.
    const r = await readCalendar(clean, await readCourseRefs());
    if (!Array.isArray(r)) {
      setSaving(false);
      return setLinkError(r.error);
    }
    await setCalendarLink(clean);
    setLink(clean);
    setDraft('');
    setSaving(false);
    void ensureReminderPermission();
    requestSync();
  };

  const removeLink = async () => {
    await setCalendarLink(null);
    setLink(null);
    requestSync();
  };

  const signIn = async () => {
    setSigningIn(true);
    setMailError(null);
    const r = await signInOutlook();
    setSigningIn(false);
    if (r.ok) {
      setAccount(r.account);
      void ensureReminderPermission();
      requestSync();
      return;
    }
    if (r.error === 'cancelled') return;
    setMailError(r.error === 'denied' ? 'denied' : r.error === 'network' ? 'offline' : 'server');
  };

  const signOut = async () => {
    await signOutOutlook();
    await forgetMail();
    setAccount(null);
    setMailError(null);
    requestSync();
  };

  const calendarError = link && status.calendar && !status.calendar.ok ? status.calendar.error : undefined;
  const mailStatusError = account && status.mail && !status.mail.ok ? status.mail.error : undefined;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[styles.content, tablet && styles.contentTablet]} keyboardShouldPersistTaps="handled">
          <ScreenHeader title="Blackboard" leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={goBack} />} />

          <AppText size={14} color={colors.muted}>
            {tr(
              'تُضاف الواجبات والاختبارات من Blackboard إلى مهامك تلقائيًا، مع تذكير قبل موعد التسليم بيوم. اربط التقويم أو البريد أو كليهما.',
              'Homework and tests from Blackboard are added to your tasks on their own, with a reminder a day before they are due. Connect the calendar, your mail, or both.',
            )}
          </AppText>

          {/* Calendar link */}
          <Card style={{ gap: 12 }}>
            <SourceHeader
              icon="calendar"
              title={tr('تقويم Blackboard', 'Blackboard calendar')}
              connected={!!link}
              line={link ? statusLine(status.calendar) : null}
            />
            {!loaded ? null : link ? (
              <>
                {calendarError ? <ErrorBox text={errorText(calendarError)} /> : null}
                <Button label={tr('إزالة الرابط', 'Remove the link')} icon="trash" variant="ghost" onPress={removeLink} />
              </>
            ) : (
              <>
                <View style={{ gap: 6 }}>
                  <Step n={1}>{tr('افتح Blackboard وسجّل الدخول.', 'Open Blackboard and sign in.')}</Step>
                  <Step n={2}>
                    {tr(
                      'من التقويم افتح الإعدادات ثم مشاركة التقويم، وانسخ الرابط.',
                      'In the Calendar, open settings, then share calendar, and copy the link.',
                    )}
                  </Step>
                  <Step n={3}>{tr('الصق الرابط هنا واضغط ربط.', 'Paste the link here and tap Connect.')}</Step>
                </View>
                <Button
                  label={tr('فتح Blackboard', 'Open Blackboard')}
                  icon="external"
                  variant="soft"
                  onPress={() => WebBrowser.openBrowserAsync(BLACKBOARD_URL).catch(() => {})}
                />
                <View style={[{ flexDirection: row, gap: 8, alignItems: 'center' }]}>
                  <TextInput
                    value={draft}
                    onChangeText={(v) => {
                      setDraft(v);
                      if (linkError) setLinkError(null);
                    }}
                    placeholder={tr('رابط التقويم (ينتهي غالبًا بـ ics.)', 'Calendar link (often ends in .ics)')}
                    placeholderTextColor={colors.placeholder}
                    style={[styles.input, { flex: 1, minWidth: 0 }, inputDir()]}
                    accessibilityLabel={tr('رابط تقويم Blackboard', 'Blackboard calendar link')}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                  />
                  <Button label={tr('لصق', 'Paste')} icon="copy" variant="soft" size="sm" onPress={paste} />
                </View>
                {linkError ? <ErrorBox text={errorText(linkError)} /> : null}
                <Button label={tr('ربط', 'Connect')} icon="check" onPress={saveLink} disabled={!draft.trim() || saving} loading={saving} />
                <Note icon="lock">
                  {tr(
                    'الرابط خاص بك: يُحفظ على جهازك فقط ولا تشاركه مع أحد.',
                    'The link is private to you: it stays on your device. Do not share it.',
                  )}
                </Note>
              </>
            )}
          </Card>

          {/* Outlook */}
          {outlookAvailable() ? (
            <Card style={{ gap: 12 }}>
              <SourceHeader
                icon="mail"
                title={tr('بريد الجامعة (Outlook)', 'University mail (Outlook)')}
                connected={!!account}
                line={account ? [account, statusLine(status.mail)].filter(Boolean).join(' · ') : null}
              />
              {!loaded ? null : account ? (
                <>
                  {mailStatusError ? <ErrorBox text={errorText(mailStatusError)} /> : null}
                  {mailStatusError === 'signed-out' ? (
                    <Button label={tr('تسجيل الدخول مرة أخرى', 'Sign in again')} icon="user" onPress={signIn} loading={signingIn} />
                  ) : null}
                  <Button label={tr('تسجيل الخروج', 'Sign out')} variant="ghost" onPress={signOut} />
                </>
              ) : (
                <>
                  <AppText size={13} color={colors.muted}>
                    {tr(
                      'يقرأ التطبيق رسائل Blackboard فقط (واجب جديد، اختبار، اقتراب موعد التسليم) ويضيف ما فيها من مواعيد.',
                      'The app reads only the emails Blackboard sends (new assignment, test, due soon) and adds the dates in them.',
                    )}
                  </AppText>
                  {mailError ? <ErrorBox text={errorText(mailError)} /> : null}
                  <Button
                    label={tr('تسجيل الدخول بحساب Microsoft', 'Sign in with Microsoft')}
                    icon="user"
                    onPress={signIn}
                    loading={signingIn}
                  />
                  <Note icon="lock">
                    {tr(
                      'تُقرأ الرسائل على جهازك فقط، ولا تُرسل إلى أي خادم.',
                      'Emails are read on your device only and never sent to any server.',
                    )}
                  </Note>
                </>
              )}
            </Card>
          ) : null}

          {link || account ? (
            <Button
              label={running ? tr('جارٍ التحقق…', 'Checking…') : tr('تحقق الآن', 'Check now')}
              icon="refresh"
              variant="soft"
              onPress={requestSync}
              disabled={running}
            />
          ) : null}

          <Note icon="info">
            {tr(
              'يتحقق التطبيق عند فتحه، وكل بضع ساعات في الخلفية متى سمح الجهاز. إذا حذفت مهمة أُضيفت من Blackboard فلن تعود.',
              'The app checks when you open it, and every few hours in the background when the phone allows. A Blackboard task you delete does not come back.',
            )}
          </Note>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SourceHeader({ icon, title, connected, line }: { icon: IconName; title: string; connected: boolean; line: string | null }) {
  return (
    <View style={[{ flexDirection: row, alignItems: 'center', gap: 12 }]}>
      <View style={styles.sourceIcon}>
        <Icon name={icon} size={20} color={colors.accent} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText size={15} weight="bold">
          {title}
        </AppText>
        {line ? (
          <AppText size={12} color={colors.muted} numberOfLines={2}>
            {line}
          </AppText>
        ) : null}
      </View>
      {connected ? <Tag label={tr('متصل', 'Connected')} tone="ok" /> : null}
    </View>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <View style={[{ flexDirection: row, gap: 8, alignItems: 'flex-start' }]}>
      <View style={styles.stepNum}>
        <AppText size={12} weight="bold" color={colors.accentDark}>
          {n}
        </AppText>
      </View>
      <AppText size={13.5} style={{ flex: 1 }}>
        {children}
      </AppText>
    </View>
  );
}

function ErrorBox({ text }: { text: string }) {
  return (
    <View style={[styles.errorBox, { flexDirection: row }]} accessibilityLiveRegion="polite">
      <Icon name="alert" size={18} color={colors.danger} />
      <AppText size={13} color={colors.danger} style={{ flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}

function Note({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <View style={[{ flexDirection: row, gap: 6, alignItems: 'flex-start', paddingHorizontal: 4 }]}>
      <Icon name={icon} size={15} color={colors.faint} />
      <AppText size={12} color={colors.faint} style={{ flex: 1 }}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  contentTablet: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 32, paddingTop: 24, gap: 16 },
  sourceIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.accentTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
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
  errorBox: {
    gap: 8,
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
});
