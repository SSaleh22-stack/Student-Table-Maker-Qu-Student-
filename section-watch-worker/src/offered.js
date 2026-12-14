/**
 * The website's «بدون تسجيل الدخول» import (qustudent.net, web-app/src/components/guest/). A browser
 * can't read the universities' public «المقررات المطروحة» pages from another site, so the website
 * asks here and this Worker reads them right then, with the app's own readers
 * (mobile-app/src/lib/portal/offered.ts). For QU, when stu-gate can't be read, the website falls
 * back to the backup copy (./backup.js) the app uses.
 *
 * One Durable Object (Offered) per university does the reading. Like the app on a phone, it keeps
 * one guest session per portal and reads in turn (the portals' load balancers mix up sessions read
 * at once). It keeps each answer in memory for a few minutes and shares a read in progress, so many
 * students choosing the same major cost the university one read. Nothing here is about a student.
 *
 *   GET /v1/offered/lists?u                                          → { ok, campuses, degrees }
 *   GET /v1/offered/majors?u&campus&degree                           → { ok, colleges, majors }
 *   GET /v1/offered/courses?u&campus&degree&college&major&term&campusLabel
 *                                                                    → { ok, terms, term, courses, needsTimes }
 *   GET /v1/offered/plan?u&campus&degree&college&major&degreeLabel&collegeName → { ok, plan }
 *   GET /v1/offered/times?u&campus&degree&college&major&term&campusLabel&s=CODE|SECTION|ACTIVITY…
 *       (KSU, whose list has no times: the times of these sections, MAX_TIMES at most) → { ok, courses, missing }
 * Errors: { ok: false, error: 'network' | 'portal' | 'noMajor' | 'closed' | 'bad-request' | 'busy' }
 */
import { DurableObject } from 'cloudflare:workers';

import { loadCourses, loadLists, loadMajorPlan, loadMajors } from '../../mobile-app/src/lib/portal/offered.ts';
import { workerFetch } from './backup.js';
import { readQuery, sectionKey } from './web.js';

const MINUTE = 60_000;
/** How long an answer is kept and given to everyone who asks */
export const KEEP_MS = { lists: 30 * MINUTE, majors: 30 * MINUTE, courses: 3 * MINUTE, plan: 6 * 60 * MINUTE, noPlan: 30 * MINUTE, times: 10 * MINUTE };
/** How long the browser may keep each answer (seconds) */
const BROWSER_S = { lists: 600, majors: 600, courses: 120, plan: 3600, times: 300 };
const MAX_KEPT = 500;
const FAILURES = new Set(['network', 'portal', 'noMajor', 'closed']);

const failureOf = (e) => {
  const kind = e?.kind ?? e?.message;
  return FAILURES.has(kind) ? kind : 'portal';
};
const pickKey = (p) => JSON.stringify([p.campus, p.degree, p.collegeId, p.major, p.term]);

export class Offered extends DurableObject {
  /** key → { at, ms, value } */
  #kept = new Map();
  /** key → the read in progress */
  #running = new Map();

  #fresh(key) {
    const kept = this.#kept.get(key);
    return kept && Date.now() - kept.at < kept.ms ? kept : null;
  }

  #keep(key, ms, value) {
    this.#kept.delete(key);
    if (this.#kept.size >= MAX_KEPT) this.#kept.delete(this.#kept.keys().next().value);
    this.#kept.set(key, { at: Date.now(), ms, value });
  }

  /** The kept answer, or one read (shared with everyone asking meanwhile); `ms` may depend on the answer. */
  #once(key, ms, read) {
    const kept = this.#fresh(key);
    if (kept) return Promise.resolve(kept.value);
    let running = this.#running.get(key);
    if (!running) {
      running = read()
        .then((value) => {
          this.#keep(key, typeof ms === 'function' ? ms(value) : ms, value);
          return value;
        })
        .finally(() => this.#running.delete(key));
      this.#running.set(key, running);
    }
    return running;
  }

  /** A read's sections (and, for KSU, the way to read their times), for a pick and campus name. */
  #courses(uni, pick, campusLabel) {
    const key = `courses|${pickKey(pick)}|${campusLabel}`;
    return this.#once(key, KEEP_MS.courses, async () => {
      const r = await loadCourses(uni, pick, { campusLabel: campusLabel || undefined, fetchImpl: workerFetch });
      // No term asked for: the latest one, kept under its own name too.
      if (r.term !== pick.term) this.#keep(`courses|${pickKey({ ...pick, term: r.term })}|${campusLabel}`, KEEP_MS.courses, r);
      return r;
    });
  }

  /** One route's answer: { ok: true, … } or { ok: false, error }. */
  async answer(route, q) {
    try {
      if (route === 'lists') {
        const r = await this.#once('lists', KEEP_MS.lists, () => loadLists(q.uni, workerFetch));
        return { ok: true, campuses: r.campuses, degrees: r.degrees };
      }
      if (route === 'majors') {
        const r = await this.#once(`majors|${q.campus}|${q.degree}`, KEEP_MS.majors, () => loadMajors(q.uni, q.campus, q.degree, workerFetch));
        return { ok: true, colleges: r.colleges, majors: r.majors };
      }
      if (route === 'courses') {
        const r = await this.#courses(q.uni, q.pick, q.campusLabel);
        return { ok: true, terms: r.terms, term: r.term, courses: r.courses, needsTimes: !!r.readTimes };
      }
      if (route === 'plan') {
        const { campus, degree, collegeId, major } = q.pick;
        const plan = await this.#once(
          `plan|${pickKey({ ...q.pick, term: '' })}|${q.degreeLabel}|${q.collegeName}`,
          (p) => (p ? KEEP_MS.plan : KEEP_MS.noPlan),
          () => loadMajorPlan(q.uni, { campus, degree, collegeId, major }, { degreeLabel: q.degreeLabel, collegeName: q.collegeName }, workerFetch),
        );
        return { ok: true, plan };
      }
      if (route === 'times') return await this.#times(q);
    } catch (e) {
      return { ok: false, error: failureOf(e) };
    }
    return { ok: false, error: 'bad-request' };
  }

  /** KSU: the times of the asked sections (each kept a while, so a second student costs nothing). */
  async #times(q) {
    const r = await this.#courses(q.uni, q.pick, q.campusLabel);
    const wanted = new Set(q.sections);
    const sections = r.courses.filter((c) => wanted.has(sectionKey(c)));
    if (!r.readTimes) return { ok: true, courses: sections, missing: 0 };
    const timesKey = (c) => `times|${pickKey(q.pick)}|${q.campusLabel}|${sectionKey(c)}`;
    const done = new Map();
    for (const c of sections) {
      const kept = this.#fresh(timesKey(c));
      if (kept) done.set(c.id, kept.value);
    }
    const left = sections.filter((c) => !done.has(c.id));
    let missing = 0;
    if (left.length) {
      const read = await r.readTimes(left);
      missing = read.missing;
      const before = new Map(left.map((c) => [c.id, c]));
      for (const c of read.courses) {
        // A section whose details couldn't be read comes back as it was: not kept.
        if (c !== before.get(c.id)) this.#keep(timesKey(c), KEEP_MS.times, c);
        done.set(c.id, c);
      }
    }
    return { ok: true, courses: sections.map((c) => done.get(c.id) ?? c), missing };
  }
}

/**
 * A university's reader. Some portals refuse connections from Cloudflare's servers wherever they
 * run (KSU, Bisha, Vision, Al-Rayan, the Royal Commission; Majmaah has a bot check: checked 14
 * December 2026, also from the Middle East, where King Khalid failed too): the website hides them
 * (web-app/src/lib/guestImport.ts WEB_HIDDEN).
 */
const readerOf = (env, uniId) => env.OFFERED.get(env.OFFERED.idFromName(uniId));

/** The /v1/offered/… GET routes; null when the path isn't one of them. */
export async function offeredRoute(url, env) {
  const route = /^\/v1\/offered\/(lists|majors|courses|plan|times)$/.exec(url.pathname)?.[1];
  if (!route) return null;
  const json = (data, status, maxAge = 0) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
    });
  const q = readQuery(route, url);
  if (!q) return json({ ok: false, error: 'bad-request' }, 400);
  const body = await readerOf(env, q.uni.id).answer(route, q);
  if (body.ok) return json(body, 200, BROWSER_S[route]);
  const status = body.error === 'bad-request' ? 400 : body.error === 'noMajor' ? 404 : body.error === 'closed' ? 403 : 502;
  return json(body, status);
}
