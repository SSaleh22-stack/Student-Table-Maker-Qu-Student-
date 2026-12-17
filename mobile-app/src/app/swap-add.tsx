/**
 * «طلب تبديل جديد» (app/swap.tsx «+»): where (the campus, and the major whose offered sections to
 * pick from), the section wanted, the student's own section (optional), and a WhatsApp number.
 *
 * Sections come from QU's public offered courses page for the major (latest term; the server's backup
 * copy when QU can't be read), or are typed by hand when missing. The degree, college and major start
 * empty every time (never chosen for the student); only the WhatsApp number is remembered. The
 * request keeps the college, for the list's filter.
 */
import { Redirect, router } from 'expo-router';
import { swapEnabled } from '@/lib/features';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, TextInput, View } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Field, Note, OptionSheet, failureText } from '@/components/GuestImport';
import { SafeAreaView } from '@/components/SafeAreaView';
import { CoursePicker, groupCourses, ManualEntry, OwnSectionPicker, sectionOf } from '@/components/swap/SectionPicker';
import { Header, SectionLabel, swapFailureText, swapStyles as styles } from '@/components/swap/SwapChrome';
import { sectionWhen } from '@/components/swap/SwapParts';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { Button } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { KEYBOARD_BEHAVIOR } from '@/lib/layout';
import { GuestError, type GuestCollege, type GuestFailure, type GuestLists, type GuestMajor } from '@/lib/portal/guest';
import { quCoursesQuick, quLists, quMajors } from '@/lib/portal/quFast';
import { QU_ID, universityById } from '@/lib/portal/universities';
import { ensureReminderPermission } from '@/lib/reminders';
import { textStart } from '@/lib/rtl';
import { addSwap, loadPlace, loadPrefs, refreshSwaps, savePrefs, SwapError, type SwapMajor } from '@/lib/swapApi';
import { cleanWhatsApp, type SwapPlace, type SwapSection } from '@/lib/swaps';
import { colors, fonts } from '@/lib/theme';
import type { Course } from '@/lib/types';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';

const QU = universityById(QU_ID)!;

type Load<T> = { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error'; failure: GuestFailure };
const failureOf = (e: unknown): GuestFailure => (e instanceof GuestError ? e.kind : 'portal');
const majorKey = (m: SwapMajor) => `${m.degree}|${m.collegeId}|${m.major}`;

type Sheet = 'degree' | 'college' | 'major' | 'want' | 'wantManual' | 'has' | 'hasManual' | null;

/** While section swaps is switched off (lib/features.ts), a link or a notification lands on Home. */
export default function SwapAddScreenRoute() {
  return swapEnabled() ? <SwapAddScreen /> : <Redirect href="/" />;
}

function SwapAddScreen() {
  const [place, setPlace] = useState<SwapPlace | null>(null);
  // «الدرجة العلمية» → «الكلية» → «التخصص»: all empty at first, the student picks each (never chosen for them).
  const [degree, setDegree] = useState('');
  const [collegeId, setCollegeId] = useState('');
  const [majorName, setMajorName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const whereRef = useTourTarget(TOUR_TARGETS.saddWhere);
  const sectionsRef = useTourTarget(TOUR_TARGETS.saddSections);
  const postRef = useTourTarget(TOUR_TARGETS.saddPost);
  const [ready, setReady] = useState(false);

  const [course, setCourse] = useState<{ code: string; name?: string } | null>(null);
  const [want, setWant] = useState<SwapSection | null>(null);
  const [has, setHas] = useState<SwapSection | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);

  // The campus (from the list), and the WhatsApp number used last time (the student's own).
  useEffect(() => {
    void (async () => {
      const [p, prefs] = await Promise.all([loadPlace(), loadPrefs()]);
      if (!p) {
        router.back();
        return;
      }
      setPlace(p);
      setWhatsapp(prefs.whatsapp ? `0${prefs.whatsapp.slice(3)}` : '');
      setReady(true);
    })();
  }, []);

  // The degree list.
  const [lists, setLists] = useState<Load<GuestLists>>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    quLists()
      .then(
        (value) => live && setLists({ kind: 'ready', value }),
        (e) => live && setLists({ kind: 'error', failure: failureOf(e) }),
      );
    return () => {
      live = false;
    };
  }, []);

  // The majors of the degree being chosen.
  const [majors, setMajors] = useState<{ key: string; load: Load<{ colleges: GuestCollege[]; majors: GuestMajor[] }> } | null>(null);
  useEffect(() => {
    if (!place || !degree) return;
    let live = true;
    const key = `${place.campus}|${degree}`;
    quMajors(place.campus, degree)
      .then(
        (value) => live && setMajors({ key, load: { kind: 'ready', value } }),
        (e) => live && setMajors({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
  }, [place, degree]);

  const majorsLoad = place && degree && majors?.key === `${place.campus}|${degree}` ? majors.load : null;
  const majorsReady = majorsLoad?.kind === 'ready' ? majorsLoad.value : null;
  const degreeLabel = lists.kind === 'ready' ? lists.value.degrees.find((d) => d.value === degree)?.label : undefined;
  const college = majorsReady?.colleges.find((c) => c.id === collegeId);
  const majorOptions = useMemo(() => (majorsReady && collegeId ? majorsReady.majors.filter((m) => m.collegeId === collegeId) : []), [majorsReady, collegeId]);
  const major = useMemo<SwapMajor | null>(() => {
    const m = majorOptions.find((x) => x.name === majorName);
    return degree && college && m ? { degree, collegeId, major: m.name, degreeLabel, collegeName: college.name, majorLabel: m.label ?? m.name } : null;
  }, [degree, college, collegeId, majorName, majorOptions, degreeLabel]);
  /** A change higher up empties what depends on it. */
  const clearSections = () => {
    setCourse(null);
    setWant(null);
    setHas(null);
  };

  // The major's offered sections (latest term).
  const [courses, setCourses] = useState<{ key: string; load: Load<Course[]> } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!place || !major) return;
    let live = true;
    const key = majorKey(major);
    const p = { campus: place.campus, degree: major.degree, collegeId: major.collegeId, major: major.major, term: '' };
    quCoursesQuick(p, place.campusLabel)
      .then((r) => r.courses)
      .then(
        (value) => live && setCourses({ key, load: { kind: 'ready', value } }),
        (e) => live && setCourses({ key, load: { kind: 'error', failure: failureOf(e) } }),
      );
    return () => {
      live = false;
    };
  }, [place, major, attempt]);

  const load = major && courses?.key === majorKey(major) ? courses.load : null;
  const groups = useMemo(() => (load?.kind === 'ready' ? groupCourses(load.value) : []), [load]);
  const ofCourse = course ? (groups.find((g) => g.code === course.code)?.sections ?? []) : [];

  const number = cleanWhatsApp(whatsapp);
  const canPost = !!course && !!want && !!number;

  const publish = async () => {
    setTried(true);
    if (!place || !course || !want || !number) return;
    setSaving(true);
    // Match notifications need the permission; the request is posted either way.
    await ensureReminderPermission().catch(() => false);
    try {
      await addSwap(place, { code: course.code, name: course.name, college: college?.name, want, has, whatsapp: number });
      await savePrefs({ whatsapp: number });
      void refreshSwaps(place);
      router.back();
    } catch (e) {
      appAlert(tr('تعذّر نشر الطلب', 'Couldn’t post the request'), swapFailureText(e instanceof SwapError ? e.kind : 'network'));
    } finally {
      setSaving(false);
    }
  };

  if (!ready || !place) return <SafeAreaView style={styles.screen} edges={['top', 'bottom']} />;

  const wantText = course && want ? [tr(`الشعبة ${want.num}`, `Section ${want.num}`) + ` · ${course.code}`, sectionWhen(want)].filter(Boolean).join('\n') : tr('اختر المقرر والشعبة', 'Choose the course and section');
  const hasText = has ? [tr(`الشعبة ${has.num}`, `Section ${has.num}`), sectionWhen(has)].filter(Boolean).join('\n') : course ? tr('لا أملك شعبة', 'I have no section') : tr('اختياري', 'Optional');

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <Header title={tr('طلب تبديل جديد', 'New swap request')} onBack={() => router.back()} />
      {/* The WhatsApp field is near the end: the form moves up over the keyboard. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={KEYBOARD_BEHAVIOR}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <SectionLabel>{tr('أين', 'Where')}</SectionLabel>
        <View ref={whereRef} collapsable={false} style={styles.group}>
          <Field icon="mapPin" label={tr('المقر', 'Campus')} value={[tr(QU.name, QU.nameEn), place.campusLabel].filter(Boolean).join(' · ')} disabled onPress={() => {}} />
          <View style={styles.divider} />
          <Field
            icon="layers"
            label={tr('الدرجة العلمية', 'Degree')}
            value={degreeLabel ?? (lists.kind === 'loading' ? tr('جارٍ التحميل…', 'Loading…') : tr('اختر الدرجة العلمية', 'Choose the degree'))}
            placeholder={!degreeLabel}
            disabled={lists.kind !== 'ready'}
            onPress={() => setSheet('degree')}
          />
          <View style={styles.divider} />
          <Field
            icon="university"
            label={tr('الكلية', 'College')}
            value={
              college?.name ??
              (!degree
                ? tr('اختر الدرجة أولًا', 'Choose the degree first')
                : majorsLoad?.kind === 'error'
                  ? failureText(majorsLoad.failure)
                  : majorsReady
                    ? majorsReady.colleges.length
                      ? tr('اختر الكلية', 'Choose the college')
                      : tr('لا توجد كليات لهذا المقر والدرجة', 'No colleges for this campus and degree')
                    : tr('جارٍ التحميل…', 'Loading…'))
            }
            placeholder={!college}
            disabled={!majorsReady?.colleges.length}
            onPress={() => setSheet('college')}
          />
          <View style={styles.divider} />
          <Field
            icon="book"
            label={tr('التخصص', 'Major')}
            value={major ? (major.majorLabel ?? major.major) : college ? tr('اختر التخصص', 'Choose the major') : tr('اختر الكلية أولًا', 'Choose the college first')}
            placeholder={!major}
            disabled={!majorOptions.length}
            onPress={() => setSheet('major')}
          />
        </View>
        {major && load?.kind === 'error' ? (
          <>
            <Note icon={load.failure === 'network' ? 'wifi' : 'alert'} tone="danger">
              {failureText(load.failure)}
            </Note>
            <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" variant="outline" size="sm" onPress={() => {
                setCourses(null);
                setAttempt((n) => n + 1);
              }}
            />
          </>
        ) : null}

        <SectionLabel>{tr('الشعب', 'Sections')}</SectionLabel>
        <View ref={sectionsRef} collapsable={false} style={[styles.group, tried && !want && { borderColor: colors.danger }]}>
          <Field icon="swap" label={tr('الشعبة التي تريدها', 'The section you want')} value={wantText} placeholder={!want} onPress={() => setSheet(major ? 'want' : 'wantManual')} />
          <View style={styles.divider} />
          <Field icon="user" label={tr('شعبتك الحالية', 'Your current section')} value={hasText} placeholder={!has} disabled={!course} onPress={() => setSheet(ofCourse.length ? 'has' : 'hasManual')} />
        </View>
        {!major ? (
          <AppText size={12} color={colors.faint} style={{ paddingHorizontal: 6 }}>
            {tr('اختر تخصصك لتختار من شعب مقرراته، أو أدخل الشعبة يدويًا.', 'Choose your major to pick from its sections, or type the section by hand.')}
          </AppText>
        ) : (
          <AppText size={12} color={colors.faint} style={{ paddingHorizontal: 6 }}>
            {tr('اترك «شعبتك الحالية» فارغة إن لم تكن مسجّلًا في المقرر.', 'Leave “your current section” empty if you aren’t registered in the course.')}
          </AppText>
        )}

        <SectionLabel>{tr('للتواصل', 'Contact')}</SectionLabel>
        <View style={[styles.group, { padding: 14, gap: 6 }]}>
          <AppText size={12.5} weight="semibold" color={colors.muted}>
            {tr('رقم واتساب', 'WhatsApp number')}
          </AppText>
          <TextInput
            value={whatsapp}
            onChangeText={setWhatsapp}
            placeholder="05XXXXXXXX"
            placeholderTextColor={colors.placeholder}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            style={{
              height: 48,
              paddingHorizontal: 14,
              borderRadius: 12,
              backgroundColor: colors.inputBg,
              borderWidth: 1,
              borderColor: tried && !number ? colors.danger : colors.border,
              fontSize: 15,
              color: colors.text,
              fontFamily: fonts.medium,
              textAlign: textStart,
            }}
          />
          <AppText size={11.5} color={tried && !number ? colors.danger : colors.faint}>
            {tried && !number
              ? tr('اكتب رقم جوال سعودي، مثل 0551234567', 'Type a Saudi mobile number, like 0551234567')
              : tr('يظهر عند الضغط على «واتساب» في طلبك فقط. نحفظه لطلباتك القادمة.', 'Shown only when someone taps “WhatsApp” on your request. Kept for your next requests.')}
          </AppText>
        </View>
        <Note icon="info">{tr('يختفي طلبك بعد 45 يومًا، أو عند «تم التبديل» أو الحذف من «طلباتي».', 'Your request disappears after 45 days, or when you mark it swapped or delete it in “Mine”.')}</Note>
        {tried && !want ? (
          <AppText size={12.5} color={colors.danger} style={{ paddingHorizontal: 6 }}>
            {tr('اختر الشعبة التي تريدها.', 'Choose the section you want.')}
          </AppText>
        ) : null}
      </ScrollView>
      <View style={styles.bottom}>
        <Button ref={postRef} label={tr('نشر الطلب', 'Post the request')} icon="check" loading={saving} disabled={tried && !canPost} onPress={() => void publish()} />
      </View>
      </KeyboardAvoidingView>

      {/* «الدرجة العلمية» → «الكلية» → «التخصص»: a change empties what comes after it. */}
      <OptionSheet
        visible={sheet === 'degree'}
        title={tr('الدرجة العلمية', 'Degree')}
        options={lists.kind === 'ready' ? lists.value.degrees : []}
        value={degree}
        onPick={(v) => {
          if (v === degree) return;
          setDegree(v);
          setMajors(null);
          setCollegeId('');
          setMajorName('');
          clearSections();
        }}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === 'college'}
        title={tr('الكلية', 'College')}
        options={(majorsReady?.colleges ?? []).map((c) => ({ value: c.id, label: c.name }))}
        value={collegeId}
        onPick={(v) => {
          if (v === collegeId) return;
          setCollegeId(v);
          setMajorName('');
          clearSections();
        }}
        onClose={() => setSheet(null)}
      />
      <OptionSheet
        visible={sheet === 'major'}
        title={tr('التخصص', 'Major')}
        options={majorOptions.map((m) => ({ value: m.name, label: m.label ?? m.name }))}
        value={majorName}
        onPick={(v) => {
          if (v === majorName) return;
          setMajorName(v);
          clearSections();
        }}
        onClose={() => setSheet(null)}
      />

      {/* The section wanted: the major's offered list, or typed by hand. */}
      <PickerSheet visible={sheet === 'want'} title={tr('الشعبة التي تريدها', 'The section you want')} onClose={() => setSheet(null)} closeLabel={tr('إغلاق', 'Close')}>
        {load?.kind === 'ready' ? (
          <CoursePicker
            groups={groups}
            value={course && want ? { code: course.code, num: want.num } : null}
            onPick={(g, c) => {
              if (course?.code !== g.code) setHas(null);
              setCourse({ code: g.code, name: g.name });
              setWant(sectionOf(c));
              if (has?.num === c.section) setHas(null);
              setSheet(null);
            }}
            onManual={() => {
              setSheet(null);
              setTimeout(() => setSheet('wantManual'), 350);
            }}
          />
        ) : (
          <View style={{ paddingVertical: 24, gap: 12 }}>
            {load?.kind === 'error' ? (
              <Note icon="alert" tone="danger">
                {failureText(load.failure)}
              </Note>
            ) : (
              <AppText size={13.5} color={colors.muted} align="center">
                {tr('جارٍ جلب المقررات…', 'Getting the courses…')}
              </AppText>
            )}
            <Button
              label={tr('إدخال يدوي', 'Type it by hand')}
              variant="outline"
              icon="pen"
              onPress={() => {
                setSheet(null);
                setTimeout(() => setSheet('wantManual'), 350);
              }}
            />
          </View>
        )}
      </PickerSheet>
      <PickerSheet visible={sheet === 'wantManual'} title={tr('إدخال يدوي', 'Type it by hand')} onClose={() => setSheet(null)}>
        <ManualEntry
          onDone={(code, num) => {
            const g = groups.find((x) => x.code === code);
            const offered = g?.sections.find((s) => s.section === num);
            if (course?.code !== code) setHas(null);
            setCourse({ code, name: g?.name });
            setWant(offered ? sectionOf(offered) : { num });
            if (has?.num === num) setHas(null);
            setSheet(null);
          }}
        />
      </PickerSheet>

      {/* The student's own section: the course's other sections, none, or typed. */}
      <PickerSheet visible={sheet === 'has'} title={tr('شعبتك الحالية', 'Your current section')} onClose={() => setSheet(null)} closeLabel={tr('إغلاق', 'Close')}>
        <OwnSectionPicker
          sections={ofCourse}
          wanted={want?.num ?? ''}
          value={has?.num ?? null}
          onPick={(c) => {
            setHas(sectionOf(c));
            setSheet(null);
          }}
          onNone={() => {
            setHas(null);
            setSheet(null);
          }}
          onManual={() => {
            setSheet(null);
            setTimeout(() => setSheet('hasManual'), 350);
          }}
        />
      </PickerSheet>
      <PickerSheet visible={sheet === 'hasManual'} title={tr('شعبتك الحالية', 'Your current section')} onClose={() => setSheet(null)}>
        {course ? (
          <ManualEntry
            code={course.code}
            onDone={(_code, num) => {
              if (num === want?.num) {
                appAlert(tr('نفس الشعبة', 'Same section'), tr('هذه هي الشعبة التي تريدها.', 'That is the section you want.'));
                return;
              }
              const offered = ofCourse.find((s) => s.section === num);
              setHas(offered ? sectionOf(offered) : { num });
              setSheet(null);
            }}
          />
        ) : null}
      </PickerSheet>
      <FeatureTour name="swapAdd" />
    </SafeAreaView>
  );
}
