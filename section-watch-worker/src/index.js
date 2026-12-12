/**
 * QU Student section watch (Cloudflare Worker).
 *
 * A student watches a course or one section in the app (the bells) and picks what to hear about:
 * a section opened, closed, was added or removed, or its time or instructor changed. When the app is
 * closed, this Worker keeps checking the offered courses page with the student's portal session and
 * sends a push notification for those changes. No password ever reaches it: the
 * app sends the portal session (stu-gate cookies) after the student signed in on the phone. It is
 * stored encrypted, renewed by each check, and deleted when the portal ends it or the student stops.
 *
 * Each phone has its own Durable Object (Watcher) with a 5-minute alarm.
 *
 * Every request: POST, JSON, header  Authorization: Bearer <device id: 64 hex, random, made by the app>
 *   /v1/watch   { watches: { code, section?, events }[], pushToken, lang: 'ar'|'en', cookies?: string }
 *               (mobile-app/src/lib/sectionWatch.ts; older apps sent codes: string[])
 *               → { ok: true, state, lastRead }   (with cookies: the portal is checked right away)
 *   /v1/status  → { ok: true, state, lastRead, codes }
 *   /v1/stop    → { ok: true }                    (deletes everything kept for the phone)
 * Errors: { ok: false, error: 'not-allowed' (with `device`) | 'bad-request' | 'busy' | 'not-configured' }
 *
 * Secrets: SESSION_KEY, ALLOWED_DEVICES, EXPO_ACCESS_TOKEN (optional). See README.md.
 */
import { DurableObject } from 'cloudflare:workers';

import { displayCode } from '../../mobile-app/src/lib/courseCode.ts';
import { cleanWatches, findChanges, watchedCodes } from '../../mobile-app/src/lib/sectionWatch.ts';
import { backupRoute } from './backup.js';
import { noteFailure } from './failures.js';
import { fetchOffered } from './portal.js';
import { changeMessages, isPushToken, lostMessage, sendPush, signedOutMessage } from './push.js';
import { open, seal, sha256Hex } from './secret.js';

const INTERVAL_MS = 5 * 60_000;
/** After several failed checks in a row (portal down), check less often. */
const SLOW_INTERVAL_MS = 15 * 60_000;
/** A phone the app hasn't talked to for this long is forgotten. */
const FORGET_MS = 14 * 24 * 3600_000;
/** A check asked for by the app runs at most this often. */
const MANUAL_GAP_MS = 60_000;
const MAX_BODY = 20_000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** Only what is needed to notice a change and name the section, for the watched courses. */
const slim = (courses, codes) => {
  const watched = new Set(codes.map(displayCode));
  return courses
    .filter((c) => watched.has(displayCode(c.code)))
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

/** The watches a record holds: older records kept course codes ("tell me when a section opens"). */
const watchesOf = (w) => (w.watches ? w.watches : cleanWatches(w.codes ?? []));

export class Watcher extends DurableObject {
  async #load() {
    return (await this.ctx.storage.get('w')) ?? null;
  }

  async #save(w) {
    await this.ctx.storage.put('w', w);
  }

  async #wipe() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /** Reads the page once and acts on it; returns the record as saved (or null if wiped). */
  async #check(w) {
    const cookies = w.cookie ? await open(w.cookie, this.env.SESSION_KEY) : null;
    if (!cookies) {
      w.state = 'signedOut';
      delete w.cookie;
      await this.#save(w);
      await this.ctx.storage.deleteAlarm();
      return w;
    }
    const r = await fetchOffered(cookies);
    const now = Date.now();
    let messages = [];
    if (r.kind === 'ok') {
      const watches = watchesOf(w);
      const fresh = slim(r.courses, watchedCodes(watches));
      // Sections saved before times and instructors were kept (v < 2) would all look changed: that
      // read only starts the comparison.
      if (w.sections && w.v >= 2) messages = changeMessages(findChanges(w.sections, fresh, watches), w.lang);
      w.v = 2;
      w.sections = fresh;
      w.cookie = await seal(r.cookies, this.env.SESSION_KEY);
      w.state = 'ok';
      w.lastRead = now;
      w.failures = 0;
      delete w.failingSince;
    } else if (r.kind === 'signedOut') {
      if (w.state !== 'signedOut') messages = [signedOutMessage(w.lang)];
      delete w.cookie;
      w.state = 'signedOut';
    } else if (noteFailure(w, now, r.kind === 'empty' ? 'empty' : r.reason)) {
      // An hour without reading the page: tell the student once, and wait for them to reconnect.
      messages = [lostMessage(w.lang)];
    } else if (r.kind === 'empty') {
      w.cookie = await seal(r.cookies, this.env.SESSION_KEY);
    }
    await this.#save(w);

    if (w.state === 'signedOut' || w.state === 'lost') await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(now + ((w.failures ?? 0) > 6 ? SLOW_INTERVAL_MS : INTERVAL_MS));

    // What happened, without anything about the student: the outcome, sections seen, alerts to send.
    console.log('Check', w.state, w.state === 'failed' || w.state === 'lost' ? w.reason : '', `sections=${w.sections?.length ?? 0}`, `alerts=${messages.length}`);
    if (messages.length && w.push) {
      const sent = await sendPush(w.push, messages, this.env.EXPO_ACCESS_TOKEN);
      console.log('Push', sent);
      // The app was removed from the phone: nobody to tell any more.
      if (sent === 'gone') {
        await this.#wipe();
        return null;
      }
    }
    return w;
  }

  /** The app starts or updates the watch. */
  async watch({ watches, pushToken, lang, cookies }) {
    const prev = await this.#load();
    const now = Date.now();
    const w = prev ?? { v: 2, state: 'idle' };
    const codes = new Set(watchedCodes(watches).map(displayCode));
    // A course no longer watched drops out of the saved state, so watching it again starts fresh.
    if (w.sections) w.sections = w.sections.filter((s) => codes.has(displayCode(s.code)));
    w.watches = watches;
    delete w.codes;
    w.push = pushToken;
    w.lang = lang;
    w.touched = now;
    if (codes.size === 0) {
      await this.#wipe();
      return { state: 'idle' };
    }
    if (cookies) {
      w.cookie = await seal(cookies, this.env.SESSION_KEY);
      // Signed in again: a watch that stopped (signed out, or an hour without the portal) starts again.
      if (w.state === 'signedOut' || w.state === 'lost') w.state = 'idle';
      delete w.failingSince;
      w.failures = 0;
      if (!w.lastManual || now - w.lastManual >= MANUAL_GAP_MS) {
        w.lastManual = now;
        const done = await this.#check(w);
        return done ? { state: done.state, lastRead: done.lastRead ?? null } : { state: 'idle' };
      }
    }
    await this.#save(w);
    if (w.cookie && w.state !== 'signedOut' && !(await this.ctx.storage.getAlarm())) {
      await this.ctx.storage.setAlarm(now + INTERVAL_MS);
    }
    return { state: w.state, lastRead: w.lastRead ?? null };
  }

  async status() {
    const w = await this.#load();
    if (!w) return { state: 'idle', lastRead: null, codes: [] };
    w.touched = Date.now();
    await this.#save(w);
    return { state: w.state, lastRead: w.lastRead ?? null, codes: watchedCodes(watchesOf(w)) };
  }

  async stop() {
    await this.#wipe();
  }

  async alarm() {
    const w = await this.#load();
    if (!w) return;
    if (!w.touched || Date.now() - w.touched > FORGET_MS || !watchesOf(w).length) {
      await this.#wipe();
      return;
    }
    await this.#check(w);
  }
}

export { Backup } from './backup.js';

export default {
  /** Every 6 hours: keeps the backup's 48-hour cycle going (./backup.js). */
  async scheduled(_event, env) {
    await env.BACKUP.get(env.BACKUP.idFromName('backup')).ensure();
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    // The offered courses backup: public, read-only, for the app's no-sign-in import (./backup.js).
    if (request.method === 'GET' && url.pathname.startsWith('/v1/backup/')) {
      if (env.LIMITER) {
        const { success } = await env.LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
        if (!success) return json({ ok: false, error: 'busy' }, 429);
      }
      return (await backupRoute(url, env)) ?? json({ ok: false, error: 'not-found' }, 404);
    }
    if (request.method !== 'POST' || !['/v1/watch', '/v1/status', '/v1/stop'].includes(url.pathname)) {
      return json({ ok: false, error: 'not-found' }, 404);
    }
    if (!env.SESSION_KEY) return json({ ok: false, error: 'not-configured' }, 503);

    if (env.LIMITER) {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return json({ ok: false, error: 'busy' }, 429);
    }

    const deviceId = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!/^[0-9a-f]{64}$/.test(deviceId)) return json({ ok: false, error: 'bad-request' }, 400);
    const hash = await sha256Hex(deviceId);
    const device = hash.slice(0, 16);
    const allowed = String(env.ALLOWED_DEVICES ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (!allowed.includes('*') && !allowed.includes(device)) {
      console.log('Not allowed', device);
      return json({ ok: false, error: 'not-allowed', device }, 403);
    }

    const text = await request.text();
    if (text.length > MAX_BODY) return json({ ok: false, error: 'bad-request' }, 413);
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      return json({ ok: false, error: 'bad-request' }, 400);
    }

    const stub = env.WATCHER.get(env.WATCHER.idFromName(hash));
    if (url.pathname === '/v1/stop') {
      await stub.stop();
      return json({ ok: true });
    }
    if (url.pathname === '/v1/status') return json({ ok: true, ...(await stub.status()) });

    // Older apps sent `codes`: course codes, each meaning "tell me when a section opens".
    const raw = Array.isArray(body.watches) ? body.watches : Array.isArray(body.codes) ? body.codes : null;
    const watches = raw ? cleanWatches(raw) : null;
    const cookies = body.cookies == null ? null : typeof body.cookies === 'string' && body.cookies.length <= 8000 ? body.cookies : undefined;
    if (!watches || !isPushToken(body.pushToken) || cookies === undefined) return json({ ok: false, error: 'bad-request' }, 400);
    const lang = body.lang === 'en' ? 'en' : 'ar';
    return json({ ok: true, ...(await stub.watch({ watches, pushToken: body.pushToken, lang, cookies })) });
  },
};
