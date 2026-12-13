# QU Student section watch

A student taps the bell on a course (or on one closed section) and picks what to hear about: a section opened, closed, was added or removed, or its time or instructor changed. While the app is open, the app itself reads the page every 5 minutes. This Cloudflare Worker keeps reading it when the app is closed, and sends a push notification for those changes.

- **The page is public.** The watch reads QU's «المقررات المطروحة» guest page for the student's campus, degree, major and term: the page the app's «بدون تسجيل الدخول» import reads, with the same reader (`mobile-app/src/lib/portal/guest.ts`). Nothing that signs the student in ever reaches the server. The app sends the page to read: its no-sign-in import's pick and term, or, after a sign-in import, a major the student picked once on the watch's own screen, with the latest term.
- **One read per page, not per phone.** Every phone has its own Durable Object (`Watcher`) with a 5-minute alarm. The page itself is read by one `Pages` object per page and term, at most once every 4 minutes, and every phone watching it gets that read (`src/pages.js`).
- **Terms are never mixed.** Section numbers repeat from one term to the next with another open / closed state. A read is only compared with the last read of the same page and term, so a new term (the latest moved on, or the student picked another major) only starts the comparison (`src/check.js`).
- **What a Watcher keeps:** the watches (course or section, and the changes chosen), the page, the last read of the watched courses' sections (status, times, instructor), the push token and the language. Phones are known only by a hash of a random id the app makes. A phone the app hasn't talked to for 14 days is forgotten.
- **Every phone is served.** Pushes go through Expo's push service (free). A tap opens the timetable, as the app's own notifications do.

The change check is the app's own (`mobile-app/src/lib/sectionWatch.ts`).

## Offered courses backup

The app's «بدون تسجيل الدخول» import reads stu-gate's public guest pages itself. Only when that fails does it ask this Worker for a backup copy (`src/backup.js`):

- **What's kept:** for every campus, degree, major and term, the offered sections, plus each major's study plan. All of it is public; nothing comes from phones and nothing is about a student.
- **How it's refreshed:** one Durable Object (`Backup`) reads the public pages itself, one small job every 30 seconds, in a cycle that starts again 48 hours after the last one began. A job that fails is tried again later, at most three times; the last good copy stays meanwhile. A cron trigger every 6 hours keeps the cycle going, and the first request after a deploy starts it.
- **What's served:** `GET /v1/backup/directory` and `GET /v1/backup/courses?campus&degree&college&major&term`. A copy older than 14 days is never served. Both are public, read-only and share the 20-per-minute limit.
- **First run:** after a deploy, the first copies appear within minutes, and a full cycle takes about a day.
- **Local test:** `npx wrangler dev --var BACKUP_STEP_MS:1000` runs the jobs a second apart.

## One-time setup

Run these from this folder. If PowerShell says running scripts is disabled, type `npm.cmd` and `npx.cmd` instead.

1. **Install and sign in.**

   ```powershell
   npm install
   npx wrangler login
   ```

2. **Deploy.**

   ```powershell
   npx wrangler deploy
   ```

   The URL must match `SECTION_WATCH_URL` in `mobile-app/src/lib/serverWatch.ts`.

3. **Push keys in Expo** (expo.dev → the qu-student project → Credentials):
   - **Android:** upload a Firebase service account key (FCM v1). Get it in the Firebase console → Project settings → Service accounts → Generate new private key. Don't put the file in the repo.
   - **iPhone:** the next EAS build asks to create an Apple push key. Answer yes.

The secrets of the earlier watch, which read the signed-in page (`SESSION_KEY`, `ALLOWED_DEVICES`), are no longer read. You can delete them with `npx wrangler secret delete`.

## Test it

- Unit tests: `npm test`.
- Live log: `npx wrangler tail`.
- Local run: `npx wrangler dev`, then `POST /v1/watch` with `Authorization: Bearer <64 hex>` and a body like the app's (`src/index.js`).

## Limits

- 20 requests per minute from one IP address to the app routes (`wrangler.toml`).
- One check per phone every 5 minutes, or every 15 after 6 failures in a row. A check the app asks for runs at most once a minute. A page is read from QU at most once every 4 minutes, whatever the number of phones.
- Up to 20 watched courses per phone.
