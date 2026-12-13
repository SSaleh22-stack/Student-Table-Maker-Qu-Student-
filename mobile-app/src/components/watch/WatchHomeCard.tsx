/**
 * The home screen's line about the section watch, while something is watched: how many, and the
 * last change it found («فُتحت شعبة في CS 214 · قبل 4 د») or when it last checked. A tap opens the
 * watch page (app/watch.tsx). Nothing on the website (no watch there) or with nothing watched.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { tr } from '@/lib/i18n';
import { row } from '@/lib/rtl';
import { useLastChange, useWatchStatus } from '@/lib/sectionAlerts';
import { colors } from '@/lib/theme';
import { useAppData } from '@/store/AppData';

/** "قبل 4 د", "قبل ساعتين"… */
const ago = (ms: number): string => {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return tr('الآن', 'just now');
  if (min < 60) return tr(`قبل ${min} د`, `${min} min ago`);
  const h = Math.floor(min / 60);
  if (h < 24) return tr(`قبل ${h} س`, `${h} h ago`);
  const d = Math.floor(h / 24);
  return tr(`قبل ${d} يوم`, `${d} d ago`);
};

/** «مراقبة الشعب (3)»: how many courses and sections are watched */
const watchingWords = (n: number): string => tr(`مراقبة الشعب (${n})`, `Section watch (${n})`);

export function WatchHomeCard({ tablet = false }: { tablet?: boolean }) {
  const { watches, ready } = useAppData();
  const last = useLastChange();
  const status = useWatchStatus();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  if (Platform.OS === 'web' || !ready || watches.length === 0) return null;
  const line = last
    ? `${last.title} · ${ago(now - last.at)}`
    : status.lastRead
      ? tr(`آخر تحقق ${ago(now - status.lastRead)}`, `Checked ${ago(now - status.lastRead)}`)
      : tr('نتحقق كل 5 دقائق', 'Checked every 5 minutes');
  return (
    <Pressable
      onPress={() => router.push('/watch')}
      accessibilityRole="button"
      accessibilityHint={tr('يفتح مراقبة الشعب', 'Opens the section watch')}
      style={({ pressed }) => [styles.card, tablet && styles.cardTablet, { flexDirection: row }, pressed && { opacity: 0.85 }]}>
      <View style={[styles.icon, tablet && styles.iconTablet]}>
        <Icon name="bell" size={tablet ? 24 : 20} color={colors.accentDark} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText size={tablet ? 17 : 14.5} weight="bold">
          {watchingWords(watches.length)}
        </AppText>
        <AppText size={tablet ? 14.5 : 12.5} color={colors.muted} numberOfLines={1}>
          {line}
        </AppText>
      </View>
      <Icon name="forward" size={18} color={colors.faint} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cardTablet: { paddingHorizontal: 20, paddingVertical: 16, borderRadius: 22 },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.accentTint, alignItems: 'center', justifyContent: 'center' },
  iconTablet: { width: 48, height: 48, borderRadius: 14 },
});
