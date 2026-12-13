/**
 * «تبديل الشعب»: the section swap requests of one campus (mobile-app/src/lib/swaps.ts has the rules).
 *
 * One Swaps object per university and campus keeps that campus's requests. A request holds the course,
 * the section wanted, the section offered (or none), a WhatsApp number, the owner (a hash of the
 * phone's random id, never the id) and the owner's push token. The list never carries the WhatsApp
 * number: it comes one request at a time, when a student taps «واتساب».
 *
 * A new request tells the owners of the requests it suits (a direct swap, or the section they want
 * when they offer none) with a push notification. Requests are gone 45 days after they are posted;
 * three reports from different phones hide one from the list (its owner still sees it).
 *
 * Routes (POST, JSON, header  Authorization: Bearer <device id>), every body with  place: { university,
 * campus, campusLabel? }:
 *   /v1/swaps/list    { pushToken? }            → { ok, items: SwapItem[] }  (open, not hidden, + the phone's own)
 *   /v1/swaps/add     { post, pushToken?, lang } → { ok, item }               errors: 'bad-request' | 'too-many'
 *   /v1/swaps/done    { id }                    → { ok }
 *   /v1/swaps/delete  { id }                    → { ok }
 *   /v1/swaps/contact { id }                    → { ok, whatsapp }           errors: 'gone'
 *   /v1/swaps/report  { id }                    → { ok }
 */
import { DurableObject } from 'cloudflare:workers';

import { cleanPlace, cleanPost, MAX_OPEN, notifies, placeKey, REPORTS_TO_HIDE, SWAP_TTL_MS } from '../../mobile-app/src/lib/swaps.ts';
import { isPushToken, sendPush } from './push.js';
import { matchMessage } from './swapMessages.js';

const DAY_MS = 24 * 3600_000;
const ID = /^[0-9a-f]{16}$/;

/** The request as the list shows it, for one phone. */
const itemFor = (r, owner) => ({
  id: r.id,
  code: r.code,
  ...(r.name ? { name: r.name } : {}),
  ...(r.college ? { college: r.college } : {}),
  want: r.want,
  has: r.has ?? null,
  createdAt: r.createdAt,
  status: r.status,
  ...(r.doneAt ? { doneAt: r.doneAt } : {}),
  ...(r.owner === owner ? { mine: true } : {}),
  ...(r.owner === owner && (r.reports?.length ?? 0) >= REPORTS_TO_HIDE ? { hidden: true } : {}),
});

const visibleTo = (r, owner) => r.owner === owner || (r.status === 'open' && (r.reports?.length ?? 0) < REPORTS_TO_HIDE);

export class Swaps extends DurableObject {
  /** Every request, after dropping the expired ones. */
  async #all(now = Date.now()) {
    const map = await this.ctx.storage.list({ prefix: 'r:' });
    const out = [];
    const old = [];
    for (const [key, r] of map) {
      if (now - r.createdAt > SWAP_TTL_MS) old.push(key);
      else out.push(r);
    }
    if (old.length) await this.ctx.storage.delete(old);
    return out;
  }

  async #get(id) {
    if (!ID.test(id ?? '')) return null;
    const r = await this.ctx.storage.get(`r:${id}`);
    return r && Date.now() - r.createdAt <= SWAP_TTL_MS ? r : null;
  }

  /** Keeps a daily clean-up while anything is stored (the WhatsApp numbers go with the requests). */
  async #keepAlarm() {
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
  }

  async alarm() {
    const left = await this.#all();
    if (left.length) await this.ctx.storage.setAlarm(Date.now() + DAY_MS);
  }

  /** The list for one phone; a fresh push token replaces the old one on its open requests. */
  async list(owner, pushToken) {
    const all = await this.#all();
    if (pushToken) {
      const stale = all.filter((r) => r.owner === owner && r.status === 'open' && r.push !== pushToken);
      for (const r of stale) {
        r.push = pushToken;
        await this.ctx.storage.put(`r:${r.id}`, r);
      }
    }
    return all
      .filter((r) => visibleTo(r, owner))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => itemFor(r, owner));
  }

  async add(owner, post, pushToken, lang, pushAuth) {
    const all = await this.#all();
    const now = Date.now();
    const open = all.filter((r) => r.owner === owner && r.status === 'open');
    if (open.length >= MAX_OPEN) return { error: 'too-many' };
    // The same swap posted again (a double tap): the one already there.
    const same = open.find((r) => r.code === post.code && r.want.num === post.want.num && (r.has?.num ?? null) === (post.has?.num ?? null));
    if (same) return { item: itemFor(same, owner) };

    const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const r = { id, owner, ...post, has: post.has ?? null, createdAt: now, status: 'open', reports: [], push: pushToken ?? null, lang };
    await this.ctx.storage.put(`r:${id}`, r);
    await this.#keepAlarm();

    // Tell the owners of the open requests this one suits (one message per phone).
    const told = new Set([owner]);
    const sends = [];
    for (const o of all) {
      if (o.status !== 'open' || !o.push || told.has(o.owner) || (o.reports?.length ?? 0) >= REPORTS_TO_HIDE) continue;
      if (!notifies(o, r)) continue;
      told.add(o.owner);
      sends.push(sendPush(o.push, [matchMessage(o, r)], pushAuth).then((s) => (s === 'gone' ? o : null)));
    }
    if (sends.length) {
      const gone = (await Promise.all(sends)).filter(Boolean);
      // The app was removed from that phone: its token is no use any more.
      for (const o of gone) {
        o.push = null;
        await this.ctx.storage.put(`r:${o.id}`, o);
      }
      console.log('Swap match push', sends.length, `gone=${gone.length}`);
    }
    return { item: itemFor(r, owner) };
  }

  async done(owner, id) {
    const r = await this.#get(id);
    if (!r || r.owner !== owner) return false;
    if (r.status !== 'done') {
      r.status = 'done';
      r.doneAt = Date.now();
      r.push = null;
      await this.ctx.storage.put(`r:${id}`, r);
    }
    return true;
  }

  async remove(owner, id) {
    const r = await this.#get(id);
    if (!r || r.owner !== owner) return false;
    await this.ctx.storage.delete(`r:${id}`);
    return true;
  }

  async contact(owner, id) {
    const r = await this.#get(id);
    if (!r || !visibleTo(r, owner) || r.status !== 'open') return null;
    return r.whatsapp;
  }

  async report(owner, id) {
    const r = await this.#get(id);
    if (!r || r.owner === owner) return false;
    r.reports = r.reports ?? [];
    if (!r.reports.includes(owner)) {
      r.reports.push(owner);
      await this.ctx.storage.put(`r:${id}`, r);
      if (r.reports.length === REPORTS_TO_HIDE) console.log('Swap hidden after reports');
    }
    return true;
  }
}

const ROUTES = new Set(['list', 'add', 'done', 'delete', 'contact', 'report']);

/** Handles /v1/swaps/<route> for one phone (already checked: POST, device id, body size). */
export async function swapRoute(route, body, owner, env, json) {
  if (!ROUTES.has(route)) return json({ ok: false, error: 'not-found' }, 404);
  const place = cleanPlace(body.place);
  if (!place) return json({ ok: false, error: 'bad-request' }, 400);
  const stub = env.SWAPS.get(env.SWAPS.idFromName(placeKey(place)));
  const pushToken = isPushToken(body.pushToken) ? body.pushToken : null;

  if (route === 'list') return json({ ok: true, items: await stub.list(owner, pushToken) });
  if (route === 'add') {
    const post = cleanPost(body.post);
    if (!post) return json({ ok: false, error: 'bad-request' }, 400);
    const lang = body.lang === 'en' ? 'en' : 'ar';
    const r = await stub.add(owner, post, pushToken, lang, env.EXPO_ACCESS_TOKEN);
    return r.error ? json({ ok: false, error: r.error }, 409) : json({ ok: true, item: r.item });
  }
  const id = typeof body.id === 'string' ? body.id : '';
  if (route === 'contact') {
    const whatsapp = await stub.contact(owner, id);
    return whatsapp ? json({ ok: true, whatsapp }) : json({ ok: false, error: 'gone' }, 404);
  }
  const done = route === 'done' ? await stub.done(owner, id) : route === 'delete' ? await stub.remove(owner, id) : await stub.report(owner, id);
  return done ? json({ ok: true }) : json({ ok: false, error: 'gone' }, 404);
}
