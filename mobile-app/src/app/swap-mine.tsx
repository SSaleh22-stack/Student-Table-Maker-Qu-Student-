/**
 * «طلباتي» (app/swap.tsx): the phone's own swap requests, on every campus it posted on.
 * - Active ones show how many requests suit them (a tap opens the list on «تناسبني»), and
 *   «تم التبديل» (hidden from everyone, kept here under «مكتملة») or «حذف» (gone everywhere).
 * - «مكتملة» only this phone sees; they too disappear 45 days after they were posted.
 */
import { Redirect, router, useFocusEffect } from 'expo-router';
import { swapEnabled } from '@/lib/features';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { appAlert } from '@/components/AppAlert';
import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Note } from '@/components/GuestImport';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Header, SectionLabel, swapFailureText, swapStyles as styles } from '@/components/swap/SwapChrome';
import { MySwapCard, PlaceCard } from '@/components/swap/SwapParts';
import { Button } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { tr } from '@/lib/i18n';
import { deleteSwap, fetchSwaps, loadPlace, markSwapDone, postedPlaces, refreshSwaps, SwapError, type SwapFailure } from '@/lib/swapApi';
import { matchOf, placeKey, type SwapItem, type SwapPlace } from '@/lib/swaps';
import { colors } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';

interface PlaceRead {
  place: SwapPlace;
  items: SwapItem[];
}

/** While section swaps is switched off (lib/features.ts), a link or a notification lands on Home. */
export default function SwapMineScreenRoute() {
  return swapEnabled() ? <SwapMineScreen /> : <Redirect href="/" />;
}

function SwapMineScreen() {
  const [reads, setReads] = useState<PlaceRead[] | null>(null);
  const [failure, setFailure] = useState<SwapFailure | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [current, setCurrent] = useState<string>('');
  const cardRef = useTourTarget(TOUR_TARGETS.smineCard);

  const load = useCallback(async () => {
    setLoading(true);
    setNow(Date.now());
    try {
      const cur = await loadPlace();
      setCurrent(cur ? placeKey(cur) : '');
      const posted = await postedPlaces();
      const places = [...(cur ? [cur] : []), ...posted.filter((p) => !cur || placeKey(p) !== placeKey(cur))];
      const out: PlaceRead[] = [];
      for (const p of places) out.push({ place: p, items: await fetchSwaps(p) });
      setReads(out);
      setFailure(null);
    } catch (e) {
      setFailure(e instanceof SwapError ? e.kind : 'network');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const change = (place: SwapPlace, id: string, next: (i: SwapItem) => SwapItem | null) => {
    setReads((rs) =>
      rs
        ? rs.map((r) => (placeKey(r.place) !== placeKey(place) ? r : { ...r, items: r.items.map((i) => (i.id === id ? next(i) : i)).filter((i): i is SwapItem => !!i) }))
        : rs,
    );
    if (placeKey(place) === current) void refreshSwaps(place);
  };

  const done = (place: SwapPlace, item: SwapItem) => {
    appAlert(
      tr('هل تم التبديل؟', 'Did you swap?'),
      tr(
        `نخفي طلب ${displayCode(item.code)} عن الطلاب ويبقى عندك في «مكتملة». لن تصلك إشعارات عنه.`,
        `We hide your ${displayCode(item.code)} request from students and keep it here under “Completed”. No more notifications about it.`,
      ),
      [
        { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
        {
          text: tr('نعم، تم', 'Yes, done'),
          onPress: () => {
            markSwapDone(place, item.id).then(
              () => change(place, item.id, (i) => ({ ...i, status: 'done', doneAt: Date.now() })),
              (e) => appAlert(tr('تعذّر الحفظ', 'Couldn’t save'), swapFailureText(e instanceof SwapError ? e.kind : 'network')),
            );
          },
        },
      ],
    );
  };

  const remove = (place: SwapPlace, item: SwapItem) => {
    appAlert(tr('حذف الطلب؟', 'Delete the request?'), tr('يُحذف نهائيًا ولن يراه أحد.', 'It is deleted for good and nobody sees it.'), [
      { text: tr('إلغاء', 'Cancel'), style: 'cancel' },
      {
        text: tr('حذف', 'Delete'),
        style: 'destructive',
        onPress: () => {
          deleteSwap(place, item.id).then(
            () => change(place, item.id, () => null),
            (e) => {
              if (e instanceof SwapError && e.kind === 'gone') change(place, item.id, () => null);
              else appAlert(tr('تعذّر الحذف', 'Couldn’t delete'), swapFailureText(e instanceof SwapError ? e.kind : 'network'));
            },
          );
        },
      },
    ]);
  };

  const withMine = (reads ?? []).filter((r) => r.items.some((i) => i.mine));
  const active = withMine.flatMap((r) => r.items.filter((i) => i.mine && i.status === 'open').map((i) => ({ r, i })));
  const completed = withMine.flatMap((r) => r.items.filter((i) => i.mine && i.status === 'done').map((i) => ({ r, i })));
  const manyPlaces = withMine.length > 1;

  const matchesOf = (r: PlaceRead, mine: SwapItem) => r.items.filter((o) => !o.mine && o.status === 'open' && matchOf(mine, o)).length;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <Header title={tr('طلباتي', 'My requests')} onBack={() => router.back()} />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={loading && !!reads} onRefresh={() => void load()} tintColor={colors.accent} />}>
        {failure ? (
          <>
            <Note icon={failure === 'network' ? 'wifi' : 'alert'} tone="danger">
              {swapFailureText(failure)}
            </Note>
            <Button label={tr('إعادة المحاولة', 'Try again')} icon="refresh" variant="outline" onPress={() => void load()} />
          </>
        ) : null}
        {!reads ? (
          loading ? (
            <AppText size={13.5} color={colors.muted} align="center" style={{ paddingVertical: 32 }}>
              {tr('جارٍ جلب طلباتك…', 'Getting your requests…')}
            </AppText>
          ) : null
        ) : active.length + completed.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Icon name="list" size={26} color={colors.accent} />
            </View>
            <AppText size={15} weight="bold" align="center">
              {tr('لا توجد طلبات لك', 'You have no requests')}
            </AppText>
            <AppText size={13} color={colors.muted} align="center">
              {tr('أضف طلبًا ليراه طلاب مقرك، ونخبرك عندما يعرض أحد الشعبة التي تريدها.', 'Add a request for your campus’s students, and we tell you when someone offers the section you want.')}
            </AppText>
            <Button label={tr('أضف طلبًا', 'Add a request')} icon="plus" onPress={() => router.replace('/swap-add')} />
          </View>
        ) : (
          <>
            {active.length ? <SectionLabel>{tr('نشطة · تظهر لطلاب مقرك', 'Active · your campus’s students see them')}</SectionLabel> : null}
            {active.map(({ r, i }, n) => (
              <View key={i.id} style={{ gap: 8 }}>
                {manyPlaces && (n === 0 || active[n - 1].r !== r) ? <PlaceCard place={r.place} /> : null}
                <MySwapCard
                  item={i}
                  matches={matchesOf(r, i)}
                  now={now}
                  onMatches={() => router.navigate({ pathname: '/swap', params: { filter: 'match', campus: r.place.campus, campusLabel: r.place.campusLabel ?? '' } })}
                  onDone={() => done(r.place, i)}
                  onDelete={() => remove(r.place, i)}
                  tourRef={n === 0 ? cardRef : undefined}
                />
              </View>
            ))}
            {completed.length ? <SectionLabel>{tr('مكتملة · لا يراها غيرك', 'Completed · only you see them')}</SectionLabel> : null}
            {completed.map(({ r, i }) => (
              <MySwapCard key={i.id} item={i} matches={0} now={now} onMatches={() => {}} onDone={() => {}} onDelete={() => remove(r.place, i)} />
            ))}
          </>
        )}
      </ScrollView>
      {active.length ? <FeatureTour name="swapMine" /> : null}
    </SafeAreaView>
  );
}
