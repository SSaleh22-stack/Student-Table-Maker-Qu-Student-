import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';
import { useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { ImportedSheet } from '@/components/ImportedSheet';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Button, IconButton, Tag } from '@/components/ui';
import { WebFrame, type WebFrameHandle } from '@/components/WebFrame';
import {
  allowImportFrame,
  EXTRACT_SCRIPT,
  isLoginPage,
  MYQU_LOGIN_URL,
  OFFERED_COURSES_URL,
  parsePortalMessage,
  SCAN_SCRIPT,
} from '@/lib/portal/portal';
import { importPageHref, setIncomingPage } from '@/lib/portal/sharedImport';
import { row } from '@/lib/rtl';
import { SAMPLE_COURSES } from '@/lib/sampleCourses';
import { colors, shadow } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { useAppData } from '@/store/AppData';

type Step = 1 | 2 | 3;

/** A window this short (a phone on its side) puts the help panel beside the page, not under it. */
const SHORT_WINDOW = 520;

type IconName = ComponentProps<typeof Icon>['name'];

/** Where the courses come from: the student's own browser (no sign-in in the app) or the portal inside the app. */
type Mode = 'choose' | 'browser' | 'portal';

/** Safari (iPhone/iPad) and Chrome (Android) can hand the page to the app; the web preview cannot. */
const BROWSER_IMPORT = Platform.OS === 'ios' || Platform.OS === 'android';

export default function ImportScreen() {
  const [mode, setMode] = useState<Mode>(BROWSER_IMPORT ? 'choose' : 'portal');
  const { importCourses } = useAppData();
  const [sample, setSample] = useState<Course[] | null>(null);
  const win = useWindowDimensions();

  const loadSample = () => {
    importCourses(SAMPLE_COURSES);
    setSample(SAMPLE_COURSES);
  };

  if (mode === 'portal') return <PortalImport onBack={BROWSER_IMPORT ? () => setMode('choose') : undefined} />;

  const browser = mode === 'browser';
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[styles.top, { flexDirection: row }]}>
        <IconButton
          icon={browser ? 'back' : 'x'}
          label={browser ? tr('رجوع', 'Back') : tr('إغلاق', 'Close')}
          tone="muted"
          onPress={browser ? () => setMode('choose') : goBack}
        />
        <AppText weight="bold" size={15} align="center" style={{ flex: 1 }}>
          {!browser
            ? tr('استيراد المقررات', 'Import courses')
            : Platform.OS === 'ios'
              ? tr('الاستيراد من Safari', 'Import from Safari')
              : tr('الاستيراد من Chrome', 'Import from Chrome')}
        </AppText>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={styles.chooseBody}>
        {!browser ? (
          <ChooseMethod onBrowser={() => setMode('browser')} onPortal={() => setMode('portal')} onSample={loadSample} />
        ) : Platform.OS === 'ios' ? (
          <SafariSteps />
        ) : (
          <ChromeSteps />
        )}
      </ScrollView>
      {sample ? (
        <ImportedSheet
          courses={sample}
          short={win.height < SHORT_WINDOW}
          onDone={() => router.dismissTo('/timetable')}
          onAgain={() => setSample(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

function ChooseMethod({ onBrowser, onPortal, onSample }: { onBrowser: () => void; onPortal: () => void; onSample: () => void }) {
  const ios = Platform.OS === 'ios';
  return (
    <>
      <AppText size={13.5} color={colors.muted}>
        {tr('اختر طريقة استيراد مقرراتك من البوابة الأكاديمية.', 'Choose how to bring your courses in from the student portal.')}
      </AppText>
      <MethodCard
        icon="globe"
        title={
          ios
            ? tr('من Safari بدون تسجيل الدخول في التطبيق', 'From Safari, without signing in to the app')
            : tr('من Chrome بدون تسجيل الدخول في التطبيق', 'From Chrome, without signing in to the app')
        }
        body={
          ios
            ? tr(
                'تسجّل دخولك في Safari كالمعتاد، ثم ترسل صفحة المقررات إلى التطبيق بزر المشاركة أو بإضافة QU Student.',
                'Sign in on Safari as usual, then send the courses page to the app with the Share button or the QU Student extension.',
              )
            : tr(
                'تسجّل دخولك في Chrome كالمعتاد، ثم تحفظ صفحة المقررات وتفتحها في التطبيق.',
                'Sign in on Chrome as usual, then save the courses page and open it in the app.',
              )
        }
        tag={tr('كلمة المرور لا تمر بالتطبيق', 'Your password never goes through the app')}
        onPress={onBrowser}
      />
      <MethodCard
        icon="university"
        title={tr('تسجيل الدخول داخل التطبيق', 'Sign in inside the app')}
        body={tr(
          'تفتح MyQU هنا وتسجّل دخولك في موقع الجامعة، ثم تستخرج المقررات مباشرة. الطريقة الأسرع.',
          'Open MyQU here and sign in on the university website, then extract the courses right away. The quickest way.',
        )}
        onPress={onPortal}
      />
      {/* Lets anyone (including store reviewers) try every feature without a student account. */}
      <Button label={tr('تجربة التطبيق ببيانات تجريبية (بدون تسجيل دخول)', 'Try the app with sample data (no sign-in)')} variant="ghost" onPress={onSample} />
    </>
  );
}

function MethodCard({ icon, title, body, tag, onPress }: { icon: IconName; title: string; body: string; tag?: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.method, shadow, { flexDirection: row }, pressed && { opacity: 0.85 }]}>
      <View style={styles.panelIcon}>
        <Icon name={icon} size={22} color={colors.accent} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <AppText weight="bold" size={15}>
          {title}
        </AppText>
        <AppText size={12.5} color={colors.muted}>
          {body}
        </AppText>
        {tag ? (
          <View style={{ flexDirection: row, marginTop: 4 }}>
            <Tag label={tag} tone="ok" />
          </View>
        ) : null}
      </View>
      <Icon name="forward" size={18} color={colors.faint} />
    </Pressable>
  );
}

function StepRow({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <View style={[styles.howRow, { flexDirection: row }]}>
      <View style={styles.howDot}>
        <AppText size={12} weight="bold" color="#FFFFFF" align="center">
          {n}
        </AppText>
      </View>
      <View style={{ flex: 1, gap: 8 }}>
        <AppText weight="semibold" size={14}>
          {title}
        </AppText>
        {children}
      </View>
    </View>
  );
}

/** Opens the courses page in the phone's browser, where the student signs in themselves. */
const openCoursesPage = () => {
  Linking.openURL(OFFERED_COURSES_URL).catch(() => {});
};

/**
 * iPhone: the share action and the extension exist only in Safari, but a plain link opens the
 * default browser (which may be Chrome). "x-safari-https://…" opens Safari on iOS 17 and later
 * (not documented by Apple); older iOS refuses it, and the plain link is used instead.
 */
const openCoursesPageInSafari = () => {
  Linking.openURL(`x-safari-${OFFERED_COURSES_URL}`).catch(openCoursesPage);
};

function SafariSteps() {
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    try {
      await Clipboard.setStringAsync(OFFERED_COURSES_URL);
      setCopied(true);
    } catch {
      // Nothing to do: the button stays as it was.
    }
  };
  return (
    <View style={[styles.howCard, shadow]}>
      <StepRow n={1} title={tr('افتح صفحة المقررات المطروحة في Safari وسجّل دخولك', 'Open the offered courses page in Safari and sign in')}>
        <Button label={tr('فتح الصفحة في Safari', 'Open the page in Safari')} icon="external" variant="soft" size="sm" onPress={openCoursesPageInSafari} />
        <AppText size={12} color={colors.muted}>
          {tr(
            'زر المشاركة وإضافة QU Student يعملان في Safari فقط. إذا فُتحت الصفحة في متصفح آخر، انسخ الرابط والصقه في Safari.',
            'The Share action and the QU Student extension only work in Safari. If the page opens in another browser, copy the link and paste it into Safari.',
          )}
        </AppText>
        <Button
          label={copied ? tr('تم نسخ الرابط', 'Link copied') : tr('نسخ رابط الصفحة', 'Copy the page link')}
          icon={copied ? 'check' : 'copy'}
          variant="ghost"
          size="sm"
          onPress={copyLink}
        />
      </StepRow>
      <StepRow n={2} title={tr('أرسل الصفحة إلى التطبيق بإحدى الطريقتين', 'Send the page to the app, either way')}>
        <View style={[styles.howWay, { flexDirection: row }]}>
          <Icon name="share" size={16} color={colors.accent} />
          <AppText size={12.5} color={colors.muted} style={{ flex: 1 }}>
            {tr(
              'زر المشاركة: اضغط زر المشاركة في Safari ثم اختر «استيراد إلى QU Student» من القائمة.',
              'Share button: tap Share in Safari, then choose “Import to QU Student” in the list.',
            )}
          </AppText>
        </View>
        <View style={[styles.howWay, { flexDirection: row }]}>
          <Icon name="layers" size={16} color={colors.accent} />
          <AppText size={12.5} color={colors.muted} style={{ flex: 1 }}>
            {tr(
              'إضافة Safari: اضغط زر «استيراد إلى QU Student» الذي يظهر أسفل صفحة المقررات. فعّل الإضافة مرة واحدة من: الإعدادات ← التطبيقات ← Safari ← الإضافات ← QU Student، واسمح لها بموقع stu-gate.qu.edu.sa.',
              'Safari extension: tap the “Import to QU Student” button at the bottom of the courses page. Turn the extension on once in Settings → Apps → Safari → Extensions → QU Student, and allow it on stu-gate.qu.edu.sa.',
            )}
          </AppText>
        </View>
      </StepRow>
      <StepRow
        n={3}
        title={tr('اضغط «فتح» عندما يسألك Safari، ويستورد التطبيق المقررات تلقائيًا', 'Tap “Open” when Safari asks, and the app imports the courses by itself')}
      />
      <PrivacyNote />
    </View>
  );
}

function ChromeSteps() {
  const [error, setError] = useState<string | null>(null);

  const pickPage = async () => {
    setError(null);
    try {
      // Any type: Android labels a saved page differently from one phone to another.
      const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
      if (r.canceled || !r.assets?.[0]) return;
      const a = r.assets[0];
      router.push(importPageHref(setIncomingPage({ uri: a.uri, name: a.name, sharedPayload: false, ownCopy: true })));
    } catch {
      setError(tr('تعذّر فتح الملف. حاول مرة أخرى.', 'Could not open the file. Try again.'));
    }
  };

  return (
    <View style={[styles.howCard, shadow]}>
      <StepRow n={1} title={tr('افتح صفحة المقررات المطروحة في Chrome وسجّل دخولك', 'Open the offered courses page in Chrome and sign in')}>
        <Button label={tr('فتح الصفحة في المتصفح', 'Open the page in the browser')} icon="external" variant="soft" size="sm" onPress={openCoursesPage} />
      </StepRow>
      <StepRow
        n={2}
        title={tr('احفظ الصفحة: اضغط ⋮ أعلى Chrome ثم زر التنزيل ⬇', 'Save the page: tap ⋮ at the top of Chrome, then the download button ⬇')}
      />
      <StepRow n={3} title={tr('ارجع هنا واختر الصفحة المحفوظة من التنزيلات', 'Come back here and choose the saved page from Downloads')}>
        <Button label={tr('اختيار الصفحة المحفوظة', 'Choose the saved page')} icon="folder" onPress={pickPage} />
        <AppText size={12} color={colors.muted}>
          {tr(
            'أو من تنزيلات Chrome: اضغط ⋮ بجانب الصفحة ثم «مشاركة» واختر QU Student.',
            'Or from Chrome’s downloads: tap ⋮ beside the page, then “Share”, and choose QU Student.',
          )}
        </AppText>
        {error ? (
          <AppText size={12.5} color={colors.clash}>
            {error}
          </AppText>
        ) : null}
      </StepRow>
      <PrivacyNote />
    </View>
  );
}

function PrivacyNote() {
  return (
    <View style={[styles.privacy, { flexDirection: row }]}>
      <Icon name="lock" size={12} color={colors.muted} />
      <AppText size={11.5} color={colors.muted} style={styles.privacyText}>
        {tr('تسجّل دخولك في متصفحك أنت، والتطبيق يقرأ جدول المقررات فقط.', 'You sign in on your own browser; the app only reads the courses table.')}
      </AppText>
    </View>
  );
}

/** The portal inside the app: the student signs in to MyQU here, then extracts the courses. */
function PortalImport({ onBack }: { onBack?: () => void }) {
  const win = useWindowDimensions();
  const short = win.height < SHORT_WINDOW;
  // Only a short window scrolls the panel; elsewhere it keeps its own height under the page.
  const PanelBody = short ? ScrollView : View;
  const { importCourses } = useAppData();
  const frame = useRef<WebFrameHandle>(null);
  const [url, setUrl] = useState(MYQU_LOGIN_URL);
  const [found, setFound] = useState(0);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Course[] | null>(null);

  const host = useMemo(() => {
    try {
      return new URL(url).hostname;
    } catch {
      return 'myqu.qu.edu.sa';
    }
  }, [url]);

  const step: Step = found > 0 ? 3 : isLoginPage(url) ? 1 : 2;

  const onMessage = (data: string) => {
    const msg = parsePortalMessage(data);
    if (!msg) return;
    if (msg.type === 'scan') setFound(msg.count);
    if (msg.type === 'courses') {
      setExtracting(false);
      if (msg.courses.length === 0) {
        setError(
          tr(
            'لم نجد مقررات في هذه الصفحة. افتح صفحة «المقررات المطروحة وفق الخطة» ثم حاول مرة أخرى.',
            'No courses found on this page. Open the “Offered courses by plan” page and try again.',
          ),
        );
        return;
      }
      importCourses(msg.courses);
      setResult(msg.courses);
    }
    if (msg.type === 'error') {
      setExtracting(false);
      setError(tr('تعذّر استخراج المقررات من هذه الصفحة. حدّث الصفحة ثم حاول مرة أخرى.', 'Could not extract the courses from this page. Refresh the page and try again.'));
    }
  };

  const extract = () => {
    setError(null);
    setExtracting(true);
    frame.current?.inject(EXTRACT_SCRIPT);
    // If the page never answers (navigated away, script blocked), stop the spinner.
    setTimeout(() => setExtracting(false), 8000);
  };

  const loadSample = () => {
    importCourses(SAMPLE_COURSES);
    setResult(SAMPLE_COURSES);
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[styles.top, { flexDirection: row }]}>
        <IconButton
          icon={onBack ? 'back' : 'x'}
          label={onBack ? tr('رجوع', 'Back') : tr('إغلاق', 'Close')}
          tone="muted"
          onPress={onBack ?? goBack}
        />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <AppText weight="bold" size={15} align="center">
            {tr('استيراد من البوابة', 'Import from the portal')}
          </AppText>
          <View style={[styles.url, { flexDirection: row }]}>
            <Icon name="lock" size={11} color={colors.muted} />
            <AppText size={11} color={colors.muted}>
              {host}
            </AppText>
          </View>
        </View>
        <IconButton icon="refresh" label={tr('إعادة تحميل الصفحة', 'Reload the page')} tone="muted" onPress={() => frame.current?.reload()} />
      </View>

      <View style={[styles.steps, { flexDirection: row }]} accessibilityLabel={tr('خطوات الاستيراد', 'Import steps')}>
        <StepPill n={1} label={tr('الدخول في MyQU', 'Sign in to MyQU')} state={step > 1 ? 'done' : 'current'} />
        <StepPill n={2} label={tr('المقررات المطروحة', 'Offered courses')} state={step > 2 ? 'done' : step === 2 ? 'current' : 'todo'} />
        <StepPill n={3} label={tr('الاستخراج', 'Extract')} state={step === 3 ? 'current' : 'todo'} />
      </View>

      <View style={[styles.body, { flexDirection: short ? row : 'column' }]}>
      <View style={styles.webWrap}>
        <WebFrame
          ref={frame}
          uri={MYQU_LOGIN_URL}
          injectedJavaScript={SCAN_SCRIPT}
          onMessage={onMessage}
          onNavigation={(s) => {
            setUrl(s.url);
            if (s.loading) setFound(0);
          }}
          allowUrl={allowImportFrame}
        />
      </View>

      <View style={[styles.panel, shadow, short && styles.panelSide]}>
        <PanelBody
          {...(short
            ? { style: styles.panelScroll, contentContainerStyle: styles.panelBody, showsVerticalScrollIndicator: false }
            : { style: styles.panelBody })}>
        {error ? (
          <View style={[styles.alert, { flexDirection: row }]}>
            <Icon name="alert" size={16} color={colors.clash} />
            <AppText size={12.5} color={colors.clash} style={{ flex: 1 }}>
              {error}
            </AppText>
          </View>
        ) : null}
        {found > 0 ? (
          <>
            <View style={[styles.panelRow, { flexDirection: row }]}>
              <View style={styles.panelIcon}>
                <Icon name="calendar" size={22} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <AppText weight="bold" size={16}>
                  {tr(`وجدنا ${found} شعبة في هذه الصفحة`, `Found ${found} sections on this page`)}
                </AppText>
                <AppText size={12} color={colors.muted}>
                  {tr('الرمز والاسم والشعبة والأوقات والمدرّس وفترة الاختبار', 'Code, name, section, times, instructor and exam period')}
                </AppText>
              </View>
            </View>
            <Button label={tr('استخراج المقررات', 'Extract courses')} icon="download" onPress={extract} loading={extracting} />
          </>
        ) : (
          <>
            <AppText size={13} color={colors.muted}>
              {step === 1
                ? tr(
                    'سجّل دخولك في MyQU باسم المستخدم أو عبر تطبيق نفاذ. بعد الدخول افتح صفحة المقررات المطروحة.',
                    'Sign in to MyQU with your username or through the Nafath app. Then open the offered courses page.',
                  )
                : tr(
                    'افتح صفحة «المقررات المطروحة وفق الخطة». سيظهر زر الاستخراج عندما نجد المقررات.',
                    'Open the “Offered courses by plan” page. The extract button appears once we find the courses.',
                  )}
            </AppText>
            <Button
              label={tr('فتح صفحة المقررات المطروحة', 'Open the offered courses page')}
              icon="calendar"
              variant={step === 1 ? 'outline' : 'soft'}
              onPress={() => frame.current?.load(OFFERED_COURSES_URL)}
            />
            {/* Lets anyone (including store reviewers) try every feature without a student account. */}
            <Button label={tr('تجربة التطبيق ببيانات تجريبية (بدون تسجيل دخول)', 'Try the app with sample data (no sign-in)')} variant="ghost" onPress={loadSample} />
          </>
        )}
        <View style={[styles.privacy, { flexDirection: row }]}>
          <Icon name="lock" size={12} color={colors.muted} />
          {/* The whole row's width: shrink-wrapped, Android drew the line a little wider than it
              measured, and the last word wrapped out of sight. */}
          <AppText size={11.5} color={colors.muted} style={styles.privacyText}>
            {tr('تسجيل الدخول يتم في موقع الجامعة، ولا نحتفظ بكلمة المرور', 'You sign in on the university website; we never keep your password')}
          </AppText>
        </View>
        </PanelBody>
      </View>
      </View>

      {result ? (
        <ImportedSheet
          courses={result}
          short={short}
          // Straight to the timetable to pick sections (wherever the import was opened from).
          onDone={() => router.dismissTo('/timetable')}
          onAgain={() => setResult(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

function StepPill({ n, label, state }: { n: number; label: string; state: 'done' | 'current' | 'todo' }) {
  const bg = state === 'current' ? colors.accent : colors.surface;
  const fg = state === 'current' ? '#FFFFFF' : state === 'done' ? colors.success : colors.muted;
  const dotBg = state === 'current' ? '#FFFFFF' : state === 'done' ? colors.successBar : colors.border;
  const dotFg = state === 'current' ? colors.accent : state === 'done' ? '#FFFFFF' : colors.muted;
  return (
    <View
      style={[styles.step, { backgroundColor: bg, flexDirection: row }]}
      accessibilityState={{ selected: state === 'current' }}>
      <View style={[styles.stepDot, { backgroundColor: dotBg }]}>
        {state === 'done' ? (
          <Icon name="check" size={11} color={dotFg} strokeWidth={3} />
        ) : (
          <AppText size={10.5} weight="bold" color={dotFg} align="center">
            {n}
          </AppText>
        )}
      </View>
      <AppText size={11} weight={state === 'current' ? 'semibold' : 'medium'} color={fg} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  url: { alignItems: 'center', gap: 4 },
  steps: { gap: 6, paddingHorizontal: 12, paddingVertical: 10 },
  step: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 32,
    borderRadius: 999,
    paddingHorizontal: 6,
  },
  stepDot: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  webWrap: {
    flex: 1,
    marginHorizontal: 12,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  panel: {
    marginTop: 10,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 16,
  },
  panelBody: { gap: 12 },
  // Beside the page on a short window: a rounded card the height of the page, its content scrolling.
  panelSide: { width: 340, marginTop: 0, marginHorizontal: 12, marginBottom: 12, borderRadius: 20 },
  panelScroll: { flexGrow: 0 },
  panelRow: { alignItems: 'center', gap: 12 },
  panelIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alert: { gap: 8, padding: 10, borderRadius: 12, backgroundColor: colors.clashSoft, alignItems: 'flex-start' },
  privacy: { alignItems: 'center', gap: 6 },
  privacyText: { flex: 1 },
  chooseBody: { padding: 16, gap: 14 },
  method: {
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  howCard: { gap: 18, padding: 16, borderRadius: 20, backgroundColor: colors.surface },
  howRow: { gap: 12, alignItems: 'flex-start' },
  howDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  howWay: { gap: 8, alignItems: 'flex-start', padding: 10, borderRadius: 12, backgroundColor: colors.surfaceMuted },
});
