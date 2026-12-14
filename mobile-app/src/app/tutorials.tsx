import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { FeatureTour } from '@/components/AppTours';
import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { SafeAreaView } from '@/components/SafeAreaView';
import { Card, Chip, IconButton, ScreenHeader } from '@/components/ui';
import { VideoPlayer } from '@/components/VideoPlayer';
import { deviceKind, videosFor, type VideoDevice } from '@/lib/howToVideos';
import { tr } from '@/lib/i18n';
import { goBack } from '@/lib/nav';
import { row } from '@/lib/rtl';
import { colors } from '@/lib/theme';
import { TOUR_TARGETS } from '@/notebook/contracts/tours';
import { useTourTarget } from '@/notebook/ui/tourTargets';

type Platform = VideoDevice;

const platforms = (): { key: Platform; label: string }[] => [
  { key: 'phone', label: tr('الجوال', 'Phone') },
  { key: 'ipad', label: tr('الآيباد', 'iPad') },
];

/** "مقاطع شرح الاستخدام": short videos on how to use the app, played inside the app (lib/howToVideos). */
export default function TutorialsScreen() {
  // Tablets open on the iPad videos; everything else on the phone ones.
  const [platform, setPlatform] = useState<Platform>(deviceKind());
  const list = videosFor(platform);
  const devicesRef = useTourTarget(TOUR_TARGETS.tutDevices);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        <ScreenHeader
          title={tr('مقاطع شرح الاستخدام', 'How-to videos')}
          subtitle={tr('شرح مختصر لكل ميزة في التطبيق', 'A short guide to every feature in the app')}
          leading={<IconButton icon="back" label={tr('رجوع', 'Back')} onPress={goBack} />}
        />

        <View ref={devicesRef} collapsable={false} style={[styles.tabs, { flexDirection: row }]}>
          {platforms().map((p) => (
            <Chip key={p.key} label={p.label} selected={platform === p.key} onPress={() => setPlatform(p.key)} />
          ))}
        </View>

        {list.length === 0 ? (
          <Card style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Icon name="play" size={28} color={colors.accent} />
            </View>
            <AppText size={16} weight="bold" align="center">
              {tr('المقاطع قادمة قريباً', 'Videos coming soon')}
            </AppText>
            <AppText size={13} color={colors.muted} align="center">
              {platform === 'ipad'
                ? tr('نجهّز مقطعاً يشرح استخدام التطبيق على الآيباد.', 'We’re preparing a video on using the app on an iPad.')
                : tr(
                    'نجهّز مقاطع قصيرة تشرح الاستيراد من البوابة، وبناء الجدول، والتصدير، وحاسبتي المعدل والغياب.',
                    'We’re preparing short videos on importing from the portal, building the timetable, exporting, and the GPA and absence calculators.',
                  )}
            </AppText>
          </Card>
        ) : (
          list.map((t) => (
            <Card key={t.youtubeId} style={styles.item}>
              <View style={styles.heading}>
                <View style={[styles.titleRow, { flexDirection: row }]}>
                  <AppText size={15.5} weight="bold" style={{ flexShrink: 1 }}>
                    {t.title}
                  </AppText>
                  <AppText size={12} color={colors.muted}>
                    {t.duration}
                  </AppText>
                </View>
                <AppText size={12.5} color={colors.muted}>
                  {t.subtitle}
                </AppText>
              </View>
              {/* Vertical Shorts get a phone-sized frame instead of filling a wide screen. */}
              <View style={[styles.player, (t.aspectRatio ?? 9 / 16) < 1 && styles.playerTall]}>
                <VideoPlayer youtubeId={t.youtubeId} aspectRatio={t.aspectRatio} />
              </View>
            </Card>
          ))
        )}
      </ScrollView>
      <FeatureTour name="tutorials" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: 20 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  tabs: { gap: 8 },
  item: { gap: 12, padding: 12 },
  heading: { gap: 2, paddingHorizontal: 4 },
  titleRow: { alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  player: { width: '100%', alignSelf: 'center' },
  playerTall: { maxWidth: 340 },
});
