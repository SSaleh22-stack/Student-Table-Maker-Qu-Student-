/**
 * A section's times, activity and credit hours, as plain functions with no app imports, so the
 * Node tests and the timetable builder (lib/builder) can use them. courses.ts re-exports them for
 * the screens.
 */
import type { Course, TimeSlot } from './types.ts';

export const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/**
 * True when a section has real lecture days and times. Sections without a time
 * (projects, online courses) stay out of the grid and appear in the summary only.
 */
export const hasSchedule = (c: { days: string[]; startTime: string; endTime: string }): boolean =>
  c.days.length > 0 && !!c.startTime && !!c.endTime;

/** Every weekly time slot of a section (a section can meet at different times on different days). */
export const slotsOf = (course: Course): TimeSlot[] => {
  if (course.timeSlots && course.timeSlots.length > 0) {
    return course.timeSlots.filter((s) => hasSchedule(s));
  }
  if (!hasSchedule(course)) return [];
  return [{ days: course.days, startTime: course.startTime, endTime: course.endTime, location: course.location }];
};

export const creditHours = (course: Course): number => {
  const n = parseInt(course.hours ?? '', 10);
  return Number.isFinite(n) ? n : 0;
};

const CLASS_TYPE_LABEL: Record<string, string> = { theoretical: 'نظري', practical: 'عملي', exercise: 'تدريب' };

/** The activity in Arabic, as the portal names it (used to match sections, never translated). */
export const activityRaw = (course: Course): string | null =>
  course.activity?.trim() || (course.classType ? CLASS_TYPE_LABEL[course.classType] : null);

/** Sections of a course with the same activity are alternatives to each other. */
export const activityKey = (course: Course): string => (activityRaw(course) ?? '').trim();
