/**
 * The backup of the offered courses (the app's «بدون تسجيل الدخول» import).
 *
 * The app always reads stu-gate's public guest page itself. Only when that fails does it ask here
 * for the last copy: this Worker reads the same public pages on its own, every 48 hours, and keeps
 * one copy per campus, degree, major and term, plus each major's study plan. A copy older than
 * 14 days is never served. Phones never send data here, and nothing here is about a student.
 *
 * One Durable Object (Backup) does the reading, one small job per alarm, 30 seconds apart, so a
 * cycle is a slow trickle of requests to the university (about 4 per job) and each wake-up stays
 * well inside a Worker's limits:
 *   lists                          → the campuses and degrees, then a «majors» job for each pair
 *   majors   campus, degree        → its colleges and majors, then a «major» job for each major
 *   major    …, term ''            → the latest term's sections, a «term» job per other term, and
 *                                    one «plan» job per major name and degree
 *   term     …, term               → that term's sections
 *   plan     major, degree         → the study plan (college website, else stu-gate)
 * A job that fails is tried again later (at most three times). When the queue is empty, the next
 * cycle starts 48 hours after the last one began.
 *
 *   GET /v1/backup/directory                                → { ok, savedAt, campuses, degrees, majors }
 *   GET /v1/backup/courses?campus&degree&college&major&term → { ok, savedAt, terms, term, courses, plan }
 *   (term empty or unknown: the latest term kept)           → { ok: false, error: 'none' } when there is none
 */
import { DurableObject } from 'cloudflare:workers';

import { loadGuestCourses, loadGuestLists, loadGuestMajors } from '../../mobile-app/src/lib/portal/guest.ts';
import { loadPlan } from '../../mobile-app/src/lib/portal/plans.ts';

export const CYCLE_MS = 48 * 3600_000;
export const MAX_AGE_MS = 14 * 24 * 3600_000;
const STEP_MS = 30_000;
const MAX_TRIES = 3;

/**
 * The app's readers pass `credentials: 'omit'` (to keep a phone's portal cookies out); a Worker has
 * no cookie store, so the option is dropped before it reaches the runtime's fetch.
 */
export const workerFetch = (url, init = {}) => {
  const { credentials: _ignored, ...rest } = init;
  return fetch(url, rest);
};

export const majorKey = (campus, degree, collegeId, major) => [campus, degree, collegeId, major].join('|');
export const copyKey = (campus, degree, collegeId, major, term) => `copy:${majorKey(campus, degree, collegeId, major)}|${term}`;
export const latestKey = (campus, degree, collegeId, major) => `latest:${majorKey(campus, degree, collegeId, major)}`;
export const planKey = (degreeLabel, major) => `plan:${degreeLabel}|${major}`;

/** Whether a copy saved at `savedAt` may still be served. */
export const fresh = (savedAt, now = Date.now()) => typeof savedAt === 'number' && now - savedAt <= MAX_AGE_MS;

const labelOf = (list, value) => list?.find((o) => o.value === value)?.label ?? '';

export class Backup extends DurableObject {
  /** The gap between jobs; BACKUP_STEP_MS shortens it for a local test run (wrangler dev --var). */
  get #step() {
    return Number(this.env.BACKUP_STEP_MS) > 0 ? Number(this.env.BACKUP_STEP_MS) : STEP_MS;
  }

  /* ── The queue ── */

  async #push(jobs) {
    if (!jobs.length) return;
    let seq = (await this.ctx.storage.get('seq')) ?? 0;
    const entries = {};
    for (const job of jobs) entries[`job:${String(++seq).padStart(9, '0')}`] = { tries: 0, ...job };
    // put() takes at most 128 entries at once.
    const keys = Object.keys(entries);
    for (let i = 0; i < keys.length; i += 128) {
      const part = {};
      for (const k of keys.slice(i, i + 128)) part[k] = entries[k];
      await this.ctx.storage.put(part);
    }
    await this.ctx.storage.put('seq', seq);
  }

  async #next() {
    const first = await this.ctx.storage.list({ prefix: 'job:', limit: 1 });
    const [entry] = first;
    return entry ? { key: entry[0], job: entry[1] } : null;
  }

  /** Starts a cycle when none ran in the last 48 hours, and makes sure an alarm is set. */
  async ensure() {
    const started = (await this.ctx.storage.get('cycleStart')) ?? 0;
    const pending = await this.#next();
    if (!pending && Date.now() - started >= CYCLE_MS) {
      await this.ctx.storage.put('cycleStart', Date.now());
      await this.ctx.storage.delete('plansThisCycle');
      await this.#push([{ k: 'lists' }]);
    }
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 1000);
  }

  async alarm() {
    const next = await this.#next();
    if (!next) {
      const started = (await this.ctx.storage.get('cycleStart')) ?? 0;
      await this.ctx.storage.setAlarm(Math.max(Date.now() + this.#step, started + CYCLE_MS));
      if (Date.now() - started >= CYCLE_MS) await this.ensure();
      return;
    }
    await this.ctx.storage.delete(next.key);
    try {
      await this.#push(await this.#run(next.job));
    } catch (e) {
      // QU down or a page changed: try again later (the last good copy stays meanwhile).
      if (next.job.tries + 1 < MAX_TRIES) await this.#push([{ ...next.job, tries: next.job.tries + 1 }]);
      console.log('Backup job failed', next.job.k, e?.message ?? String(e));
    }
    await this.ctx.storage.setAlarm(Date.now() + this.#step);
  }

  /** Does one job; returns the jobs it leads to. */
  async #run(job) {
    const now = Date.now();
    if (job.k === 'lists') {
      const lists = await loadGuestLists(workerFetch);
      const dir = (await this.ctx.storage.get('dir')) ?? { majors: {} };
      await this.ctx.storage.put('dir', { ...dir, savedAt: now, campuses: lists.campuses, degrees: lists.degrees });
      return lists.campuses.flatMap((c) => lists.degrees.map((d) => ({ k: 'majors', campus: c.value, degree: d.value })));
    }
    if (job.k === 'majors') {
      const found = await loadGuestMajors(job.campus, job.degree, workerFetch);
      const dir = (await this.ctx.storage.get('dir')) ?? { majors: {} };
      const majors = { ...dir.majors };
      if (found.majors.length) majors[`${job.campus}|${job.degree}`] = found;
      else delete majors[`${job.campus}|${job.degree}`];
      await this.ctx.storage.put('dir', { ...dir, savedAt: now, majors });
      const campusLabel = labelOf(dir.campuses, job.campus);
      const degreeLabel = labelOf(dir.degrees, job.degree);
      return found.majors.map((m) => ({ k: 'major', campus: job.campus, degree: job.degree, collegeId: m.collegeId, major: m.name, campusLabel, degreeLabel }));
    }
    if (job.k === 'major' || job.k === 'term') {
      const pick = { campus: job.campus, degree: job.degree, collegeId: job.collegeId, major: job.major, term: job.term ?? '' };
      const r = await loadGuestCourses(pick, { campusLabel: job.campusLabel || undefined, fetchImpl: workerFetch });
      await this.ctx.storage.put(copyKey(job.campus, job.degree, job.collegeId, job.major, r.term), { savedAt: now, terms: r.terms, term: r.term, courses: r.courses });
      if (job.k === 'term') return [];
      await this.ctx.storage.put(latestKey(job.campus, job.degree, job.collegeId, job.major), r.term);
      const more = r.terms.filter((t) => t.value !== r.term).map((t) => ({ ...job, k: 'term', term: t.value, tries: 0 }));
      // One plan per major name and degree each cycle (every campus shares it).
      const done = new Set((await this.ctx.storage.get('plansThisCycle')) ?? []);
      const pk = planKey(job.degreeLabel, job.major);
      if (job.degreeLabel && !done.has(pk)) {
        done.add(pk);
        await this.ctx.storage.put('plansThisCycle', [...done]);
        more.push({ k: 'plan', campus: job.campus, degree: job.degree, collegeId: job.collegeId, major: job.major, degreeLabel: job.degreeLabel });
      }
      return more;
    }
    if (job.k === 'plan') {
      const plan = await loadPlan({ campus: job.campus, degree: job.degree, collegeId: job.collegeId, major: job.major }, job.degreeLabel, workerFetch);
      // "No plan" can also mean the website was down for a moment: a plan already kept stays.
      const kept = await this.ctx.storage.get(planKey(job.degreeLabel, job.major));
      if (plan || !kept?.plan) await this.ctx.storage.put(planKey(job.degreeLabel, job.major), { savedAt: now, plan });
      else await this.ctx.storage.put(planKey(job.degreeLabel, job.major), { ...kept, savedAt: now });
      return [];
    }
    return [];
  }

  /* ── What the app asks for ── */

  async directory() {
    await this.ensure();
    const dir = await this.ctx.storage.get('dir');
    if (!dir || !fresh(dir.savedAt) || !dir.campuses?.length) return null;
    return dir;
  }

  async courses({ campus, degree, collegeId, major, term }) {
    await this.ensure();
    const latest = await this.ctx.storage.get(latestKey(campus, degree, collegeId, major));
    let copy = term ? await this.ctx.storage.get(copyKey(campus, degree, collegeId, major, term)) : null;
    if (!copy && latest) copy = await this.ctx.storage.get(copyKey(campus, degree, collegeId, major, latest));
    if (!copy || !fresh(copy.savedAt)) return null;
    const dir = await this.ctx.storage.get('dir');
    const degreeLabel = labelOf(dir?.degrees, degree);
    const plan = degreeLabel ? await this.ctx.storage.get(planKey(degreeLabel, major)) : null;
    return { ...copy, plan: plan && fresh(plan.savedAt) ? plan.plan : null };
  }
}

/** The app-facing GET routes; null when the path isn't one of them. */
export async function backupRoute(url, env) {
  const stub = () => env.BACKUP.get(env.BACKUP.idFromName('backup'));
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    });
  if (url.pathname === '/v1/backup/directory') {
    const dir = await stub().directory();
    return dir ? json({ ok: true, ...dir }) : json({ ok: false, error: 'none' }, 404);
  }
  if (url.pathname === '/v1/backup/courses') {
    const q = (name, max = 120) => (url.searchParams.get(name) ?? '').slice(0, max);
    const pick = { campus: q('campus', 10), degree: q('degree', 10), collegeId: q('college', 10), major: q('major'), term: q('term', 10) };
    if (!pick.campus || !pick.degree || !pick.collegeId || !pick.major) return json({ ok: false, error: 'bad-request' }, 400);
    const copy = await stub().courses(pick);
    return copy ? json({ ok: true, ...copy }) : json({ ok: false, error: 'none' }, 404);
  }
  return null;
}
