/**
 * «نبّهني عند»: the changes a watch tells about (lib/sectionWatch.ts WatchEvent), as switches, then
 * Save and, for a watch that is on, Stop watching. Used by the watch page (app/watch.tsx): for
 * what was just picked, and for one watch's «تعديل التنبيهات».
 *
 * When whole courses and single sections are picked together, the choices a section can't have
 * (`courseOnly`: a new section) say «للمقررات الكاملة فقط», and Save waits for one that fits the
 * sections too, so nothing switched on is dropped without a word.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { AppSwitch, Button } from '@/components/ui';
import { tr } from '@/lib/i18n';
import { row } from '@/lib/rtl';
import type { WatchEvent } from '@/lib/sectionWatch';
import { colors } from '@/lib/theme';

/** How each choice reads, for a course (any of its sections) and for one section. */
export const CHOICE_LABELS: Record<WatchEvent, { course: () => string; section: () => string }> = {
  opened: { course: () => tr('فتح شعبة مغلقة', 'A closed section opens'), section: () => tr('تُفتح الشعبة', 'It opens') },
  closed: { course: () => tr('إغلاق شعبة مفتوحة', 'An open section closes'), section: () => tr('تُغلق الشعبة', 'It closes') },
  added: { course: () => tr('إضافة شعبة جديدة', 'A new section is added'), section: () => '' },
  removed: { course: () => tr('حذف شعبة', 'A section is removed'), section: () => tr('تُحذف الشعبة', "It's removed") },
  changed: {
    course: () => tr('تغيّر موعد شعبة أو مدرّسها', "A section's time or instructor changes"),
    section: () => tr('يتغيّر موعدها أو مدرّسها', 'Its time or instructor changes'),
  },
};

/** A watch's choices in a few words, for its card: «عند الفتح والإغلاق». */
export function eventsWords(events: readonly WatchEvent[]): string {
  const words: Record<WatchEvent, string> = {
    opened: tr('الفتح', 'opening'),
    closed: tr('الإغلاق', 'closing'),
    added: tr('شعبة جديدة', 'new section'),
    removed: tr('الحذف', 'removal'),
    changed: tr('تغيّر الموعد أو المدرّس', 'time or instructor change'),
  };
  const list = events.map((e) => words[e]);
  if (list.length === 0) return '';
  const joined = list.length === 1 ? list[0] : `${list.slice(0, -1).join(tr('، ', ', '))}${tr(' و', ' and ')}${list[list.length - 1]}`;
  return tr(`عند ${joined}`, `On ${joined}`);
}

export function WatchChoices({
  subtitle,
  kind,
  choices,
  initial,
  on,
  saveLabel,
  courseOnly = [],
  onSave,
}: {
  subtitle: string | null;
  kind: 'course' | 'section';
  choices: readonly WatchEvent[];
  initial: readonly WatchEvent[];
  /** Already watched: Save and Stop watching; otherwise only `saveLabel` */
  on: boolean;
  saveLabel?: string;
  /** Choices that apply to the whole courses picked but not to the single sections picked with them */
  courseOnly?: readonly WatchEvent[];
  onSave: (events: WatchEvent[]) => void;
}) {
  const [picked, setPicked] = useState<ReadonlySet<WatchEvent>>(() => new Set(initial));
  // Picked with sections, at least one choice must fit them too.
  const noneForSections = courseOnly.length > 0 && picked.size > 0 && [...picked].every((e) => courseOnly.includes(e));
  const flip = (e: WatchEvent) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(e)) next.delete(e);
      else next.add(e);
      return next;
    });
  return (
    <View style={{ gap: 4 }}>
      {subtitle ? (
        <AppText size={13} color={colors.muted} style={{ marginBottom: 4 }}>
          {subtitle}
        </AppText>
      ) : null}
      <AppText size={13} weight="semibold" color={colors.accentDark} style={{ marginBottom: 2 }}>
        {tr('نبّهني عند:', 'Tell me when:')}
      </AppText>
      {choices.map((e) => {
        const text = CHOICE_LABELS[e][kind]();
        return (
          <Pressable
            key={e}
            onPress={() => flip(e)}
            accessibilityRole="switch"
            accessibilityState={{ checked: picked.has(e) }}
            accessibilityLabel={text}
            style={({ pressed }) => [styles.choice, { flexDirection: row }, pressed && { backgroundColor: colors.surfaceMuted }]}>
            <View style={{ flex: 1 }}>
              <AppText size={14.5}>{text}</AppText>
              {courseOnly.includes(e) ? (
                <AppText size={11.5} color={colors.muted}>
                  {tr('للمقررات الكاملة فقط، لا للشعب', 'Whole courses only, not single sections')}
                </AppText>
              ) : null}
            </View>
            <AppSwitch
              value={picked.has(e)}
              onValueChange={() => flip(e)}
              trackColor={{ true: colors.accent, false: '#CBD5E1' }}
              thumbColor="#FFFFFF"
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </Pressable>
        );
      })}
      <View style={{ gap: 8, marginTop: 10 }}>
        {noneForSections ? (
          <AppText size={12} color={colors.warning} align="center">
            {tr('اختر أيضاً تنبيهاً يناسب الشعب التي اخترتها.', 'Also choose an alert that fits the sections you picked.')}
          </AppText>
        ) : null}
        <Button
          label={saveLabel ?? (on ? tr('حفظ', 'Save') : tr('تشغيل التنبيه', 'Turn on alerts'))}
          icon="bell"
          disabled={picked.size === 0 || noneForSections}
          onPress={() => onSave(choices.filter((e) => picked.has(e)))}
        />
        {on ? <Button label={tr('إيقاف المراقبة', 'Stop watching')} variant="danger" onPress={() => onSave([])} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  choice: { alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 10 },
});
