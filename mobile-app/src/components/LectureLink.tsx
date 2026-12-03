import { View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Icon } from '@/components/Icon';
import { lectureLinkText } from '@/lib/courses';
import { row } from '@/lib/rtl';
import type { SectionLink } from '@/lib/sectionLinks';
import { colors } from '@/lib/theme';

/**
 * The lecture a lab or tutorial goes with ("للنظري 03"): green with a tick when that lecture is in the
 * timetable, orange when another lecture of the course is (a wrong pair, marked like a clash).
 */
export function LectureLink({ link, size = 11 }: { link: SectionLink; size?: number }) {
  const color = link.state === 'wrong' ? colors.clash : link.state === 'match' ? colors.success : colors.muted;
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 3 }}>
      {link.state === 'none' ? null : (
        <Icon name={link.state === 'wrong' ? 'alert' : 'check'} size={size} color={color} strokeWidth={2.5} />
      )}
      <AppText size={size} weight="semibold" color={color} numberOfLines={1} style={{ flexShrink: 1, lineHeight: 17 }}>
        {lectureLinkText(link)}
      </AppText>
    </View>
  );
}
