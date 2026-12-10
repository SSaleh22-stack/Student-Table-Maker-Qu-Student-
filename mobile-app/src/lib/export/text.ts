/** The timetable as plain text, for WhatsApp/Telegram or the clipboard. */
import { tr } from '@/lib/i18n';
import {
  activityLabel,
  courseHours,
  coursesLabel,
  formatDays,
  formatSchedule,
  formatTimeRange,
  groupCourses,
  hoursLabel,
  slotsOf,
} from '@/lib/courses';
import type { Course } from '@/lib/types';
import { displayCode } from '@/lib/courseCode';

import { meetingRooms, sharedRoom } from './rooms';

/** "CS101: 01، 52" per line: what a student types when registering on the portal. */
export const buildSectionNumbers = (chosen: Course[]): string =>
  groupCourses(chosen)
    .map((g) => `${displayCode(g.code)}: ${g.sections.map((s) => s.section).join(tr('، ', ', '))}`)
    .join('\n');

/**
 * "الأحد، الثلاثاء · 8:00–9:30 · 201 ب (B)": the times, then the room. A section that meets in
 * different rooms gets each room after its own time ("الثلاثاء · 3:00–4:00 · 201 ب (B) / الأحد ·
 * 7:00–7:50 · 204 أ (A)"); one room at the end read as if every meeting were there.
 */
const timesAndRooms = (s: Course): string => {
  const shared = sharedRoom(s);
  if (shared !== undefined) return `${formatSchedule(s)}${shared ? ` · ${shared}` : ''}`;
  const rooms = meetingRooms(s);
  return slotsOf(s)
    .map((t, i) => `${formatDays(t.days)} · ${formatTimeRange(t.startTime, t.endTime)}${rooms[i] ? ` · ${rooms[i]}` : ''}`)
    .join(' / ');
};

export const buildScheduleText = (chosen: Course[]): string => {
  const groups = groupCourses(chosen);
  const hours = groups.reduce((n, g) => n + courseHours(g.sections), 0);
  const lines: string[] = [`${tr('جدولي الدراسي', 'My class timetable')} · ${coursesLabel(groups.length)} · ${hoursLabel(hours)}`, ''];

  for (const g of groups) {
    lines.push(`${displayCode(g.code)} — ${g.name}`);
    for (const s of g.sections) {
      const activity = activityLabel(s);
      lines.push(`• ${tr('الشعبة', 'Section')} ${s.section}${activity ? ` (${activity})` : ''}: ${timesAndRooms(s)}`);
    }
    lines.push('');
  }

  lines.push(tr('أرقام الشعب:', 'Section numbers:'), buildSectionNumbers(chosen), '', '— QU Student');
  return lines.join('\n');
};
