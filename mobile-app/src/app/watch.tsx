/**
 * «مراقبة الشعب»: the section watch's own page, opened from the home screen (and by a tap on a watch
 * notification). One major for the whole page (lib/watchSource.ts): QU's public offered courses for a
 * campus, degree, major and term, read with no sign-in every 5 minutes (components/SectionWatcher.tsx,
 * and the server while the app is closed).
 *
 * - The list: the page's major and term («تغيير»), when it was last checked, and every watch — a whole
 *   course or one section — with its sections' open / closed state from the last read and the changes
 *   it tells about. A tap on one changes its alerts or stops it.
 * - «تغيير» / nothing watched yet: the university, then five empty fields (campus, degree, college,
 *   major, term: components/watch/WatchFields.tsx). Nothing is ever chosen for the student.
 * - «+»: the major's courses to tick (components/watch/WatchPicker.tsx), then «نبّهني عند» for what
 *   was just added.
 *
 * Watches don't depend on the timetable: a course is watched here whether or not it was imported.
 */
import { Redirect, router } from 'expo-router';
import { sectionWatchEnabled } from '@/lib/features';
import { useEffect, useState, type ComponentRef, type Ref } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { Button, IconButton, Tag } from '@/components/ui';
import { UniversityStep } from '@/components/swap/SwapChrome';
import { WatchChoices, eventsWords } from '@/components/watch/WatchChoices';
import { WatchFields, type MajorRead } from '@/components/watch/WatchFields';
import { WatchPicker, openClosedWords, type WatchTarget } from '@/components/watch/WatchPicker';
import { displayCode } from '@/lib/courseCode';
import { formatMeetingLines } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { GuestError, type GuestFailure } from '@/lib/portal/guest';
import { quCourses } from '@/lib/portal/quFast';
import { loadMajorPlan } from '@/lib/portal/offered';
import type { Plan } from '@/lib/portal/plans';
import { QU_ID, universityById } from '@/lib/portal/universities';
import { ensureReminderPermission } from '@/lib/reminders';
import { row } from '@/lib/rtl';
import { requestCheck, useWatchRead, useWatchStatus } from '@/lib/sectionAlerts';
import {
  COURSE_EVENTS,
  DEFAULT_EVENTS,
  SECTION_EVENTS,
  WATCH_INTERVAL_MS,
  sameTarget,
  sourceKey,
  watchKey,
  type Watch,
  type WatchEvent,
  type WatchSource,
} from '@/lib/sectionWatch';
import { useServerStatus } from '@/lib/serverWatch';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { loadWatchSource, setWatchSource, useWatchSource, watchSourceLoaded } from '@/lib/watchSource';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';
import { useAppData } from '@/store/AppData';

const QU = universityById(QU_ID)!;

type Step = 'university' | 'list' | 'fields' | 'pick';
type Load<T> = { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error'; failure: GuestFailure };
const failureOf = (e: unknown): GuestFailure => (e instanceof GuestError ? e.kind : 'portal');

/** "قبل 3 د" */
const agoWords = (ms: number): string => {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return tr('الآن', 'just now');
  if (min < 60) return tr(`قبل ${min} د`, `${min} min ago`);
  const h = Math.floor(min / 60);
  return tr(`قبل ${h} س`, `${h} h ago`);
};

/** The number in a section watch's key ("CS 222|51|theory" → "51"). */
const sectionNumber = (w: Watch): string => w.section?.split('|')[1] ?? '';

/** While the section watch is switched off (lib/features.ts), a link or a notification lands on Home. */
export default function WatchScreenRoute() {
  return sectionWatchEnabled() ? <WatchScreen /> : <Redirect href="/" />;
}

function WatchScreen() {
  const { watches, setWatch, setWatches } = useAppData();
  const source = useWatchSource();
  const [sourceReady, setSourceReady] = useState(watchSourceLoaded());
  useEffect(() => {
    void loadWatchSource().then(() => setSourceReady(true));
  }, []);
  const [chosen, setChosen] = useState<Step | null>(null);
  // With nothing watched, every visit starts at the university and empty filters (never chosen for the
  // student, not even from the last import).
  const step: Step | null = chosen ?? (sourceReady ? (source && watches.length ? 'list' : 'university') : null);
  // The list's tour (components/AppTours.tsx), once something is watched.
  const sourceRef = useTourTarget(TOUR_TARGETS.watchSource);
  const firstRef = useTourTarget(TOUR_TARGETS.watchFirst);
  const addRef = useTourTarget(TOUR_TARGETS.watchAdd);

  /** The page's courses for the picker (from the fields, or read for «+») */
  const [data, setData] = useState<{ key: string; load: Load<MajorRead> } | null>(null);
  const [plan, setPlan] = useState<{ key: string; plan: Plan | null } | null>(null);
  /** What was just ticked, waiting for «نبّهني عند» */
  const [pending, setPending] = useState<WatchTarget[] | null>(null);
  const [editing, setEditing] = useState<Watch | null>(null);
  const [attempt, setAttempt] = useState(0);

  const key = source ? sourceKey(source) : '';

  // «+» with no read of the page yet: read it.
  useEffect(() => {
    if (step !== 'pick' || !source || (data?.key === key && data.load.kind === 'ready')) return;
    let live = true;
    const p = { campus: source.campus, degree: source.degree, collegeId: source.collegeId, major: source.major, term: source.term };
    quCourses(p, source.campusLabel)
      .then(
        (value) => live && setData({ key, load: { kind: 'ready', value } }),
        (e) => live && setData({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, key, attempt]);

  // The major's study plan, for the picker's levels (none: one list).
  useEffect(() => {
    if (step !== 'pick' || !source || !source.degreeLabel || plan?.key === key) return;
    let live = true;
    void loadMajorPlan(
      QU,
      { campus: source.campus, degree: source.degree, collegeId: source.collegeId, major: source.major },
      { degreeLabel: source.degreeLabel, collegeName: source.collegeName ?? '' },
    ).then(
      (p) => live && setPlan({ key, plan: p }),
      () => live && setPlan({ key, plan: null }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, key]);

  const showPicker = (next: WatchSource, read: MajorRead) => {
    setWatchSource(next);
    setData({ key: sourceKey(next), load: { kind: 'ready', value: read } });
    setChosen('pick');
  };

  /** The picker's answer: the watches kept as they are, the new ones after «نبّهني عند». */
  const pickDone = async (targets: WatchTarget[]) => {
    const added = targets.filter((t) => !watches.some((w) => sameTarget(w, t)));
    if (added.length === 0) {
      setWatches(watches.filter((w) => targets.some((t) => sameTarget(w, t))));
      setChosen('list');
      return;
    }
    if (!(await ensureReminderPermission())) {
      appAlert(
        tr('الإشعارات غير مسموحة', 'Notifications are off'),
        tr(
          'اسمح لـ QU Student بإرسال الإشعارات من إعدادات الجهاز، ثم حاول مرة أخرى.',
          'Allow QU Student to send notifications in the device settings, then try again.',
        ),
        [
          { text: tr('حسناً', 'OK'), style: 'cancel' },
          { text: tr('الإعدادات', 'Settings'), onPress: () => void Linking.openSettings() },
        ],
      );
      return;
    }
    setPending(targets);
  };

  const saveNew = (events: WatchEvent[]) => {
    if (!pending) return;
    const next: Watch[] = pending.map((t) => {
      const had = watches.find((w) => sameTarget(w, t));
      if (had) return had;
      const own = t.section ? events.filter((e) => SECTION_EVENTS.includes(e)) : events;
      const picked = own.length ? own : [...DEFAULT_EVENTS];
      return t.section ? { code: t.code, section: t.section, name: t.name, events: picked } : { code: t.code, name: t.name, events: picked };
    });
    setWatches(next);
    setPending(null);
    setChosen('list');
    requestCheck();
  };

  if (step === null) return <SafeAreaView style={styles.screen} edges={['top', 'bottom']} />;

  if (step === 'university') {
    return (
      <UniversityStep
        title={tr('مراقبة الشعب', 'Section watch')}
        text={tr('ثم المقر والدرجة والكلية والتخصص والفصل، لتختار ما تراقبه.', 'Then the campus, degree, college, major and term, to choose what to watch.')}
        onBack={() => (source && watches.length ? setChosen('list') : router.back())}
        onPick={() => setChosen('fields')}
      />
    );
  }

  if (step === 'fields') {
    return <WatchFields onBack={() => setChosen('university')} onShow={showPicker} />;
  }

  if (step === 'pick' && source) {
    const load = data?.key === key ? data.load : { kind: 'loading' as const };
    // The alerts sheet offers what fits what was just added: a single section has no «شعبة جديدة».
    const added = pending?.filter((t) => !watches.some((w) => sameTarget(w, t))) ?? [];
    const addedCourses = added.some((t) => !t.section);
    const addedSections = added.some((t) => !!t.section);
    if (load.kind === 'ready') {
      return (
        <>
          <WatchPicker
            majorLabel={source.majorLabel ?? source.major}
            termLabel={source.termLabel ?? (load.value.terms.find((t) => t.value === load.value.term)?.label || tr('الفصل الحالي', 'Current term'))}
            courses={load.value.courses}
            plan={!source.degreeLabel ? null : plan?.key === key ? plan.plan : undefined}
            watches={watches}
            onBack={() => setChosen(watches.length ? 'list' : 'fields')}
            onDone={(t) => void pickDone(t)}
          />
          <PickerSheet visible={!!pending} title={tr('التنبيهات', 'Alerts')} onClose={() => setPending(null)}>
            <WatchChoices
              key={addedCourses ? (addedSections ? 'both' : 'courses') : 'sections'}
              subtitle={tr('لكل ما اخترته الآن، ويمكنك تغييره لكل مقرر لاحقاً.', 'For everything you just picked; change it for each one later.')}
              kind={addedCourses ? 'course' : 'section'}
              choices={addedCourses ? COURSE_EVENTS : SECTION_EVENTS}
              initial={DEFAULT_EVENTS}
              on={false}
              saveLabel={tr('تشغيل التنبيهات', 'Turn on alerts')}
              courseOnly={addedCourses && addedSections ? COURSE_EVENTS.filter((e) => !SECTION_EVENTS.includes(e)) : undefined}
              onSave={saveNew}
            />
          </PickerSheet>
        </>
      );
    }
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
        <Header title={tr('اختر ما تراقبه', 'Choose what to watch')} onBack={() => setChosen(watches.length ? 'list' : 'fields')} />
        <View style={styles.center}>
          {load.kind === 'error' ? (
            <>
              <AppText size={13.5} color={colors.danger} align="center">
                {tr('تعذّر قراءة صفحة الجامعة. حاول مرة أخرى بعد قليل.', 'Could not read the university’s page. Try again in a moment.')}
              </AppText>
              <Button
                label={tr('إعادة المحاولة', 'Try again')}
                icon="refresh"
                variant="outline"
                onPress={() => {
                  setData(null);
                  setAttempt((n) => n + 1);
                }}
              />
            </>
          ) : (
            <AppText size={13.5} color={colors.muted}>
              {tr('جارٍ جلب المقررات…', 'Getting the courses…')}
            </AppText>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <Header
        title={tr('مراقبة الشعب', 'Section watch')}
        onBack={() => router.back()}
        onAdd={() => setChosen(source ? 'pick' : 'university')}
        addRef={addRef}
      />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body}>
        {source ? <SourceCard source={source} onChange={() => setChosen('university')} tourRef={sourceRef} /> : null}
        {watches.length ? <StatusLine /> : null}
        {watches.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Icon name="bell" size={26} color={colors.accent} />
            </View>
            <AppText size={15} weight="bold" align="center">
              {tr('راقب الشعب التي تهمّك', 'Watch the sections you care about')}
            </AppText>
            <AppText size={13} color={colors.muted} align="center">
              {tr(
                'اختر مقرراً كاملاً أو شعبة منه، ونخبرك عندما تُفتح أو تُغلق، حتى والتطبيق مغلق.',
                'Pick a whole course or one of its sections, and we tell you when it opens or closes, even with the app closed.',
              )}
            </AppText>
            <Button label={tr('اختر ما تراقبه', 'Choose what to watch')} icon="plus" onPress={() => setChosen(source ? 'pick' : 'university')} />
          </View>
        ) : (
          watches.map((w, i) => (
            <WatchCard key={`${w.code}|${w.section ?? ''}`} watch={w} onPress={() => setEditing(w)} tourRef={i === 0 ? firstRef : undefined} />
          ))
        )}
      </ScrollView>

      <PickerSheet
        visible={!!editing}
        title={editing ? (editing.section ? tr(`تنبيهات الشعبة ${sectionNumber(editing)}`, `Section ${sectionNumber(editing)} alerts`) : tr(`تنبيهات ${displayCode(editing.code)}`, `${displayCode(editing.code)} alerts`)) : ''}
        onClose={() => setEditing(null)}>
        {editing ? (
          <WatchChoices
            key={`${editing.code}|${editing.section ?? ''}`}
            subtitle={[displayCode(editing.code), editing.name].filter(Boolean).join(' · ')}
            kind={editing.section ? 'section' : 'course'}
            choices={editing.section ? SECTION_EVENTS : COURSE_EVENTS}
            initial={editing.events}
            on
            onSave={(events) => {
              setWatch(editing, events);
              setEditing(null);
            }}
          />
        ) : null}
      </PickerSheet>
      {watches.length ? <FeatureTour name="watch" /> : null}
    </SafeAreaView>
  );
}

type ViewRef = Ref<ComponentRef<typeof View>>;

function Header({ title, onBack, onAdd, addRef }: { title: string; onBack: () => void; onAdd?: () => void; addRef?: ViewRef }) {
  return (
    <View style={[styles.top, { flexDirection: row }]}>
      <IconButton icon="back" label={tr('رجوع', 'Back')} tone="muted" onPress={onBack} />
      <AppText weight="bold" size={15} align="center" style={{ flex: 1 }} accessibilityRole="header">
        {title}
      </AppText>
      {onAdd ? <IconButton ref={addRef} icon="plus" label={tr('إضافة', 'Add')} tone="soft" onPress={onAdd} /> : <View style={{ width: 40 }} />}
    </View>
  );
}

function SourceCard({ source, onChange, tourRef }: { source: WatchSource; onChange: () => void; tourRef?: ViewRef }) {
  return (
    <View ref={tourRef} collapsable={false} style={[styles.card, styles.sourceCard, { flexDirection: row }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText size={14} weight="semibold" numberOfLines={2}>
          {[source.majorLabel ?? source.major, source.termLabel ?? (source.term ? null : tr('أحدث فصل', 'Latest term'))].filter(Boolean).join(' · ')}
        </AppText>
        <AppText size={12} color={colors.muted} numberOfLines={1}>
          {[source.campusLabel, source.degreeLabel].filter(Boolean).join(' · ')}
        </AppText>
      </View>
      <Pressable onPress={onChange} accessibilityRole="button" hitSlop={8}>
        <AppText size={13} weight="semibold" color={colors.accent}>
          {tr('تغيير', 'Change')}
        </AppText>
      </Pressable>
    </View>
  );
}

function StatusLine() {
  const status = useWatchStatus();
  const server = useServerStatus();
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const now = Math.max(clock, status.lastRead ?? 0);
  const every = Math.round(WATCH_INTERVAL_MS / 60_000);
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
      <AppText size={12} color={colors.accentDark} style={{ flex: 1 }}>
        {[
          state,
          server.state === 'ok'
            ? tr(`كل ${every} دقائق حتى والتطبيق مغلق`, `Every ${every} minutes, even with the app closed`)
            : tr(`كل ${every} دقائق والتطبيق مفتوح`, `Every ${every} minutes while the app is open`),
        ]
          .filter(Boolean)
          .join(' · ')}
      </AppText>
    </View>
  );
}

function WatchCard({ watch, onPress, tourRef }: { watch: Watch; onPress: () => void; tourRef?: ViewRef }) {
  const read = useWatchRead();
  const code = displayCode(watch.code);
  const ofCourse: Course[] = read ? read.sections.filter((c) => displayCode(c.code) === code) : [];
  const status = useWatchStatus();
  const one = watch.section ? ofCourse.find((c) => watchKey(c) === watch.section) : undefined;
  // A course watched since the last read isn't in it yet: only said once a read has looked for it.
  const missing = !!read && status.state !== 'checking' && (watch.section ? !one : ofCourse.length === 0);
  const title = watch.section ? tr(`${code} · الشعبة ${sectionNumber(watch)}`, `${code} · Section ${sectionNumber(watch)}`) : tr(`${code} · كل الشعب`, `${code} · All sections`);
  return (
    <Pressable
      ref={tourRef}
      collapsable={false}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={tr('تعديل التنبيهات أو إيقاف المراقبة', 'Change the alerts or stop watching')}
      style={({ pressed }) => [styles.card, styles.watchCard, pressed && { backgroundColor: colors.surfaceMuted }]}>
      <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
        <AppText size={14} weight="bold" style={{ flex: 1 }} numberOfLines={1}>
          {title}
        </AppText>
        <Icon name="more" size={18} color={colors.faint} />
      </View>
      {watch.name ? (
        <AppText size={12.5} color={colors.muted} numberOfLines={1}>
          {watch.name}
        </AppText>
      ) : null}
      <View style={[styles.tags, { flexDirection: row }]}>
        {missing ? (
          <Tag label={tr('ليست في صفحة هذا التخصص', 'Not on this major’s page')} tone="warn" />
        ) : watch.section && one ? (
          <>
            {one.status === 'open' ? <Tag label={tr('مفتوحة', 'Open')} tone="ok" /> : one.status === 'closed' ? <Tag label={tr('مغلقة', 'Closed')} tone="danger" /> : null}
            <AppText size={11.5} color={colors.muted} numberOfLines={1} style={{ flexShrink: 1 }}>
              {formatMeetingLines(one).join(tr('، ', ', '))}
            </AppText>
          </>
        ) : ofCourse.length ? (
          <>
            {ofCourse.some((c) => c.status === 'open') ? <Tag label={tr(`${ofCourse.filter((c) => c.status === 'open').length} مفتوحة`, `${ofCourse.filter((c) => c.status === 'open').length} open`)} tone="ok" /> : null}
            {ofCourse.some((c) => c.status === 'closed') ? <Tag label={tr(`${ofCourse.filter((c) => c.status === 'closed').length} مغلقة`, `${ofCourse.filter((c) => c.status === 'closed').length} closed`)} tone="danger" /> : null}
            {!openClosedWords(ofCourse) ? <Tag label={tr(`${ofCourse.length} شعبة`, `${ofCourse.length} sections`)} tone="muted" /> : null}
          </>
        ) : null}
      </View>
      {watch.section && one && !missing ? (
        // Who teaches the section, as the last read of the page shows it (the student's question
        // behind «تغيّر المدرّس»).
        <View style={{ flexDirection: row, alignItems: 'center', gap: 6 }}>
          <Icon name="user" size={13} color={colors.muted} />
          <AppText size={12} color={one.instructor ? colors.text : colors.muted} numberOfLines={1} style={{ flexShrink: 1 }}>
            {one.instructor || tr('المدرّس غير محدد', 'No instructor yet')}
          </AppText>
        </View>
      ) : null}
      <View style={{ flexDirection: row }}>
        <Tag label={eventsWords(watch.events)} tone="accent" />
      </View>
    </Pressable>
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
  body: { padding: 16, gap: 10 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  card: { borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  sourceCard: { alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  watchCard: { gap: 6, paddingHorizontal: 14, paddingVertical: 12 },
  tags: { alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  line: { alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.accentTint },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 32, paddingHorizontal: 16 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.accentTint, alignItems: 'center', justifyContent: 'center' },
});
