/**
 * One Durable Object (Pages) per watched page: QU's public offered courses for one campus, degree,
 * major and term (mobile-app/src/lib/sectionWatch.ts WatchSource). Every phone watching that page
 * asks it every 5 minutes; it reads stu-gate at most once every SHARE_MS and gives them all the same
 * answer, so the university gets one request per page, not one per phone.
 *
 * The page is read with the app's own no-sign-in reader (mobile-app/src/lib/portal/guest.ts). Kept in
 * memory only: after a restart the next ask reads again.
 */
import { DurableObject } from 'cloudflare:workers';

import { workerFetch } from './backup.js';
import { readPage } from './check.js';

/** A read this recent answers every phone that asks (they ask every 5 minutes). */
export const SHARE_MS = 4 * 60_000;

export class Pages extends DurableObject {
  /** The last read: { at, result } */
  #last = null;
  /** The read in progress, shared by everyone who asks meanwhile */
  #running = null;

  /** The page as read, with `at`: when it was read (a shared read can be up to SHARE_MS old). */
  async read(source) {
    if (this.#last && Date.now() - this.#last.at < SHARE_MS) return this.#last.result;
    this.#running ??= readPage(source, workerFetch)
      .then((read) => {
        const at = Date.now();
        const result = { ...read, at };
        this.#last = { at, result };
        return result;
      })
      .finally(() => {
        this.#running = null;
      });
    return this.#running;
  }
}
