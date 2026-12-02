/**
 * One check of Blackboard: reads the calendar link and the student's Outlook (whichever are
 * connected), turns what they hold into items, saves them with each source's status, and
 * returns every item known so far. Shared by the app (components/BlackboardSync.tsx) and the
 * background check (background.ts), so it reads everything it needs from storage itself.
 *
 * When the student allowed the AI check, emails the rules cannot decide about are also sent to it
 * (aiPick.ts, aiCheck.ts) and the tasks it is sure of join the mail items.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Course } from '@/lib/types';

import { aiCheckAvailable, queueForAi, readAiConsent, runAiCheck } from './aiCheck';
import { unclearMail } from './aiPick.ts';
import { parseIcs } from './ics.ts';
import { itemsFromIcs, type CourseRef } from './items.ts';
import { itemsFromMail } from './mailItems.ts';
import { UNDATED_MAX_AGE_MS, type FoundItem } from './merge.ts';
import { outlookAccount, outlookToken } from './outlookAuth';
import { fetchMailSince } from './outlookMail';
import {
  getCalendarLink,
  patchStatus,
  readFound,
  readStatus,
  writeFound,
  type SavedFound,
  type SourceStatus,
  type SyncError,
} from './state';

/** The timetable's saved data (store/AppData.tsx), read without the React store. */
const APP_DATA_KEY = 'qu-student:v1';
const TIMEOUT_MS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The first mail check looks this far back. */
const FIRST_MAIL_LOOKBACK_MS = 30 * DAY_MS;
/** Each later check overlaps the previous one a little, in case an email arrived late. */
const MAIL_OVERLAP_MS = 60 * 60 * 1000;
/** Items due longer ago than this are dropped from what is kept. */
const KEEP_PAST_MS = 2 * DAY_MS;

/** The student's courses: the sections in the timetable, else every imported one. */
export async function readCourseRefs(): Promise<CourseRef[]> {
  try {
    const raw = await AsyncStorage.getItem(APP_DATA_KEY);
    if (!raw) return [];
    const saved = JSON.parse(raw) as { courses?: Course[]; chosenIds?: string[] };
    const courses = Array.isArray(saved.courses) ? saved.courses : [];
    const chosen = new Set(Array.isArray(saved.chosenIds) ? saved.chosenIds : []);
    const picked = courses.some((c) => chosen.has(c.id)) ? courses.filter((c) => chosen.has(c.id)) : courses;
    const byCode = new Map<string, CourseRef>();
    for (const c of picked) if (c.code && !byCode.has(c.code)) byCode.set(c.code, { code: c.code, name: c.name ?? '' });
    return [...byCode.values()];
  } catch {
    return [];
  }
}

const fetchText = async (url: string): Promise<{ status: number; text: string } | null> => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { Accept: 'text/calendar, */*' }, signal: ctrl.signal });
    return { status: res.status, text: await res.text() };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/** Reads the calendar link. Items on success, or why it failed. */
export async function readCalendar(link: string, courses: CourseRef[]): Promise<FoundItem[] | { error: SyncError }> {
  const res = await fetchText(link);
  if (!res) return { error: 'offline' };
  if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 410) return { error: 'expired' };
  if (res.status >= 400) return { error: 'server' };
  if (!/BEGIN:VCALENDAR/i.test(res.text)) return { error: 'not-calendar' };
  return itemsFromIcs(parseIcs(res.text), courses);
}

/** Items still worth keeping: due recently or later, or (without a date) from a recent email. */
const recent = (items: FoundItem[], now: number) =>
  items.filter((i) => (i.due === null ? (i.received ?? 0) > now - UNDATED_MAX_AGE_MS : i.due > now - KEEP_PAST_MS));

export interface CheckResult {
  /** Every item known now (both sources, including ones kept from earlier checks). */
  items: FoundItem[];
  /** Whether any source is connected. */
  connected: boolean;
}

/**
 * One check of every connected source. Never throws. `background`: run by the background task,
 * which has less time, so the AI check sends one batch instead of two.
 */
export async function collectFound(now = Date.now(), { background = false }: { background?: boolean } = {}): Promise<CheckResult> {
  const [link, status, kept, courses] = await Promise.all([getCalendarLink(), readStatus(), readFound(), readCourseRefs()]);
  const found: SavedFound = { calendar: recent(kept.calendar, now), mail: recent(kept.mail, now) };
  const at = new Date(now).toISOString();
  let calendar: SourceStatus | undefined = status.calendar;
  let mail: SourceStatus | undefined = status.mail;
  let mailSince = status.mailSince;

  if (link) {
    const r = await readCalendar(link, courses);
    if (Array.isArray(r)) {
      found.calendar = recent(r, now);
      calendar = { at, ok: true, count: found.calendar.length };
    } else {
      calendar = { at, ok: false, error: r.error, count: found.calendar.length };
    }
  }

  const token = await outlookToken();
  // Signed in once: a token, or a saved sign-in that failed for now (revoked, offline, refused).
  const mailConnected = typeof token === 'string' || token.error === 'revoked' || token.error === 'network' || token.error === 'denied';
  if (typeof token === 'string') {
    const since = mailSince ? Date.parse(mailSince) - MAIL_OVERLAP_MS : now - FIRST_MAIL_LOOKBACK_MS;
    const r = await fetchMailSince(token, Number.isFinite(since) ? since : now - FIRST_MAIL_LOOKBACK_MS);
    if (Array.isArray(r)) {
      const fresh = itemsFromMail(r, courses);
      const byKey = new Map(found.mail.map((i) => [i.key, i]));
      for (const i of fresh) byKey.set(i.key, i);
      if (aiCheckAvailable() && (await readAiConsent()) === 'yes') {
        await queueForAi(unclearMail(r, await outlookAccount()), now);
        // What the rules found wins over the AI's reading of the same item.
        for (const i of await runAiCheck(courses, now, background ? 1 : 2)) if (!byKey.has(i.key)) byKey.set(i.key, i);
      }
      found.mail = recent([...byKey.values()], now);
      mail = { at, ok: true, count: found.mail.length };
      mailSince = at;
    } else {
      mail = { at, ok: false, error: r.error, count: found.mail.length };
    }
  } else if (mailConnected) {
    mail = { at, ok: false, error: token.error === 'denied' ? 'denied' : token.error === 'network' ? 'offline' : 'signed-out', count: found.mail.length };
  }

  await writeFound(found);
  await patchStatus({ calendar: link ? calendar : undefined, mail: mailConnected ? mail : undefined, mailSince });
  return { items: [...found.calendar, ...found.mail], connected: !!link || mailConnected };
}
