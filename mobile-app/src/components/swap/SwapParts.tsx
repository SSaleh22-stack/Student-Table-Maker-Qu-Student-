/**
 * The pieces of the «تبديل الشعب» screens (app/swap.tsx, swap-add.tsx, swap-mine.tsx), as drawn in
 * Figma ("QU Student — Swap sections"): a request's two sides («يعرض» / «يريد»), its card in the
 * campus list, its card in «طلباتي», and the campus card with «تغيير».
 */
import type { ComponentRef, Ref } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { UniversityLogo } from '@/components/UniversityPicker';
import { Button, Tag } from '@/components/ui';
import { displayCode } from '@/lib/courseCode';
import { activityLabel, formatMeetingLines } from '@/lib/courses';
import { tr } from '@/lib/i18n';
import { universityById } from '@/lib/portal/universities';
import { row } from '@/lib/rtl';
import { daysLeft, type SwapItem, type SwapMatch, type SwapPlace, type SwapSection } from '@/lib/swaps';
import { colors } from '@/lib/theme';
import type { Course } from '@/lib/types';

/** The section's times as the timetable writes them ("أحد، ثلاثاء · 8:00–9:15 ص"), or nothing. */
export function sectionWhen(s: SwapSection): string | null {
  if (!s.slots?.length) return null;
  const c: Course = { id: '', code: '', name: '', section: s.num, days: [], startTime: '', endTime: '', timeSlots: s.slots };
  return formatMeetingLines(c).join(tr('، ', ', '));
}

/** "قبل 3 س" */
export function agoWords(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return tr('الآن', 'just now');
  if (min < 60) return tr(`قبل ${min} د`, `${min} min ago`);
  const h = Math.floor(min / 60);
  if (h < 24) return tr(`قبل ${h} س`, `${h} h ago`);
  const d = Math.floor(h / 24);
  return d === 1 ? tr('أمس', 'yesterday') : tr(`قبل ${d} يوم`, `${d} days ago`);
}

/** One side of a swap: «يعرض» (has) or «يريد» (wants). */
export function SwapSide({ label, section, highlight }: { label: string; section: SwapSection | null; highlight?: boolean }) {
  const when = section ? sectionWhen(section) : null;
  const activity = section?.activity ? activityLabel({ activity: section.activity } as Course) : null;
  return (
    <View style={[styles.side, highlight && styles.sideHi]}>
      <AppText size={11.5} weight="semibold" color={highlight ? colors.accentDark : colors.faint}>
        {label}
      </AppText>
      {section ? (
        <>
          <View style={{ flexDirection: row, alignItems: 'baseline', gap: 4 }}>
            <AppText size={12} color={colors.muted}>
              {tr('الشعبة', 'Section')}
            </AppText>
            <AppText size={18} weight="bold" color={highlight ? colors.accentDark : colors.text}>
              {section.num}
            </AppText>
          </View>
          {when || activity ? (
            <AppText size={11.5} color={colors.faint} numberOfLines={2}>
              {[activity, when].filter(Boolean).join(' · ')}
            </AppText>
          ) : null}
        </>
      ) : (
        <>
          <AppText size={15} weight="semibold" color={colors.muted}>
            {tr('لا شعبة', 'No section')}
          </AppText>
          <AppText size={11.5} color={colors.faint}>
            {tr('غير مسجّل في المقرر', 'Not registered in it')}
          </AppText>
        </>
      )}
    </View>
  );
}

function Sides({ has, want, mine, match }: { has: SwapSection | null; want: SwapSection; mine?: boolean; match?: SwapMatch | null }) {
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 6 }}>
      <SwapSide label={mine ? tr('تعرض', 'You offer') : tr('يعرض', 'Offers')} section={has} highlight={!!match} />
      <View style={styles.arrows}>
        <Icon name="swap" size={14} color={colors.faint} />
      </View>
      <SwapSide label={mine ? tr('تريد', 'You want') : tr('يريد', 'Wants')} section={want} highlight={match === 'direct'} />
    </View>
  );
}

function CourseTitle({ code, name, college }: { code: string; name?: string; college?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <AppText size={15} weight="bold">
        {displayCode(code)}
      </AppText>
      {name ? (
        <AppText size={12.5} color={colors.muted} numberOfLines={1}>
          {name}
        </AppText>
      ) : null}
      {college ? (
        <AppText size={11.5} color={colors.faint} numberOfLines={1}>
          {tr(`كلية ${college}`, `College of ${college}`)}
        </AppText>
      ) : null}
    </View>
  );
}

/** A request in the campus list. */
export function SwapCard({
  item,
  match,
  now,
  busy,
  onWhatsApp,
  onReport,
  tourRef,
}: {
  item: SwapItem;
  match: SwapMatch | null;
  now: number;
  busy?: boolean;
  onWhatsApp: () => void;
  onReport: () => void;
  /** The swap list's tour points at the first card (components/AppTours.tsx). */
  tourRef?: Ref<ComponentRef<typeof View>>;
}) {
  return (
    <View ref={tourRef} collapsable={tourRef ? false : undefined} style={[styles.card, match === 'direct' && styles.cardDirect]}>
      <View style={{ flexDirection: row, alignItems: 'flex-start', gap: 8 }}>
        <CourseTitle code={item.code} name={item.name} college={item.college} />
        {match === 'direct' ? (
          <Tag label={tr('تبديل مباشر', 'Direct swap')} tone="ok" />
        ) : match === 'has' ? (
          <Tag label={tr('يعرض الشعبة التي تريدها', 'Offers the section you want')} tone="accent" />
        ) : item.mine ? (
          <Tag label={tr('طلبك', 'Yours')} tone="muted" />
        ) : null}
      </View>
      <Sides has={item.has} want={item.want} match={match} />
      <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
        <Icon name="clock" size={14} color={colors.faint} />
        <AppText size={12} color={colors.faint}>
          {agoWords(now - item.createdAt)}
        </AppText>
        {!item.mine ? (
          <Pressable onPress={onReport} accessibilityRole="button" hitSlop={8}>
            <AppText size={12} color={colors.faint} style={{ textDecorationLine: 'underline' }}>
              {tr('إبلاغ', 'Report')}
            </AppText>
          </Pressable>
        ) : null}
        <View style={{ flex: 1 }} />
        {!item.mine ? (
          <Pressable
            onPress={onWhatsApp}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={tr(`تواصل عبر واتساب بخصوص ${displayCode(item.code)}`, `Message about ${displayCode(item.code)} on WhatsApp`)}
            style={({ pressed }) => [styles.wa, { flexDirection: row }, (pressed || busy) && { opacity: 0.8 }]}>
            <Icon name="whatsapp" size={16} color="#FFFFFF" />
            <AppText size={13} weight="bold" color="#FFFFFF">
              {tr('واتساب', 'WhatsApp')}
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** A request in «طلباتي». */
export function MySwapCard({
  item,
  matches,
  now,
  onMatches,
  onDone,
  onDelete,
  tourRef,
}: {
  item: SwapItem;
  matches: number;
  now: number;
  onMatches: () => void;
  onDone: () => void;
  onDelete: () => void;
  /** «طلباتي»'s tour points at the first active card. */
  tourRef?: Ref<ComponentRef<typeof View>>;
}) {
  const done = item.status === 'done';
  const left = daysLeft(item.createdAt, now);
  return (
    <View ref={tourRef} collapsable={tourRef ? false : undefined} style={[styles.card, done && { opacity: 0.75 }]}>
      <View style={{ flexDirection: row, alignItems: 'flex-start', gap: 8 }}>
        <CourseTitle code={item.code} name={item.name} college={item.college} />
        {done ? (
          <Tag label={tr('تم التبديل', 'Swapped')} tone="muted" />
        ) : item.hidden ? (
          <Tag label={tr('مخفي بعد بلاغات', 'Hidden after reports')} tone="warn" />
        ) : (
          <Tag label={tr('نشط', 'Active')} tone="ok" />
        )}
      </View>
      <Sides has={item.has} want={item.want} mine />
      {done ? (
        <View style={{ flexDirection: row, alignItems: 'center' }}>
          <AppText size={12} color={colors.faint} style={{ flex: 1 }}>
            {tr(`يُحذف بعد ${left} يوم`, `Removed in ${left} days`)}
          </AppText>
          <Pressable onPress={onDelete} accessibilityRole="button" hitSlop={8}>
            <AppText size={13} weight="semibold" color={colors.danger}>
              {tr('حذف', 'Delete')}
            </AppText>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={{ flexDirection: row, alignItems: 'center', gap: 6 }}>
            <Icon name="clock" size={14} color={colors.faint} />
            <AppText size={12} color={colors.faint} style={{ flex: 1 }}>
              {[agoWords(now - item.createdAt), tr(`ينتهي بعد ${left} يوم`, `Ends in ${left} days`)].join(' · ')}
            </AppText>
            {matches ? (
              <Pressable onPress={onMatches} accessibilityRole="button" hitSlop={6}>
                <Tag label={matches === 1 ? tr('1 يناسبك', '1 match') : tr(`${matches} تناسبك`, `${matches} matches`)} tone="accent" />
              </Pressable>
            ) : (
              <AppText size={12} color={colors.faint}>
                {tr('لا يوجد ما يناسبه بعد', 'No match yet')}
              </AppText>
            )}
          </View>
          <View style={{ flexDirection: row, gap: 8 }}>
            <Button label={tr('تم التبديل', 'Swapped')} icon="check" variant="soft" size="sm" onPress={onDone} style={{ flex: 1 }} />
            <Button label={tr('حذف', 'Delete')} icon="trash" variant="danger" size="sm" onPress={onDelete} style={{ flex: 1 }} />
          </View>
        </>
      )}
    </View>
  );
}

/** The university and campus the list is for, with «تغيير». */
export function PlaceCard({ place, onChange }: { place: SwapPlace; onChange?: () => void }) {
  const u = universityById(place.university);
  return (
    <View style={[styles.place, { flexDirection: row }]}>
      <UniversityLogo id={place.university} width={64} height={28} />
      <View style={{ flex: 1 }}>
        <AppText size={14} weight="semibold" numberOfLines={1}>
          {u ? tr(u.name, u.nameEn) : place.university}
        </AppText>
        {place.campusLabel ? (
          <AppText size={12} color={colors.muted} numberOfLines={1}>
            {place.campusLabel}
          </AppText>
        ) : null}
      </View>
      {onChange ? (
        <Pressable onPress={onChange} accessibilityRole="button" hitSlop={8}>
          <AppText size={13} weight="semibold" color={colors.accent}>
            {tr('تغيير', 'Change')}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  cardDirect: { borderColor: colors.successBar, borderWidth: 1.5 },
  side: { flex: 1, gap: 2, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, backgroundColor: colors.surfaceMuted },
  sideHi: { backgroundColor: colors.accentTint, borderWidth: 1, borderColor: colors.accentBorder },
  arrows: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  wa: { alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 14, borderRadius: 12, backgroundColor: '#1FA855' },
  place: { alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
});
