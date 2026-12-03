/**
 * The AI check of unclear emails (aiPick.ts says which ones and what of them is sent).
 *
 * Only when the student allowed it (asked once when they connect Outlook, changeable on the
 * Blackboard screen). Each unclear email waits on the phone until the check answers about it, then
 * is remembered as done (by a hash of its id) so it is never sent twice. The emails go to a small
 * Cloudflare Worker (source and setup: email-check-worker/ at the repo root), which asks Claude
 * (Anthropic) and keeps nothing. The Anthropic key lives only on the Worker.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { itemsFromAi, readAiAnswer, type AiEmail } from './aiPick.ts';
import type { CourseRef } from './items.ts';
import { stableHash, type FoundItem } from './merge.ts';

/** The deployed Worker's URL, printed by `npx wrangler deploy` in email-check-worker/. */
export const AI_CHECK_URL = 'https://qu-student-email-check.qasd-trips.workers.dev';

const CONSENT_KEY = 'qu-student:blackboard:ai-consent:v1';
const QUEUE_KEY = 'qu-student:blackboard:ai:v1';
const TIMEOUT_MS = 30_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Emails per request (the Worker takes at most 5). */
const BATCH = 5;
/** At most this many emails wait; the newest are kept. */
const MAX_PENDING = 40;
/** An email still unchecked after this long is dropped. */
const PENDING_MAX_AGE_MS = 14 * DAY_MS;
/** An email the Worker failed on this many times is dropped. */
const MAX_TRIES = 3;
/** How long a checked email is remembered: longer than the first mail check looks back (30 days). */
const KEEP_DONE_MS = 40 * DAY_MS;

export const aiCheckAvailable = (): boolean => !!AI_CHECK_URL;

export type AiConsent = 'yes' | 'no';

/** The student's answer, or null when they were not asked yet. */
export async function readAiConsent(): Promise<AiConsent | null> {
  try {
    const v = await AsyncStorage.getItem(CONSENT_KEY);
    return v === 'yes' || v === 'no' ? v : null;
  } catch {
    return null;
  }
}

/** Saves the student's answer. Saying no also drops the emails waiting to be checked. */
export async function setAiConsent(v: AiConsent): Promise<void> {
  await AsyncStorage.setItem(CONSENT_KEY, v).catch(() => {});
  if (v === 'no') await AsyncStorage.removeItem(QUEUE_KEY).catch(() => {});
}

/** On signing out of Outlook: the answer and the waiting emails are forgotten (asked again next time). */
export async function forgetAi(): Promise<void> {
  await AsyncStorage.multiRemove([CONSENT_KEY, QUEUE_KEY]).catch(() => {});
}

interface Pending extends AiEmail {
  tries?: number;
}

interface Saved {
  pending: Pending[];
  /** stableHash(email id) → when it arrived (ms). */
  done: Record<string, number>;
}

const readSaved = async (): Promise<Saved> => {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Saved>) : null;
    return {
      pending: Array.isArray(v?.pending) ? v.pending : [],
      done: v?.done && typeof v.done === 'object' ? v.done : {},
    };
  } catch {
    return { pending: [], done: {} };
  }
};

/** Old entries dropped, the newest pending kept. */
const tidy = (s: Saved, now: number): Saved => {
  const done: Record<string, number> = {};
  for (const [k, at] of Object.entries(s.done)) if (typeof at === 'number' && at > now - KEEP_DONE_MS) done[k] = at;
  const pending = s.pending
    .filter((e) => e.received > now - PENDING_MAX_AGE_MS)
    .sort((a, b) => b.received - a.received)
    .slice(0, MAX_PENDING);
  return { pending, done };
};

const writeSaved = (s: Saved, now: number) => AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(tidy(s, now))).catch(() => {});

/** Adds unclear emails to wait for the check, except ones checked or waiting already. */
export async function queueForAi(emails: readonly AiEmail[], now = Date.now()): Promise<void> {
  if (!emails.length) return;
  const s = await readSaved();
  const waiting = new Set(s.pending.map((e) => e.id));
  for (const e of emails) {
    if (waiting.has(e.id) || s.done[stableHash(e.id)] !== undefined) continue;
    s.pending.push(e);
    waiting.add(e.id);
  }
  await writeSaved(s, now);
}

/** Sends one batch. The answer per email, or null when the Worker could not be reached or refused. */
async function ask(emails: readonly AiEmail[], courses: readonly CourseRef[]) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(AI_CHECK_URL, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        emails: emails.map((e) => ({
          id: e.id,
          source: e.source,
          received: new Date(e.received).toISOString(),
          subject: e.subject,
          text: e.text,
          course: e.course,
        })),
        courses: courses.slice(0, 20).map((c) => ({ code: c.code, name: c.name })),
      }),
    });
    if (!res.ok) return null;
    return readAiAnswer(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let running = false;

/**
 * Checks waiting emails, newest first, in up to `batches` requests. Returns the items found (only
 * tasks the AI is sure of). Emails the Worker could not check wait for the next time. Never throws.
 */
export async function runAiCheck(courses: readonly CourseRef[], now = Date.now(), batches = 2): Promise<FoundItem[]> {
  if (running || !aiCheckAvailable()) return [];
  running = true;
  try {
    const s = tidy(await readSaved(), now);
    const items: FoundItem[] = [];
    let changed = false;
    for (let b = 0; b < batches && s.pending.length; b++) {
      const batch = s.pending.slice(0, BATCH);
      const answer = await ask(batch, courses);
      if (!answer) break;
      changed = true;
      const keep: Pending[] = [];
      for (const e of batch) {
        const r = answer.get(e.id);
        if (Array.isArray(r)) {
          items.push(...itemsFromAi(e, r, courses));
          s.done[stableHash(e.id)] = e.received;
        } else if ((e.tries ?? 0) + 1 >= MAX_TRIES) {
          s.done[stableHash(e.id)] = e.received;
        } else {
          keep.push({ ...e, tries: (e.tries ?? 0) + 1 });
        }
      }
      s.pending = [...s.pending.slice(BATCH), ...keep];
      // Failed ones go to the back for the rest of this check; stop when only they are left.
      if (keep.length === batch.length) break;
    }
    if (changed) await writeSaved(s, now);
    return items;
  } catch {
    return [];
  } finally {
    running = false;
  }
}
