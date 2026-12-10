/**
 * Which room each meeting of a section is in. A section can meet in different rooms on different
 * days (MATH 204 · 1643: Tuesday in 201 ب, Sunday in 204 أ); the text and the PDF showed only the
 * first room, as if every meeting were there.
 *
 * No app imports, so the Node tests can run it.
 */
import { slotsOf } from '../sectionTimes.ts';
import type { Course } from '../types.ts';

const clean = (room: string | undefined): string | null => room?.trim() || null;

/** The room of each meeting time, in slotsOf order. A time without a room of its own is in the section's. */
export const meetingRooms = (s: Course): (string | null)[] =>
  slotsOf(s).map((t) => clean(t.location) ?? clean(s.location));

/**
 * The one room all of the section's meetings are in (null when none is given), or undefined when
 * they meet in different rooms: each time then needs its own room beside it (meetingRooms).
 */
export const sharedRoom = (s: Course): string | null | undefined => {
  const rooms = meetingRooms(s);
  if (rooms.length === 0) return clean(s.location);
  return rooms.every((r) => r === rooms[0]) ? rooms[0] : undefined;
};
