/**
 * «تبديل الشعب»: students of one campus post section swaps and reach each other on WhatsApp
 * (lib/swaps.ts has the rules, lib/swapApi.ts the server). Opened from the home screen and by a tap
 * from «طلباتي». Designed in Figma first ("QU Student — Swap sections", pages "Swap sections" and
 * "Swap and watch v2").
 *
 * - Every visit: the university (Qassim only for now), then the campus (مقر), from QU's public
 *   offered courses page (the server's backup copy when QU can't be read). Nothing is pre-chosen.
 * - The list: all the campus's open requests, each naming its college. The filter icon narrows them
 *   by college and course (components/swap/SwapFilter.tsx). Those that suit the phone's own
 *   requests come first («تبديل مباشر», «يعرض الشعبة التي تريدها»); «تناسبني» shows only them.
 *   «واتساب» opens a chat with a ready message; «إبلاغ» reports a fake one (3 reports hide it).
 * - «+» adds a request (app/swap-add.tsx); «طلباتي» lists the phone's own (app/swap-mine.tsx).
 */
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { swapEnabled } from '@/lib/features';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Note, failureText } from '@/components/GuestImport';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Header, SearchBox, SectionLabel, swapFailureText, swapStyles, UniversityStep } from '@/components/swap/SwapChrome';
import { NO_FILTER, passes, SwapFilterSheet, type SwapFilterValue } from '@/components/swap/SwapFilter';
import { PlaceCard, SwapCard } from '@/components/swap/SwapParts';
import { PickerSheet } from '@/components/tasks/PickerSheet';
import { UniversityLogo } from '@/components/UniversityPicker';
import { Button, IconButton } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { tr } from '@/lib/i18n';
import { GuestError, type GuestFailure, type GuestOption } from '@/lib/portal/guest';
import { quLists } from '@/lib/portal/quFast';
import { QU_ID, universityById } from '@/lib/portal/universities';
import { row } from '@/lib/rtl';
import { refreshSwaps, reportSwap, savePlace, SwapError, useSwapList, whatsAppOf } from '@/lib/swapApi';
import { matchOf, placeKey, whatsAppText, type SwapItem, type SwapMatch, type SwapPlace } from '@/lib/swaps';
import { colors } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';

const QU = universityById(QU_ID)!;

type Step = 'university' | 'campus' | 'list';

/** "cs-222 " → "CS222", for searching codes typed any way. */
const squash = (s: string) => s.toUpperCase().replace(/[\s.\-_]/g, '');

/** While section swaps is switched off (lib/features.ts), a link or a notification lands on Home. */
export default function SwapScreenRoute() {
  return swapEnabled() ? <SwapScreen /> : <Redirect href="/" />;
}

function SwapScreen() {
  // «طلباتي» opens a campus's list directly (its campus in the params); otherwise every visit starts
  // at the university, with nothing chosen (the user's rule: never choose for the student).
  const params = useLocalSearchParams<{ filter?: string; campus?: string; campusLabel?: string }>();
  const fromParams: SwapPlace | null = params.campus ? { university: QU_ID, campus: params.campus, campusLabel: params.campusLabel } : null;
  const [place, setPlace] = useState<SwapPlace | null>(fromParams);
  const [step, setStep] = useState<Step>(fromParams ? 'list' : 'university');

  if (step === 'university') {
    return (
      <UniversityStep
        title={tr('تبديل الشعب', 'Swap sections')}
        text={tr('ثم المقر، لترى طلبات التبديل فيه وتضيف طلبك.', 'Then the campus, to see its swap requests and add yours.')}
        onBack={() => (place ? setStep('list') : router.back())}
        onPick={() => setStep('campus')}
      />
    );
  }
  if (step === 'campus' || !place) {
    return (
      <CampusStep
        onBack={() => setStep('university')}
        onPick={(p) => {
          void savePlace(p);
          setPlace(p);
          setStep('list');
        }}
      />
    );
  }
  return <SwapList key={`${placeKey(place)}|${params.filter ?? 'all'}`} place={place} initialFilter={params.filter === 'match' ? 'match' : 'all'} onChangePlace={() => setStep('university')} />;
}

function CampusStep({ onBack, onPick }: { onBack: () => void; onPick: (p: SwapPlace) => void }) {
  const [campuses, setCampuses] = useState<{ kind: 'loading' } | { kind: 'ready'; list: GuestOption[] } | { kind: 'error'; failure: GuestFailure }>({ kind: 'loading' });
  const [picked, setPicked] = useState('');
  const [q, setQ] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    quLists()
      .then((l) => l.campuses)
      .then(
        (list) => live && setCampuses({ kind: 'ready', list }),
        (e) => live && setCampuses({ kind: 'error', failure: e instanceof GuestError ? e.kind : 'portal' }),
      );
    return () => {
      live = false;
    };
  }, [attempt]);

  const list = campuses.kind === 'ready' ? campuses.list.filter((c) => !q.trim() || c.label.includes(q.trim())) : [];
  const label = campuses.kind === 'ready' ? campuses.list.find((c) => c.value === picked)?.label : undefined;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <Header title={tr('اختر المقر', 'Choose the campus')} onBack={onBack} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
          <UniversityLogo id={QU.id} width={64} height={24} />
          <AppText size={14} weight="semibold" style={{ flex: 1 }}>
            {tr(QU.name, QU.nameEn)}
          </AppText>
        </View>
        <AppText size={13} color={colors.muted}>
          {tr('تظهر لك طلبات طلاب المقر الذي تختاره، ويظهر طلبك لهم.', 'You see the requests of the campus you choose, and its students see yours.')}
        </AppText>
        <SearchBox value={q} onChange={setQ} placeholder={tr('ابحث عن المقر', 'Search the campuses')} />
        {campuses.kind === 'error' ? (
          <>
            <Note icon={campuses.failure === 'network' ? 'wifi' : 'alert'} tone="danger">
              {failureText(campuses.failure)}
            </Note>
            <Button
              label={tr('إعادة المحاولة', 'Try again')}
              icon="refresh"
              variant="outline"
              onPress={() => {
                setCampuses({ kind: 'loading' });
                setAttempt((n) => n + 1);
              }}
            />
          </>
        ) : campuses.kind === 'loading' ? (
          <AppText size={13.5} color={colors.muted} align="center" style={{ paddingVertical: 24 }}>
            {tr('جارٍ التحميل…', 'Loading…')}
          </AppText>
        ) : (
          <View style={styles.group}>
            {list.map((c, i) => (
              <View key={c.value}>
                {i > 0 ? <View style={styles.divider} /> : null}
                <Pressable
                  onPress={() => setPicked(c.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: c.value === picked }}
                  style={({ pressed }) => [styles.choice, { flexDirection: row }, pressed && { backgroundColor: colors.surfaceMuted }]}>
                  <View style={[styles.radio, c.value === picked && { borderColor: colors.accent }]}>{c.value === picked ? <View style={styles.radioDot} /> : null}</View>
                  <AppText size={14} weight={c.value === picked ? 'semibold' : 'regular'} style={{ flex: 1 }}>
                    {c.label}
                  </AppText>
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <View style={styles.bottom}>
        <Button label={tr('متابعة', 'Continue')} disabled={!label} onPress={() => label && onPick({ university: QU_ID, campus: picked, campusLabel: label })} />
      </View>
    </SafeAreaView>
  );
}

function FilterChip({ label, count, on, onPress }: { label: string; count: number; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, { flexDirection: row }, on && styles.chipOn]}>
      <AppText size={13} weight="semibold" color={on ? '#FFFFFF' : colors.text}>
        {label}
      </AppText>
      <View style={[styles.count, on && { backgroundColor: '#FFFFFF' }]}>
        <AppText size={11.5} weight="bold" color={on ? colors.accent : colors.accentDark}>
          {String(count)}
        </AppText>
      </View>
    </Pressable>
  );
}

function SwapList({ place, initialFilter, onChangePlace }: { place: SwapPlace; initialFilter: 'all' | 'match'; onChangePlace: () => void }) {
  const list = useSwapList();
  const key = placeKey(place);
  const [filter, setFilter] = useState<'all' | 'match'>(initialFilter);
  const [q, setQ] = useState('');
  const [picks, setPicks] = useState<SwapFilterValue>(NO_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);
  const addRef = useTourTarget(TOUR_TARGETS.swapAdd);
  const mineRef = useTourTarget(TOUR_TARGETS.swapMine);
  const searchRef = useTourTarget(TOUR_TARGETS.swapSearch);
  const chipsRef = useTourTarget(TOUR_TARGETS.swapChips);
  const cardRef = useTourTarget(TOUR_TARGETS.swapCard);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Read again each time the screen shows (after adding a request, or back from «طلباتي»).
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      // «+» adds to the campus shown here (also when «طلباتي» opened it).
      void savePlace(place);
      void refreshSwaps(place);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]),
  );

  const here = list?.key === key ? list : null;
  const items = here?.items ?? [];
  const mineOpen = items.filter((i) => i.mine && i.status === 'open');
  const others = items.filter((i) => !i.mine && i.status === 'open');
  // The public list shows the phone's own open requests too (tagged «طلبك», no WhatsApp or report).
  const visible = items.filter((i) => i.status === 'open' && !i.hidden);

  const matched = useMemo(() => {
    const out = new Map<string, SwapMatch>();
    for (const o of others) {
      for (const m of mineOpen) {
        const k = matchOf(m, o);
        if (k === 'direct' || (k && !out.has(o.id))) out.set(o.id, k);
      }
    }
    return out;
  }, [others, mineOpen]);

  const query = squash(q.trim());
  const shown = visible.filter(
    (i) =>
      passes(picks, i) &&
      (!query || squash(i.code).includes(query) || i.want.num.includes(query) || (i.has?.num.includes(query) ?? false) || (i.name ? squash(i.name).includes(query) : false)),
  );
  const top = shown.filter((i) => matched.has(i.id)).sort((a, b) => (matched.get(a.id) === 'direct' ? 0 : 1) - (matched.get(b.id) === 'direct' ? 0 : 1));
  const rest = filter === 'match' ? [] : shown.filter((i) => !matched.has(i.id));
  const myCodes = [...new Set(mineOpen.map((m) => displayCode(m.code)))];

  const openWhatsApp = async (item: SwapItem) => {
    setBusy(item.id);
    try {
      const number = await whatsAppOf(place, item.id);
      const mine = mineOpen.find((m) => displayCode(m.code) === displayCode(item.code)) ?? null;
      const text = whatsAppText(item, mine, tr);
      const url = `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
      await Linking.openURL(url);
    } catch (e) {
      appAlert(tr('تعذّر فتح واتساب', 'Couldn’t open WhatsApp'), e instanceof SwapError ? swapFailureText(e.kind) : tr('تأكد أن واتساب مثبت على جهازك.', 'Make sure WhatsApp is installed.'));
      if (e instanceof SwapError && e.kind === 'gone') void refreshSwaps(place);
    } finally {
      setBusy(null);
    }
  };

  const report = (item: SwapItem) => {
    appAlert(
      tr('الإبلاغ عن الطلب؟', 'Report this request?'),
      tr('أبلغ إن كان الطلب وهميًا أو خاطئًا. يُخفى الطلب بعد عدة بلاغات.', 'Report it if it is fake or wrong. A request is hidden after several reports.'),
      [
        { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
        {
          text: tr('إبلاغ', 'Report'),
          style: 'destructive',
          onPress: () => {
            reportSwap(place, item.id).then(
              () => appAlert(tr('وصل بلاغك', 'Report sent'), tr('شكرًا لك.', 'Thank you.')),
              (e) => appAlert(tr('تعذّر الإبلاغ', 'Couldn’t report'), swapFailureText(e instanceof SwapError ? e.kind : 'network')),
            );
          },
        },
      ],
    );
  };

  const add = () => router.push('/swap-add');
  const filterCount = picks.colleges.length + picks.courses.length;
  const loading = here?.state === 'loading';
  const error = here?.state === 'error' ? here.failure : null;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <Header title={tr('تبديل الشعب', 'Swap sections')} onBack={() => router.back()}>
        <View style={{ flexDirection: row, alignItems: 'center', gap: 6 }}>
          <Pressable ref={mineRef} collapsable={false} onPress={() => router.push('/swap-mine')} accessibilityRole="button" accessibilityLabel={tr('طلباتي', 'My requests')} style={[styles.mineBtn, { flexDirection: row }]}>
            <Icon name="list" size={16} color={colors.accent} />
            <AppText size={13} weight="semibold" color={colors.accent}>
              {tr('طلباتي', 'Mine')}
            </AppText>
            {mineOpen.length ? (
              <View style={styles.mineCount}>
                <AppText size={11} weight="bold" color="#FFFFFF">
                  {String(mineOpen.length)}
                </AppText>
              </View>
            ) : null}
          </Pressable>
          <IconButton ref={addRef} icon="plus" label={tr('طلب جديد', 'New request')} tone="soft" onPress={add} />
        </View>
      </Header>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading && !!here?.items} onRefresh={() => void refreshSwaps(place)} tintColor={colors.accent} />}>
        <PlaceCard place={place} onChange={onChangePlace} />
        <View ref={searchRef} collapsable={false} style={{ flexDirection: row, gap: 8 }}>
          <View style={{ flex: 1 }}>
            <SearchBox value={q} onChange={setQ} placeholder={tr('ابحث برمز المقرر أو رقم الشعبة', 'Search by course code or section')} />
          </View>
          <Pressable
            onPress={() => setFilterOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={tr('تصفية الطلبات', 'Filter the requests')}
            style={[styles.filterBtn, { flexDirection: row }, filterCount > 0 && styles.filterBtnOn]}>
            <Icon name="sliders" size={18} color={filterCount ? '#FFFFFF' : colors.text} />
            {filterCount ? (
              <View style={styles.filterCount}>
                <AppText size={11} weight="bold" color={colors.accent}>
                  {String(filterCount)}
                </AppText>
              </View>
            ) : null}
          </Pressable>
        </View>
        {filterCount ? (
          <View style={{ flexDirection: row, flexWrap: 'wrap', gap: 8 }}>
            {picks.colleges.map((c) => (
              <ActiveChip key={`c-${c}`} label={tr(`الكلية: ${c}`, `College: ${c}`)} onRemove={() => setPicks({ ...picks, colleges: picks.colleges.filter((x) => x !== c) })} />
            ))}
            {picks.courses.map((c) => (
              <ActiveChip key={`k-${c}`} label={tr(`المقرر: ${c}`, `Course: ${c}`)} onRemove={() => setPicks({ ...picks, courses: picks.courses.filter((x) => x !== c) })} />
            ))}
          </View>
        ) : null}
        <View ref={chipsRef} collapsable={false} style={{ flexDirection: row, gap: 8 }}>
          <FilterChip label={tr('الكل', 'All')} count={shown.length} on={filter === 'all'} onPress={() => setFilter('all')} />
          <FilterChip label={tr('تناسبني', 'For me')} count={top.length} on={filter === 'match'} onPress={() => setFilter('match')} />
        </View>

        {error ? (
          <>
            <Note icon={error === 'network' ? 'wifi' : 'alert'} tone="danger">
              {swapFailureText(error)}
            </Note>
            <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" variant="outline" onPress={() => void refreshSwaps(place)} />
          </>
        ) : null}

        {!here?.items && loading ? (
          <AppText size={13.5} color={colors.muted} align="center" style={{ paddingVertical: 32 }}>
            {tr('جارٍ جلب الطلبات…', 'Getting the requests…')}
          </AppText>
        ) : here?.items ? (
          top.length + rest.length === 0 ? (
            <Empty query={q.trim()} filter={filter} hasMine={mineOpen.length > 0} onAdd={add} />
          ) : (
            <>
              {top.length ? (
                <SectionLabel>
                  {myCodes.length === 1 ? tr(`تناسب طلبك في ${myCodes[0]}`, `Suit your ${myCodes[0]} request`) : tr('تناسب طلباتك', 'Suit your requests')}
                </SectionLabel>
              ) : null}
              {top.map((i, n) => (
                <SwapCard
                  key={i.id}
                  item={i}
                  match={matched.get(i.id) ?? null}
                  now={now}
                  busy={busy === i.id}
                  onWhatsApp={() => void openWhatsApp(i)}
                  onReport={() => report(i)}
                  tourRef={n === 0 ? cardRef : undefined}
                />
              ))}
              {rest.length ? <SectionLabel>{tr('كل الطلبات', 'All requests')}</SectionLabel> : null}
              {rest.map((i, n) => (
                <SwapCard
                  key={i.id}
                  item={i}
                  match={null}
                  now={now}
                  busy={busy === i.id}
                  onWhatsApp={() => void openWhatsApp(i)}
                  onReport={() => report(i)}
                  tourRef={n === 0 && top.length === 0 ? cardRef : undefined}
                />
              ))}
            </>
          )
        ) : null}
      </ScrollView>
      <PickerSheet visible={filterOpen} title={tr('تصفية الطلبات', 'Filter the requests')} onClose={() => setFilterOpen(false)} closeLabel={tr('إغلاق', 'Close')}>
        <SwapFilterSheet
          items={visible}
          value={picks}
          onApply={(v) => {
            setPicks(v);
            setFilterOpen(false);
          }}
        />
      </PickerSheet>
      {/* Once the campus's requests are read, so the first card can be shown too. */}
      {here?.items ? <FeatureTour name="swap" /> : null}
    </SafeAreaView>
  );
}

function ActiveChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={tr(`إزالة ${label}`, `Remove ${label}`)} style={[styles.activeChip, { flexDirection: row }]}>
      <AppText size={12.5} weight="semibold" color={colors.accentDark}>
        {label}
      </AppText>
      <Icon name="x" size={14} color={colors.accentDark} />
    </Pressable>
  );
}

function Empty({ query, filter, hasMine, onAdd }: { query: string; filter: 'all' | 'match'; hasMine: boolean; onAdd: () => void }) {
  const title = query
    ? tr(`لا توجد طلبات لـ ${query} في مقرك`, `No requests for ${query} on your campus`)
    : filter === 'match'
      ? hasMine
        ? tr('لا يوجد ما يناسب طلباتك بعد', 'Nothing suits your requests yet')
        : tr('أضف طلبك لنعرض ما يناسبه', 'Add your request to see what suits it')
      : tr('لا توجد طلبات في مقرك بعد', 'No requests on your campus yet');
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name="swap" size={26} color={colors.accent} />
      </View>
      <AppText size={15} weight="bold" align="center">
        {title}
      </AppText>
      <AppText size={13} color={colors.muted} align="center">
        {hasMine
          ? tr('نخبرك عندما يعرض أحد الشعبة التي تريدها.', 'We tell you when someone offers the section you want.')
          : tr('أضف طلبك، ونخبرك عندما يعرض أحد الشعبة التي تريدها.', 'Add your request, and we tell you when someone offers the section you want.')}
      </AppText>
      <Button label={tr('أضف طلبًا', 'Add a request')} icon="plus" onPress={onAdd} />
    </View>
  );
}

const styles = {
  ...swapStyles,
  ...StyleSheet.create({
    filterBtn: { alignItems: 'center', justifyContent: 'center', gap: 6, height: 44, minWidth: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    filterBtnOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    filterCount: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
    activeChip: { alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.accentTint, borderWidth: 1, borderColor: colors.accentBorder },
  }),
};
