import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { sectionsLabel } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';
import { useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { FeatureTour, IMPORT_PORTAL_TIMETABLE_STEPS, IMPORT_TIMETABLE_STEPS } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { ImportedSheet } from '@/components/ImportedSheet';
import { SafeAreaView } from '@/components/SafeAreaView';
import { GuestImport, TimesProgress } from '@/components/GuestImport';
import { ChosenUniversity, UniversityPicker } from '@/components/UniversityPicker';
import { Button, IconButton, Tag } from '@/components/ui';
import { VideoSheet } from '@/components/VideoSheet';
import { WebFrame, type WebFrameHandle } from '@/components/WebFrame';
import { importVideo, type HowToVideo, type ImportWay } from '@/lib/howToVideos';
import {
  isLoginPage,
  isMyQuPage,
  MYQU_LOGIN_URL,
  OPEN_STUDENT_PORTAL_SCRIPT,
  parsePortalMessage,
  portalSiteOf,
  type PortalSite,
} from '@/lib/portal/portal';
import { safariExtensionHosts } from '@/lib/portal/safariSupport';
import { importsTimetable, portalHostOf, QU_ID, universityById, type University } from '@/lib/portal/universities';
import { alignStart, row } from '@/lib/rtl';
import { SAMPLE_COURSES } from '@/lib/sampleCourses';
import { colors, shadow } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';

type Step = 1 | 2 | 3;

/** A window this short (a phone on its side) puts the help panel beside the page, not under it. */
const SHORT_WINDOW = 520;

type IconName = ComponentProps<typeof Icon>['name'];

/**
 * Where the courses come from: the student's own browser (Safari on iPhone/iPad, no sign-in in the
 * app), the portal inside the app, or a university's public guest page (QU or another university on
 * the same system: any major, no sign-in at all). The first two were built on QU's portal; at the
 * other universities they read the same page of the same system but are untested with a student
 * account, so they are tagged «تجريبي» there.
 *
 * Android had «من Chrome» (save the page, then pick it) until Dec 14 2026: Chrome's saved page leaves
 * out the hidden fields that hold the instructor and the exam period, so the way was removed.
 */
type Mode = 'university' | 'choose' | 'browser' | 'portal' | 'guest';

/** A phone or tablet: the import starts with the university. The web preview opens the portal. */
const NATIVE = Platform.OS === 'ios' || Platform.OS === 'android';

/**
 * The sample data is hidden from students: pressing and holding a screen title this long loads it.
 * App Store reviewers have no student account, so the review notes (store.config.json) tell them
 * about it. Keep the two in step.
 */
const SAMPLE_HOLD_MS = 3000;

const QU = universityById(QU_ID)!;


export default function ImportScreen() {
  // The university comes first, then the way in.
  const [mode, setMode] = useState<Mode>(NATIVE ? 'university' : 'portal');
  const [university, setUniversity] = useState<University | null>(null);
  const { importCourses } = useAppData();
  const [sample, setSample] = useState<Course[] | null>(null);
  const win = useWindowDimensions();

  const loadSample = () => {
    importCourses(SAMPLE_COURSES);
    setSample(SAMPLE_COURSES);
  };

  const site = portalSiteOf(university ?? QU);
  if (mode === 'portal') return <PortalImport site={site} onBack={NATIVE ? () => setMode('choose') : undefined} />;
  if (mode === 'guest' && university) {
    return (
      <GuestImport
        university={university}
        onBack={() => setMode('choose')}
        onChangeUniversity={() => setMode('university')}
      />
    );
  }

  const browser = mode === 'browser';
  const picking = mode === 'university';
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[styles.top, { flexDirection: row }]}>
        <IconButton
          icon={picking ? 'x' : 'back'}
          label={picking ? tr('إغلاق', 'Close') : tr('رجوع', 'Back')}
          tone="muted"
          onPress={picking ? goBack : () => setMode(browser ? 'choose' : 'university')}
        />
        <Pressable
          style={{ flex: 1 }}
          onLongPress={browser ? undefined : loadSample}
          delayLongPress={SAMPLE_HOLD_MS}
          accessibilityRole="header">
          <AppText weight="bold" size={15} align="center">
            {!browser ? tr('استيراد المقررات', 'Import courses') : tr('الاستيراد من Safari', 'Import from Safari')}
          </AppText>
        </Pressable>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={styles.chooseBody}>
        {picking ? (
          <UniversityPicker
            onPick={(u) => {
              setUniversity(u);
              setMode('choose');
            }}
          />
        ) : !browser ? (
          <ChooseMethod
            university={university}
            onChangeUniversity={() => setMode('university')}
            onBrowser={() => setMode('browser')}
            onPortal={() => setMode('portal')}
            onGuest={() => setMode('guest')}
          />
        ) : (
          <SafariSteps site={site} />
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

/**
 * The ways in, as one simple list: the easiest first (tagged), Safari on iPhone/iPad, then any major
 * without signing in (the guest page; tagged new), except where that page lists no sections.
 */
function ChooseMethod({
  university,
  onChangeUniversity,
  onBrowser,
  onPortal,
  onGuest,
}: {
  university: University | null;
  onChangeUniversity: () => void;
  onBrowser: () => void;
  onPortal: () => void;
  onGuest: () => void;
}) {
  // Outside QU the two sign-in ways are untested with a student account.
  const trial = !!university && university.id !== QU_ID;
  // Al Baha (Banner): the sign-in way reads the student's registered timetable, in the app only.
  const timetable = !!university && importsTimetable(university);
  const trialTag = tr('تجريبي', 'Beta');
  // iPhone / iPad: «من Safari» needs the installed app's Safari extension to know the portal. An
  // over-the-air update can reach an install whose extension knows QU's only (lib/portal/safariSupport.ts).
  const [safariHosts, setSafariHosts] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (Platform.OS === 'ios' && trial) void safariExtensionHosts().then(setSafariHosts);
  }, [trial]);
  // Android has no browser way since Dec 14 2026 (Chrome's saved page lacks the instructor and the exam period).
  const browserWay =
    Platform.OS === 'ios' && !timetable && (!trial || (!!university && !!safariHosts?.has(portalHostOf(university))));
  // A university whose guest page lists no sections (lib/portal/universities.ts: signInOnly)
  const guestWay = !university?.signInOnly;
  const signInRef = useTourTarget(TOUR_TARGETS.impSignIn);
  const browserRef = useTourTarget(TOUR_TARGETS.impBrowser);
  const guestRef = useTourTarget(TOUR_TARGETS.impGuest);
  // «شاهد الشرح» under each way opens that way's how-to video in a sheet. The way is kept after
  // closing so the sheet fades out with its video still in it.
  const [videoWay, setVideoWay] = useState<ImportWay>('portal');
  const [videoOpen, setVideoOpen] = useState(false);
  const shownVideo = importVideo(videoWay);
  const videoOf = (way: ImportWay) => ({
    video: importVideo(way),
    onVideo: () => {
      setVideoWay(way);
      setVideoOpen(true);
    },
  });
  return (
    <>
      {university ? <ChosenUniversity university={university} onChange={onChangeUniversity} /> : null}
      <AppText size={12.5} weight="semibold" color={colors.faint} style={styles.chooseLabel}>
        {tr('اختر طريقة الاستيراد', 'Choose how to import')}
      </AppText>
      <View style={styles.methodGroup}>
        <MethodRow
          icon="university"
          title={tr('تسجيل الدخول هنا', 'Sign in here')}
          body={timetable ? tr('نستورد جدولك الدراسي مباشرة', 'We import your timetable right away') : tr('نستخرج مقرراتك مباشرة', 'We extract your courses right away')}
          tag={trial ? trialTag : tr('الأسهل', 'Easiest')}
          tagTone={trial ? 'warn' : 'ok'}
          onPress={onPortal}
          tourRef={signInRef}
          // The video shows QU's portal (MyQU, the offered courses): not Al Baha's timetable.
          {...(timetable ? {} : videoOf('portal'))}
        />
        {browserWay ? (
          <>
            <View style={styles.methodDivider} />
            <MethodRow
              icon="globe"
              title={tr('من Safari', 'From Safari')}
              body={tr('بدون تسجيل الدخول في التطبيق', 'Without signing in to the app')}
              tag={trial ? trialTag : undefined}
              tagTone="warn"
              onPress={onBrowser}
              tourRef={browserRef}
              {...videoOf('safari')}
            />
          </>
        ) : null}
        {guestWay ? (
          <>
            <View style={styles.methodDivider} />
            <MethodRow
              icon="book"
              title={tr('بدون تسجيل الدخول', 'Without signing in')}
              body={tr('اختر تخصصك ونجلب المقررات المطروحة', 'Pick your major, and we bring its offered courses')}
              tag={tr('جديد', 'New')}
              tagTone="accent"
              onPress={onGuest}
              tourRef={guestRef}
              {...videoOf('guest')}
            />
          </>
        ) : null}
      </View>
      {!guestWay && university ? (
        <View style={[styles.privacy, styles.chooseLabel, { flexDirection: row }]}>
          <Icon name="info" size={12} color={colors.faint} />
          <AppText size={11.5} color={colors.faint} style={styles.privacyText}>
            {timetable
              ? tr(
                  `نقرأ جدولك الدراسي المسجّل من بوابة ${university.name}، فتُضاف شعبك إلى الجدول مباشرة.`,
                  `We read your registered timetable from the ${university.nameEn} portal, so your sections go straight into the timetable.`,
                )
              : tr(
                  `${university.name} لا تعرض المقررات المطروحة إلا بعد تسجيل الدخول.`,
                  `${university.nameEn} shows its offered courses only after you sign in.`,
                )}
          </AppText>
        </View>
      ) : null}
      <View style={[styles.privacy, styles.chooseLabel, { flexDirection: row }]}>
        <Icon name="lock" size={12} color={colors.faint} />
        <AppText size={11.5} color={colors.faint} style={styles.privacyText}>
          {!guestWay && !browserWay
            ? tr('تسجّل دخولك في موقع الجامعة نفسه.', 'You sign in on the university website itself.')
            : !guestWay
              ? tr('في الطريقتين تسجّل دخولك في موقع الجامعة نفسه.', 'Either way, you sign in on the university website itself.')
              : browserWay
                ? tr('في أول طريقتين تسجّل دخولك في موقع الجامعة نفسه.', 'With the first two, you sign in on the university website itself.')
                : tr('في الطريقة الأولى تسجّل دخولك في موقع الجامعة نفسه.', 'With the first one, you sign in on the university website itself.')}
        </AppText>
      </View>
      {/* Al Baha: its own cards (its page and button names) */}
      <FeatureTour name="import" steps={timetable ? IMPORT_TIMETABLE_STEPS : undefined} />
      <VideoSheet videos={shownVideo ? [shownVideo] : []} visible={videoOpen} onClose={() => setVideoOpen(false)} />
    </>
  );
}

function MethodRow({
  icon,
  title,
  body,
  tag,
  tagTone = 'ok',
  onPress,
  tourRef,
  video,
  onVideo,
}: {
  icon: IconName;
  title: string;
  body: string;
  tag?: string;
  tagTone?: 'ok' | 'accent' | 'warn';
  onPress: () => void;
  /** The import tour points at each way in (components/AppTours.tsx). */
  tourRef?: Ref<ComponentRef<typeof View>>;
  /** This way's how-to video: a «شاهد الشرح» line under the description opens it. */
  video?: HowToVideo;
  onVideo?: () => void;
}) {
  const watch = tr('شاهد الشرح', 'Watch how');
  return (
    <Pressable
      ref={tourRef}
      collapsable={false}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={tag ? `${title}، ${tag}` : title}
      accessibilityHint={body}
      // The row reads as one element to VoiceOver/TalkBack, so the video is also a custom action on it.
      accessibilityActions={video && onVideo ? [{ name: 'video', label: watch }] : undefined}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'video') onVideo?.();
      }}
      style={({ pressed }) => [styles.methodRow, { flexDirection: row }, pressed && { backgroundColor: colors.surfaceMuted }]}>
      <View style={styles.methodIcon}>
        <Icon name={icon} size={18} color={colors.accent} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
          <AppText weight="semibold" size={14.5}>
            {title}
          </AppText>
          {tag ? <Tag label={tag} tone={tagTone} /> : null}
        </View>
        <AppText size={12} color={colors.muted}>
          {body}
        </AppText>
        {video && onVideo ? (
          <Pressable
            onPress={onVideo}
            hitSlop={{ top: 6, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={`${watch}: ${video.title}، ${video.duration}`}
            style={({ pressed }) => [styles.videoLink, { flexDirection: row, alignSelf: alignStart }, pressed && { opacity: 0.6 }]}>
            <Icon name="play" size={14} color={colors.accent} />
            <AppText size={12} weight="semibold" color={colors.accent}>
              {watch}
            </AppText>
            <AppText size={12} color={colors.faint}>
              ·
            </AppText>
            <AppText size={12} color={colors.faint}>
              {video.duration}
            </AppText>
          </Pressable>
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

/** Opens the courses page in the phone's browser (after the student signed in to the portal there). */
const openCoursesPage = (site: PortalSite) => {
  Linking.openURL(site.offeredUrl).catch(() => {});
};

/**
 * MyQU in the phone's browser. stu-gate opens the offered courses only for a student who came in
 * through MyQU's "بوابة الطالب" tile; opened straight, it shows its own login form instead.
 */
const openMyQu = () => {
  Linking.openURL(MYQU_LOGIN_URL).catch(() => {});
};

/** The step before the courses page in a browser: into stu-gate through MyQU, or into another university's portal. */
function SignInStep({ n, safari, site }: { n: number; safari: boolean; site: PortalSite }) {
  if (!site.isQu) {
    const name = tr(site.university.name, site.university.nameEn);
    return (
      <StepRow n={n} title={tr(`سجّل دخولك في بوابة ${name}`, `Sign in to the ${name} portal`)}>
        <Button
          label={safari ? tr('فتح البوابة في Safari', 'Open the portal in Safari') : tr('فتح البوابة في المتصفح', 'Open the portal in the browser')}
          icon="external"
          variant="soft"
          size="sm"
          onPress={() => (safari ? openCoursesPageInSafari(site) : openCoursesPage(site))}
        />
        <AppText size={12} color={colors.muted}>
          {tr(
            `تفتح صفحة تسجيل الدخول في ${site.host}، وبعد الدخول قد تظهر لك الصفحة الرئيسية للبوابة.`,
            `The sign-in page opens on ${site.host}; after signing in you may see the portal's home page.`,
          )}
        </AppText>
      </StepRow>
    );
  }
  return <MyQuStep n={n} safari={safari} />;
}

function MyQuStep({ n, safari }: { n: number; safari: boolean }) {
  return (
    <StepRow n={n} title={tr('سجّل دخولك في MyQU ثم اضغط «بوابة الطالب»', 'Sign in to MyQU, then tap “Student Portal”')}>
      <Button
        label={safari ? tr('فتح MyQU في Safari', 'Open MyQU in Safari') : tr('فتح MyQU في المتصفح', 'Open MyQU in the browser')}
        icon="external"
        variant="soft"
        size="sm"
        onPress={safari ? openMyQuInSafari : openMyQu}
      />
      <AppText size={12} color={colors.muted}>
        {tr(
          'صفحة المقررات تفتح بعد دخولك إلى بوابة الطالب من MyQU، وإلا تطلب منك تسجيل الدخول مرة أخرى.',
          'The courses page opens once you are in the Student Portal through MyQU; otherwise it asks you to sign in again.',
        )}
      </AppText>
    </StepRow>
  );
}

/**
 * iPhone: the share action and the extension exist only in Safari, but a plain link opens the
 * default browser (which may be Chrome). "x-safari-https://…" opens Safari on iOS 17 and later
 * (not documented by Apple); older iOS refuses it, and the plain link is used instead.
 */
const openCoursesPageInSafari = (site: PortalSite) => {
  Linking.openURL(`x-safari-${site.offeredUrl}`).catch(() => openCoursesPage(site));
};

const openMyQuInSafari = () => {
  Linking.openURL(`x-safari-${MYQU_LOGIN_URL}`).catch(openMyQu);
};

function SafariSteps({ site }: { site: PortalSite }) {
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    try {
      await Clipboard.setStringAsync(site.offeredUrl);
      setCopied(true);
    } catch {
      // Nothing to do: the button stays as it was.
    }
  };
  return (
    <View style={[styles.howCard, shadow]}>
      {site.isQu ? null : <TrialNote site={site} />}
      <SignInStep n={1} safari site={site} />
      <StepRow n={2} title={tr('ثم افتح صفحة المقررات المطروحة في Safari', 'Then open the offered courses page in Safari')}>
        <Button
          label={tr('فتح الصفحة في Safari', 'Open the page in Safari')}
          icon="external"
          variant="soft"
          size="sm"
          onPress={() => openCoursesPageInSafari(site)}
        />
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
      <StepRow n={3} title={tr('أرسل الصفحة إلى التطبيق بإحدى الطريقتين', 'Send the page to the app, either way')}>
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
              `إضافة Safari: اضغط زر «استيراد إلى QU Student» الذي يظهر أسفل صفحة المقررات. فعّل الإضافة مرة واحدة من: الإعدادات ← التطبيقات ← Safari ← الإضافات ← QU Student، واسمح لها بموقع ${site.host}.`,
              `Safari extension: tap the “Import to QU Student” button at the bottom of the courses page. Turn the extension on once in Settings → Apps → Safari → Extensions → QU Student, and allow it on ${site.host}.`,
            )}
          </AppText>
        </View>
      </StepRow>
      <StepRow
        n={4}
        title={tr('اضغط «فتح» عندما يسألك Safari، ويستورد التطبيق المقررات تلقائيًا', 'Tap “Open” when Safari asks, and the app imports the courses by itself')}
      />
      <PrivacyNote />
    </View>
  );
}

/**
 * «تجريبي»: the sign-in ways were built on QU's portal. Other universities run the same system, but
 * no student there has tried them yet: check the courses, and tell us if something is wrong.
 */
function TrialNote({ site }: { site: PortalSite }) {
  return (
    <View style={[styles.trial, { flexDirection: row }]}>
      <Icon name="alert" size={16} color={colors.clash} />
      <View style={{ flex: 1, gap: 4 }}>
        <AppText size={12.5} color={colors.text}>
          {tr(
            `تجريبي: لم نجرّب هذه الطريقة بحساب طالب في ${site.university.name} بعد. راجع مقرراتك بعد الاستيراد، وإن ظهر فيها خطأ فأخبرنا.`,
            `Beta: this way hasn't been tried with a student account at ${site.university.nameEn} yet. Check your courses after the import, and tell us if something is wrong.`,
          )}
        </AppText>
        <Pressable onPress={() => router.push('/feedback')} accessibilityRole="link" hitSlop={6}>
          <AppText size={12.5} weight="semibold" color={colors.accent}>
            {tr('أخبرنا', 'Tell us')}
          </AppText>
        </Pressable>
      </View>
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

/**
 * The portal inside the app: the student signs in (QU: through MyQU; elsewhere on the portal or the
 * university's sign-in site), then extracts the courses.
 */
function PortalImport({ site, onBack }: { site: PortalSite; onBack?: () => void }) {
  const win = useWindowDimensions();
  const short = win.height < SHORT_WINDOW;
  // Only a short window scrolls the panel; elsewhere it keeps its own height under the page.
  const PanelBody = short ? ScrollView : View;
  const { importCourses, replaceTimetable } = useAppData();
  /** Al Baha's portal: the student's registered timetable, straight into the timetable (nothing to pick) */
  const timetable = site.kind === 'timetable';
  const frame = useRef<WebFrameHandle>(null);
  const stepsRef = useTourTarget(TOUR_TARGETS.impSteps);
  const reloadRef = useTourTarget(TOUR_TARGETS.impReload);
  const [url, setUrl] = useState(site.startUrl);
  const [found, setFound] = useState(0);
  /** The page on screen says the student is signed in (MyQU's tiles, or stu-gate without its login form). */
  const [signedIn, setSignedIn] = useState(false);
  const [extracting, setExtracting] = useState(false);
  /** Timetable sections the last import no longer offers */
  const [lost, setLost] = useState<Course[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Course[] | null>(null);
  /** King Saud's portal: the section times being read, one by one, after the student tapped extract */
  const [times, setTimes] = useState<{ done: number; total: number } | null>(null);
  /** On the result: sections whose times the portal didn't give */
  const [timesNotice, setTimesNotice] = useState<string | undefined>(undefined);
  /** Stops the spinner when the page stops answering (navigated away, script blocked) */
  const watchdog = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const watch = (ms: number) => {
    clearTimeout(watchdog.current);
    watchdog.current = setTimeout(() => {
      setExtracting(false);
      setTimes(null);
    }, ms);
  };
  useEffect(() => () => clearTimeout(watchdog.current), []);
  /**
   * Offered courses load once the portal shows the student signed in: at QU after the button opened
   * MyQU's "بوابة الطالب"; elsewhere from the start (signing in usually ends on the portal's home).
   */
  // Not on a timetable portal: its main menu is where signing in ends anyway.
  const toOffered = useRef(!site.isQu && !timetable);

  const host = useMemo(() => {
    try {
      return new URL(url).hostname;
    } catch {
      return site.host;
    }
  }, [url, site.host]);

  // The address alone can't tell MyQU's home from its login page (both "/"), so the page's own report
  // wins. Other portals sign in on pages with all kinds of addresses: there the page's report decides.
  const step: Step = found > 0 ? 3 : signedIn || (site.isQu && !isLoginPage(url)) ? 2 : 1;

  const onMessage = (data: string) => {
    const msg = parsePortalMessage(data);
    if (!msg) return;
    if (msg.type === 'scan') {
      setFound(msg.count);
      setSignedIn(msg.signedIn);
      // The tile's link signs in over several stu-gate pages; going on before the last one would
      // cut that short and leave stu-gate's login form.
      if (msg.signedIn && toOffered.current && hostIs(msg.url, site.host)) {
        toOffered.current = false;
        if (msg.count === 0) frame.current?.load(site.offeredUrl);
      }
    }
    if (msg.type === 'studentPortal' && !msg.found) {
      toOffered.current = false;
      setError(
        tr(
          'سجّل دخولك في MyQU أولاً، ثم اضغط الزر. إن كنت سجّلت دخولك فافتح «بوابة الطالب» بنفسك.',
          'Sign in to MyQU first, then tap the button. If you are signed in, open “Student Portal” yourself.',
        ),
      );
    }
    if (msg.type === 'times') {
      setTimes({ done: msg.done, total: msg.total });
      // Each answer can take a while; only a long silence means the page stopped.
      watch(30000);
    }
    if (msg.type === 'courses') {
      clearTimeout(watchdog.current);
      setExtracting(false);
      setTimes(null);
      setTimesNotice(
        msg.missingTimes
          ? tr(
              `لم تعطنا البوابة أوقات ${sectionsLabel(msg.missingTimes)}، فأضفناها بدون أوقات.`,
              `The portal didn’t give the times of ${msg.missingTimes} sections, so they were added without times.`,
            )
          : undefined,
      );
      if (msg.courses.length === 0) {
        setError(
          timetable
            ? tr(
                'لم نجد جدولك في هذه الصفحة. افتح صفحة جدولك الدراسي من قائمة البوابة ثم حاول مرة أخرى.',
                'Your timetable isn’t on this page. Open your timetable from the portal’s menu and try again.',
              )
            : tr(
                'لم نجد مقررات في هذه الصفحة. افتح صفحة «المقررات المطروحة وفق الخطة» ثم حاول مرة أخرى.',
                'No courses found on this page. Open the “Offered courses by plan” page and try again.',
              ),
        );
        return;
      }
      setLost(importCourses(msg.courses));
      // The registered sections are the timetable (courses added by hand stay in it).
      if (timetable) replaceTimetable(msg.courses.map((c) => c.id));
      setResult(msg.courses);
    }
    if (msg.type === 'error') {
      clearTimeout(watchdog.current);
      setExtracting(false);
      setTimes(null);
      setError(tr('تعذّر استخراج المقررات من هذه الصفحة. حدّث الصفحة ثم حاول مرة أخرى.', 'Could not extract the courses from this page. Refresh the page and try again.'));
    }
  };

  const extract = () => {
    setError(null);
    setExtracting(true);
    frame.current?.inject(site.extractScript);
    // If the page never answers (navigated away, script blocked), stop the spinner.
    watch(8000);
  };

  // stu-gate only opens offered courses for a student who came in through MyQU's "بوابة الطالب";
  // straight from MyQU it shows its own login form. So from MyQU the button opens that tile first.
  const openOffered = () => {
    setError(null);
    if (site.isQu && isMyQuPage(url)) {
      toOffered.current = true;
      frame.current?.inject(OPEN_STUDENT_PORTAL_SCRIPT);
      return;
    }
    // Signed out, the portal sends the page to its login; once in, it opens by itself (toOffered).
    toOffered.current = !site.isQu && !timetable && !signedIn;
    frame.current?.load(site.offeredUrl);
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
          {/* Hidden sample data, as on the chooser (SAMPLE_HOLD_MS): the web preview opens straight here. */}
          <Pressable onLongPress={loadSample} delayLongPress={SAMPLE_HOLD_MS} accessibilityRole="header">
            <AppText weight="bold" size={15} align="center">
              {tr('استيراد من البوابة', 'Import from the portal')}
            </AppText>
          </Pressable>
          <View style={[styles.url, { flexDirection: row }]}>
            <Icon name="lock" size={11} color={colors.muted} />
            <AppText size={11} color={colors.muted}>
              {host}
            </AppText>
          </View>
        </View>
        <IconButton ref={reloadRef} icon="refresh" label={tr('إعادة تحميل الصفحة', 'Reload the page')} tone="muted" onPress={() => frame.current?.reload()} />
      </View>

      <View ref={stepsRef} collapsable={false} style={[styles.steps, { flexDirection: row }]} accessibilityLabel={tr('خطوات الاستيراد', 'Import steps')}>
        <StepPill
          n={1}
          label={site.isQu ? tr('الدخول في MyQU', 'Sign in to MyQU') : tr('تسجيل الدخول', 'Sign in')}
          state={step > 1 ? 'done' : 'current'}
        />
        <StepPill
          n={2}
          label={timetable ? tr('الجدول الدراسي', 'Your timetable') : tr('المقررات المطروحة', 'Offered courses')}
          state={step > 2 ? 'done' : step === 2 ? 'current' : 'todo'}
        />
        <StepPill n={3} label={tr('الاستخراج', 'Extract')} state={step === 3 ? 'current' : 'todo'} />
      </View>

      <View style={[styles.body, { flexDirection: short ? row : 'column' }]}>
      <View style={styles.webWrap}>
        <WebFrame
          ref={frame}
          uri={site.startUrl}
          injectedJavaScript={site.scanScript}
          onMessage={onMessage}
          onNavigation={(s) => {
            // The steps follow the page on screen: a load that never finishes (a redirect the
            // frame stopped) must not tick "signed in" while the login page is still showing.
            if (!s.loading) setUrl(s.url);
            else {
              setFound(0);
              setSignedIn(false);
            }
          }}
          allowUrl={site.allowUrl}
        />
      </View>

      <View style={[styles.panel, shadow, short && styles.panelSide]}>
        <PanelBody
          {...(short
            ? { style: styles.panelScroll, contentContainerStyle: styles.panelBody, showsVerticalScrollIndicator: false }
            : { style: styles.panelBody })}>
        {site.isQu || found > 0 ? null : <TrialNote site={site} />}
        {error ? (
          <View style={[styles.alert, { flexDirection: row }]}>
            <Icon name="alert" size={16} color={colors.clash} />
            <AppText size={12.5} color={colors.clash} style={{ flex: 1 }}>
              {error}
            </AppText>
          </View>
        ) : null}
        {times ? (
          <TimesProgress
            done={times.done}
            total={times.total}
            note={tr(
              'هذه الجامعة تعطي وقت كل شعبة على حدة، فنقرؤها من البوابة شعبةً شعبة.',
              'This university gives each section’s time on its own, so we read them from the portal one by one.',
            )}
          />
        ) : found > 0 ? (
          <>
            <View style={[styles.panelRow, { flexDirection: row }]}>
              <View style={styles.panelIcon}>
                <Icon name="calendar" size={22} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <AppText weight="bold" size={16}>
                  {timetable
                    ? tr(`وجدنا ${sectionsLabel(found)} في جدولك`, `Found ${found} sections in your timetable`)
                    : tr(`وجدنا ${sectionsLabel(found)} في هذه الصفحة`, `Found ${found} sections on this page`)}
                </AppText>
                <AppText size={12} color={colors.muted}>
                  {timetable
                    ? tr('الرمز والاسم والشعبة والأوقات والقاعات', 'Code, name, section, times and rooms')
                    : tr('الرمز والاسم والشعبة والأوقات والمدرّس وفترة الاختبار', 'Code, name, section, times, instructor and exam period')}
                </AppText>
              </View>
            </View>
            <Button
              label={timetable ? tr('استيراد الجدول', 'Import the timetable') : tr('استخراج المقررات', 'Extract courses')}
              icon="download"
              onPress={extract}
              loading={extracting}
            />
          </>
        ) : (
          <>
            <AppText size={13} color={colors.muted}>
              {timetable
                ? step === 1
                  ? tr(
                      `سجّل دخولك في بوابة ${site.university.name} بالرقم الجامعي والرمز السري، ثم افتح جدولك الدراسي من قائمة البوابة.`,
                      `Sign in to the ${site.university.nameEn} portal with your university number and PIN, then open your timetable from the portal's menu.`,
                    )
                  : tr(
                      'افتح جدولك الدراسي من قائمة البوابة. سيظهر زر الاستيراد عندما نجد جدولك.',
                      'Open your timetable from the portal’s menu. The import button appears once we find it.',
                    )
                : step === 1
                  ? site.isQu
                    ? tr(
                        'سجّل دخولك في MyQU باسم المستخدم أو عبر تطبيق نفاذ. بعد الدخول افتح صفحة المقررات المطروحة.',
                        'Sign in to MyQU with your username or through the Nafath app. Then open the offered courses page.',
                      )
                    : tr(
                        `سجّل دخولك في بوابة ${site.university.name}. بعد الدخول نفتح لك صفحة المقررات المطروحة.`,
                        `Sign in to the ${site.university.nameEn} portal. Once you're in, we open the offered courses page for you.`,
                      )
                  : tr(
                      'افتح صفحة «المقررات المطروحة وفق الخطة». سيظهر زر الاستخراج عندما نجد المقررات.',
                      'Open the “Offered courses by plan” page. The extract button appears once we find the courses.',
                    )}
            </AppText>
            <Button
              label={timetable ? tr('فتح القائمة الرئيسية', 'Open the main menu') : tr('فتح صفحة المقررات المطروحة', 'Open the offered courses page')}
              icon={timetable ? 'home' : 'calendar'}
              variant={step === 1 ? 'outline' : 'soft'}
              onPress={openOffered}
            />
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
          lost={lost}
          notice={timesNotice}
          placed={timetable}
          short={short}
          // Straight to the timetable to pick sections (wherever the import was opened from).
          onDone={() => router.dismissTo('/timetable')}
          onAgain={() => setResult(null)}
        />
      ) : (
        <FeatureTour name="importPortal" steps={timetable ? IMPORT_PORTAL_TIMETABLE_STEPS : undefined} />
      )}
    </SafeAreaView>
  );
}

/** True when the address is on this host. */
const hostIs = (url: string, host: string): boolean => {
  try {
    return new URL(url).hostname === host;
  } catch {
    return false;
  }
};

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
  trial: { gap: 8, padding: 10, borderRadius: 12, backgroundColor: colors.clashSoft, alignItems: 'flex-start' },
  privacy: { alignItems: 'center', gap: 6 },
  privacyText: { flex: 1 },
  chooseBody: { padding: 16, gap: 14 },
  chooseLabel: { paddingHorizontal: 6 },
  methodGroup: {
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  methodRow: { alignItems: 'center', gap: 12, padding: 14 },
  methodDivider: { height: 1, backgroundColor: colors.border },
  videoLink: { alignItems: 'center', gap: 4, marginTop: 4 },
  methodIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.accentTint,
    alignItems: 'center',
    justifyContent: 'center',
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
