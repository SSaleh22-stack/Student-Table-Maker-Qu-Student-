/**
 * QU Student section watch (Cloudflare Worker).
 *
 * A student watches a course or one section in the app (the bells) and picks what to hear about:
 * a section opened, closed, was added or removed, or its time or instructor changed. When the app is
 * closed, this Worker keeps reading QU's public «المقررات المطروحة» page for the student's campus,
 * degree, major and term (no sign-in: the page the app's no-sign-in import reads) and sends a push
 * notification for those changes. Nothing that signs the student in ever reaches it.
 *
 * Each phone has its own Durable Object (Watcher) with a 5-minute alarm. The page itself is read by
 * one Pages object per page and term (./pages.js), at most once every 4 minutes however many phones
 * watch it.
 *
 * Every request: POST, JSON, header  Authorization: Bearer <device id: 64 hex, random, made by the app>
 *   /v1/watch   { watches: { code, section?, events }[], source: { campus, degree, collegeId, major,
 *               term, …labels }, pushToken, lang: 'ar'|'en' }  (mobile-app/src/lib/sectionWatch.ts)
 *               → { ok: true, state, lastRead }   (a new page or watch is read right away)
 *   /v1/status  → { ok: true, state, lastRead, codes }
 *   /v1/stop    → { ok: true }                    (deletes everything kept for the phone)
 *   /v1/swaps/… → «تبديل الشعب», section swap requests per campus (./swaps.js)
 * Errors: { ok: false, error: 'bad-request' | 'busy' }
 * Public GET routes, also readable from the website (qustudent.net, CORS: ./web.js):
 *   /v1/backup/…  → the offered courses backup copy (./backup.js)
 *   /v1/offered/… → the website's no-sign-in import: a university's public page read now (./offered.js)
 * Apps from before the public page sent a portal session instead of a source: they get 'idle'.
 *
 * Secret: EXPO_ACCESS_TOKEN (optional). See README.md.
 */
import { DurableObject } from 'cloudflare:workers';

import { displayCode } from '../../mobile-app/src/lib/courseCode.ts';
import { cleanSource, cleanWatches, sourceKey, watchedCodes } from '../../mobile-app/src/lib/sectionWatch.ts';
import { backupRoute } from './backup.js';
import { applyRead, samePage, SLOW_AFTER } from './check.js';
import { offeredRoute } from './offered.js';
import { isPushToken, sendPush } from './push.js';
import { sha256Hex } from './secret.js';
import { swapRoute } from './swaps.js';
import { preflight, withCors } from './web.js';

const INTERVAL_MS = 5 * 60_000;
/** After several failed reads in a row (QU down), read less often. */
const SLOW_INTERVAL_MS = 15 * 60_000;
/** A phone the app hasn't talked to for this long is forgotten. */
const FORGET_MS = 14 * 24 * 3600_000;
/** A read asked for by the app runs at most this often. */
const MANUAL_GAP_MS = 60_000;
const MAX_BODY = 20_000;
/** Records saved before the watch read the public page: what they kept is dropped. */
const VERSION = 3;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** The watches a record holds: older records kept course codes ("tell me when a section opens"). */
const watchesOf = (w) => (w.watches ? w.watches : cleanWatches(w.codes ?? []));

export class Watcher extends DurableObject {
  async #load() {
    const w = (await this.ctx.storage.get('w')) ?? null;
    if (w && (w.v ?? 0) < VERSION) {
      // A portal session and the signed-in page's sections: never used again.
      delete w.cookie;
      delete w.sections;
      delete w.failingSince;
      w.v = VERSION;
      if (!w.source) w.state = 'idle';
    }
    return w;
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
    if (!w.source) {
      w.state = 'idle';
      await this.#save(w);
      await this.ctx.storage.deleteAlarm();
      return w;
    }
    const read = await this.env.PAGES.get(this.env.PAGES.idFromName(sourceKey(w.source))).read(w.source);
    const now = Date.now();
    const messages = applyRead(w, read, now);
    await this.#save(w);
    await this.ctx.storage.setAlarm(now + ((w.failures ?? 0) > SLOW_AFTER ? SLOW_INTERVAL_MS : INTERVAL_MS));

    // What happened, without anything about the student: the outcome, sections seen, alerts to send.
    console.log('Check', w.state, w.state === 'failed' ? w.reason : '', `sections=${w.sections?.length ?? 0}`, `alerts=${messages.length}`);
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
  async watch({ watches, pushToken, lang, source }) {
    const prev = await this.#load();
    const now = Date.now();
    const w = prev ?? { v: VERSION, state: 'idle' };
    const codes = new Set(watchedCodes(watches).map(displayCode));
    if (codes.size === 0) {
      await this.#wipe();
      return { state: 'idle' };
    }
    // Another page or term: nothing read before is compared with it.
    if (!samePage(w.source, source)) {
      delete w.sections;
      delete w.readKey;
      delete w.lastRead;
      w.failures = 0;
      w.state = 'idle';
    }
    // A course no longer watched drops out of the saved state, so watching it again starts fresh.
    if (w.sections) w.sections = w.sections.filter((s) => codes.has(displayCode(s.code)));
    w.watches = watches;
    delete w.codes;
    w.source = source ?? undefined;
    w.push = pushToken;
    w.lang = lang;
    w.touched = now;
    if (source && (!w.lastManual || now - w.lastManual >= MANUAL_GAP_MS)) {
      w.lastManual = now;
      const done = await this.#check(w);
      return done ? { state: done.state, lastRead: done.lastRead ?? null } : { state: 'idle' };
    }
    await this.#save(w);
    if (source && !(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(now + INTERVAL_MS);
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
export { Offered } from './offered.js';
export { Pages } from './pages.js';
export { Swaps } from './swaps.js';

export default {
  /** Every 6 hours: keeps the backup's 48-hour cycle going (./backup.js). */
  async scheduled(_event, env) {
    await env.BACKUP.get(env.BACKUP.idFromName('backup')).ensure();
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const isPublic = url.pathname.startsWith('/v1/backup/') || url.pathname.startsWith('/v1/offered/');
    if (request.method === 'OPTIONS' && isPublic) return preflight(origin);
    // The offered courses backup: public, read-only, for the no-sign-in import (./backup.js).
    if (request.method === 'GET' && url.pathname.startsWith('/v1/backup/')) {
      if (env.LIMITER) {
        const { success } = await env.LIMITER.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
        if (!success) return withCors(json({ ok: false, error: 'busy' }, 429), origin);
      }
      return withCors((await backupRoute(url, env)) ?? json({ ok: false, error: 'not-found' }, 404), origin);
    }
    // The website's no-sign-in import: a university's public page, read now (./offered.js).
    if (request.method === 'GET' && url.pathname.startsWith('/v1/offered/')) {
      const limiter = env.WEB_LIMITER ?? env.LIMITER;
      if (limiter) {
        const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') ?? 'unknown' });
        if (!success) return withCors(json({ ok: false, error: 'busy' }, 429), origin);
      }
      return withCors((await offeredRoute(url, env)) ?? json({ ok: false, error: 'not-found' }, 404), origin);
    }
    const swap = /^\/v1\/swaps\/([a-z]+)$/.exec(url.pathname);
    if (request.method !== 'POST' || (!swap && !['/v1/watch', '/v1/status', '/v1/stop'].includes(url.pathname))) {
      return json({ ok: false, error: 'not-found' }, 404);
    }

    if (env.LIMITER) {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const { success } = await env.LIMITER.limit({ key: ip });
      if (!success) return json({ ok: false, error: 'busy' }, 429);
    }

    const deviceId = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!/^[0-9a-f]{64}$/.test(deviceId)) return json({ ok: false, error: 'bad-request' }, 400);
    const hash = await sha256Hex(deviceId);

    const text = await request.text();
    if (text.length > MAX_BODY) return json({ ok: false, error: 'bad-request' }, 413);
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      return json({ ok: false, error: 'bad-request' }, 400);
    }

    // «تبديل الشعب» (./swaps.js)
    if (swap) return swapRoute(swap[1], body && typeof body === 'object' ? body : {}, hash, env, json);

    const stub = env.WATCHER.get(env.WATCHER.idFromName(hash));
    if (url.pathname === '/v1/stop') {
      await stub.stop();
      return json({ ok: true });
    }
    if (url.pathname === '/v1/status') return json({ ok: true, ...(await stub.status()) });

    // Older apps sent `codes`: course codes, each meaning "tell me when a section opens".
    const raw = Array.isArray(body.watches) ? body.watches : Array.isArray(body.codes) ? body.codes : null;
    const watches = raw ? cleanWatches(raw) : null;
    // No source: an app from before the public page (it sent a portal session). It is kept idle.
    const source = body.source == null ? null : cleanSource(body.source);
    if (!watches || !isPushToken(body.pushToken) || (body.source != null && !source)) return json({ ok: false, error: 'bad-request' }, 400);
    const lang = body.lang === 'en' ? 'en' : 'ar';
    return json({ ok: true, ...(await stub.watch({ watches, pushToken: body.pushToken, lang, source })) });
  },
};
