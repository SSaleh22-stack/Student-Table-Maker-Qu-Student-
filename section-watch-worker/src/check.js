/**
 * Reading a watched page (./pages.js) and what one read does to a phone's record (index.js Watcher),
 * kept apart from the Durable Objects so the tests can run them.
 */
import { displayCode } from '../../mobile-app/src/lib/courseCode.ts';
import { loadGuestCourses } from '../../mobile-app/src/lib/portal/guest.ts';
import { addTold, changeKey, cleanTold, findChanges, sourceKey, toldSince, watchedCodes } from '../../mobile-app/src/lib/sectionWatch.ts';
import { changeMessages } from './push.js';

/** After this many failed reads in a row (QU down), read less often. */
export const SLOW_AFTER = 6;
/** A message Expo didn't take is sent again with the next check's, for this long. */
export const OUTBOX_MS = 24 * 3600_000;
/** At most this many messages wait to be sent again. */
const MAX_OUTBOX = 6;
/** Expo's receipt (whether Firebase or Apple delivered a message) is asked for this long after the send. */
export const RECEIPT_AFTER_MS = 15 * 60_000;
/** Expo keeps receipts a day. */
const TICKETS_FOR_MS = 24 * 3600_000;
const MAX_TICKETS = 20;

/** Only what is needed to notice a change and name the section (for the watched courses, when given). */
export const slim = (courses, codes) => {
  const watched = codes ? new Set(codes.map(displayCode)) : null;
  return courses
    .filter((c) => !watched || watched.has(displayCode(c.code)))
    .map((c) => ({
      code: c.code,
      name: c.name,
      section: c.section,
      activity: c.activity,
      classType: c.classType,
      status: c.status,
      days: c.days,
      startTime: c.startTime,
      endTime: c.endTime,
      timeSlots: c.timeSlots,
      instructor: c.instructor,
    }));
};

/** Whether two sources name the same page and term. */
export const samePage = (a, b) => !!a && !!b && sourceKey(a) === sourceKey(b);

/**
 * Acts on one read of the record's page (`w` is changed in place) and returns the push messages
 * (each with `keys`, the changes it tells).
 * Only a read of the same page and term as the last one is compared with it: section numbers repeat
 * from one term to the next with another open / closed state, so a new term (the latest moved on,
 * or the student picked another) only starts the comparison.
 * A change the app already told the student (it read the page itself, while open, since our last
 * read: `w.told`, from POST /v1/told) is left out.
 * @param {{ ok: true, term: string, courses: object[], at?: number } | { ok: false, reason: string }} read
 */
export function applyRead(w, read, now) {
  if (!read.ok) {
    w.state = 'failed';
    w.failures = (w.failures ?? 0) + 1;
    w.reason = read.reason;
    return [];
  }
  const watches = w.watches ?? [];
  const key = sourceKey({ ...w.source, term: read.term });
  const fresh = slim(read.courses, watchedCodes(watches));
  const found = w.sections && w.readKey === key ? findChanges(w.sections, fresh, watches) : [];
  // When the page was last read (a shared read can be a few minutes older than our check).
  const since = w.readAt ?? w.lastRead ?? 0;
  w.told = cleanTold(w.told, now);
  const changes = found.filter((c) => !toldSince(w.told, changeKey(c), since));
  if (!w.told.length) delete w.told;
  w.sections = fresh;
  w.readKey = key;
  w.state = 'ok';
  w.lastRead = now;
  w.readAt = read.at ?? now;
  w.failures = 0;
  delete w.reason;
  return changeMessages(changes, w.lang);
}

/**
 * The messages to send now: what an earlier send left (a day at most, and not what the app has told
 * since), then the new ones. They stay in the record (`w.outbox`) until Expo takes them, so a send
 * that fails, or a check cut short, doesn't lose a change.
 */
export function toSend(w, messages, now) {
  const told = w.told ?? [];
  const waiting = (w.outbox ?? []).filter((m) => now - m.at < OUTBOX_MS && !m.keys.every((k) => toldSince(told, k, m.at)));
  const outbox = [...waiting, ...messages.map((m) => ({ ...m, at: now }))].slice(-MAX_OUTBOX);
  if (outbox.length) w.outbox = outbox;
  else delete w.outbox;
  return outbox;
}

/**
 * After a send: the messages Expo took leave the outbox; their changes go to `w.sent` (the app
 * doesn't tell them again: /v1/watch and /v1/status give it the list) and their tickets wait for a
 * receipt. The others stay in the outbox for the next check.
 */
export function afterSend(w, messages, push, now) {
  const left = [];
  const sentKeys = [];
  const tickets = (w.tickets ?? []).filter((t) => now - t.at < TICKETS_FOR_MS);
  messages.forEach((m, i) => {
    const ticket = push.tickets[i];
    if (ticket?.id) {
      sentKeys.push(...m.keys);
      tickets.push({ id: ticket.id, keys: m.keys, at: now });
    } else left.push(m);
  });
  if (left.length) w.outbox = left;
  else delete w.outbox;
  if (sentKeys.length) w.sent = addTold(w.sent, sentKeys, now);
  if (tickets.length) w.tickets = tickets.slice(-MAX_TICKETS);
  else delete w.tickets;
}

/** The tickets old enough to ask Expo what became of them. */
export const dueTickets = (w, now) => (w.tickets ?? []).filter((t) => now - t.at >= RECEIPT_AFTER_MS);

/**
 * Acts on Expo's receipts (ticket id → 'ok' or an error): a message Firebase or Apple didn't deliver
 * is taken out of `w.sent`, so the app tells the student itself the next time it reads the page.
 * Returns the errors (for the log) and whether the app is gone from the phone.
 */
export function applyReceipts(w, receipts, now) {
  const errors = [];
  let gone = false;
  const left = [];
  for (const t of w.tickets ?? []) {
    const r = receipts[t.id];
    if (!r) {
      if (now - t.at < TICKETS_FOR_MS) left.push(t);
      continue;
    }
    if (r === 'ok') continue;
    errors.push(r);
    if (r === 'DeviceNotRegistered') gone = true;
    if (w.sent) w.sent = w.sent.filter((s) => !t.keys.includes(s.key));
  }
  if (left.length) w.tickets = left;
  else delete w.tickets;
  return { errors, gone };
}

/**
 * Reads the page once: its term and sections (only what a watch compares and a push names), or why
 * not. A page without sections (QU's answer cut short) counts as a failed read.
 * @returns {Promise<{ ok: true, term: string, courses: object[] } | { ok: false, reason: string }>}
 */
export async function readPage(source, fetchImpl) {
  try {
    const r = await loadGuestCourses(
      { campus: source.campus, degree: source.degree, collegeId: source.collegeId, major: source.major, term: source.term },
      { campusLabel: source.campusLabel, fetchImpl },
    );
    return r.courses.length ? { ok: true, term: r.term, courses: slim(r.courses) } : { ok: false, reason: 'empty' };
  } catch (e) {
    return { ok: false, reason: typeof e?.kind === 'string' ? e.kind : 'network' };
  }
}
