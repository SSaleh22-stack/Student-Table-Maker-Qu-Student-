/**
 * What a failed check (the portal unreachable, an error page, or a page without the courses) does to
 * a phone's record. Kept apart from the Durable Object so the tests can run it.
 */

/**
 * The portal unreachable (or unreadable) this long: the student is told to reconnect, and the session
 * is deleted (the portal has ended it by then anyway). Signing in again in the app starts it again.
 */
export const LOST_AFTER_MS = 60 * 60_000;

/**
 * Notes one more failure on the record `w` (changed in place). Returns true when this one makes an
 * hour of failures in a row: the record is then 'lost', without its session.
 */
export function noteFailure(w, now, reason) {
  w.failingSince ??= now;
  w.failures = (w.failures ?? 0) + 1;
  w.reason = reason;
  if (now - w.failingSince < LOST_AFTER_MS) {
    w.state = 'failed';
    return false;
  }
  delete w.cookie;
  delete w.failingSince;
  w.failures = 0;
  w.state = 'lost';
  return true;
}
