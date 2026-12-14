import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { IconButton } from '@/components/ui';
import { VideoPlayer } from '@/components/VideoPlayer';
import type { HowToVideo } from '@/lib/howToVideos';
import { tr } from '@/lib/i18n';
import { padSides } from '@/lib/insets';
import { row } from '@/lib/rtl';
import { colors, shadow } from '@/lib/theme';

/**
 * A how-to video in a sheet over the current page, so closing it leaves the student where they
 * were. With more than one video, the others are listed under the player to switch to.
 */
export function VideoSheet({
  videos,
  visible,
  onClose,
}: {
  /** The first one plays; the rest are listed under it */
  videos: HowToVideo[];
  visible: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const first = videos[0]?.youtubeId;
  const [current, setCurrent] = useState(first);
  // Each opening starts on the first video (set while rendering, when the sheet opens).
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setCurrent(first);
  }
  const video = videos.find((v) => v.youtubeId === current) ?? videos[0];
  const others = videos.filter((v) => v !== video);

  return (
    <Modal visible={visible && !!video} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, padSides(insets.left, insets.right)]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={tr('إغلاق المقطع', 'Close the video')}
        />
        {video ? (
          <View style={[styles.card, shadow, { paddingBottom: Math.max(16, insets.bottom + 8) }]} accessibilityViewIsModal>
            <View style={styles.grab} />
            <View style={[styles.head, { flexDirection: row }]}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText weight="bold" size={16} accessibilityRole="header">
                  {video.title}
                </AppText>
                <AppText size={12} color={colors.muted}>
                  {video.subtitle}
                </AppText>
              </View>
              <IconButton icon="x" label={tr('إغلاق', 'Close')} tone="muted" size={36} onPress={onClose} />
            </View>
            <ScrollView contentContainerStyle={{ gap: 12 }} showsVerticalScrollIndicator={false}>
              {/* Keyed so switching videos loads the new one. */}
              <VideoPlayer key={video.youtubeId} youtubeId={video.youtubeId} aspectRatio={video.aspectRatio} />
              {others.length ? (
                <View style={{ gap: 6 }}>
                  <AppText size={12.5} weight="semibold" color={colors.faint}>
                    {tr('مقاطع أخرى', 'More videos')}
                  </AppText>
                  {others.map((v) => (
                    <Pressable
                      key={v.youtubeId}
                      onPress={() => setCurrent(v.youtubeId)}
                      accessibilityRole="button"
                      accessibilityLabel={`${v.title}، ${v.duration}`}
                      style={({ pressed }) => [
                        styles.other,
                        { flexDirection: row },
                        pressed && { backgroundColor: colors.surfaceMuted },
                      ]}>
                      <View style={styles.otherIcon}>
                        <Icon name="play" size={16} color={colors.accent} />
                      </View>
                      <AppText weight="semibold" size={13.5} style={{ flex: 1 }}>
                        {v.title}
                      </AppText>
                      <AppText size={12} color={colors.muted}>
                        {v.duration}
                      </AppText>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </ScrollView>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.35)' },
  card: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '90%',
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    gap: 12,
  },
  grab: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: '#CBD5E1', marginTop: 10 },
  head: { alignItems: 'center', gap: 10 },
  other: {
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  otherIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
