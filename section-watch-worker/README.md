# QU Student section watch

A student taps the bell on a course (or on one closed section) and picks what to hear about: a section opened, closed, was added or removed, or its time or instructor changed. While the app is open, the app itself checks the offered courses page every 5 minutes. This Cloudflare Worker keeps checking when the app is closed, and sends a push notification for those changes.

- **No password reaches the server.** After the app reads the offered courses page (the student is signed in on the phone), it sends the portal session: the stu-gate cookies its web views hold. The student agrees to this once, in the app.
- **The session is stored encrypted** (AES-GCM, key `SESSION_KEY`). Each check renews it. It is deleted when the portal ends it, when the student stops watching or disconnects (the timetable's «خيارات» menu), after an hour in which the portal couldn't be read (the student gets one «انقطع الاتصال ببوابة الطالب» push and signs in again to reconnect), or after 14 days without contact from the app.
- **One Durable Object per phone** (`Watcher`), with its own 5-minute alarm. It keeps the watches (course or section, and the changes chosen), the last read of their sections (status, times, instructor), the push token and the language. Phones are known only by a hash of a random id the app makes.
- **Pushes go through Expo's push service** (free). A tap opens the timetable, or the import screen to sign in again, as the app's own notifications do.
- **Only phones on `ALLOWED_DEVICES` are served** for now. Others keep the in-app watch and never see the consent question.

The page is read with the same extractor as the extension and the app (`src/content/extractCourses.ts`), on a DOM from linkedom. The change check is the app's own (`mobile-app/src/lib/sectionWatch.ts`).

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

2. **Session key.** 32 random bytes, base64. Paste it when asked. Never put it in a file: the repo is public.

   ```powershell
   [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
   npx wrangler secret put SESSION_KEY
   ```

   Changing it later makes every stored session unreadable, so students sign in again.

3. **Allow-list.** Start with `none`; add your phone's id after its first try (step 6).

   ```powershell
   npx wrangler secret put ALLOWED_DEVICES
   ```

4. **Deploy.**

   ```powershell
   npx wrangler deploy
   ```

   The URL must match `SECTION_WATCH_URL` in `mobile-app/src/lib/serverWatch.ts`.

5. **Push keys in Expo** (expo.dev → the qu-student project → Credentials):
   - **Android:** upload a Firebase service account key (FCM v1). Get it in the Firebase console → Project settings → Service accounts → Generate new private key. Don't put the file in the repo.
   - **iPhone:** the next EAS build asks to create an Apple push key. Answer yes.

6. **Allow your phone.** Tap the bell in the app once. Then read the id from the log, and add it to the allow-list (comma-separated; `*` lets every phone in):

   ```powershell
   npx wrangler tail
   ```

   Look for `Not allowed <16 hex>`, then run `npx wrangler secret put ALLOWED_DEVICES` again with that id.

## Test it

- Unit tests: `npm test`.
- Live log: `npx wrangler tail`.
- `POST /v1/status` with `Authorization: Bearer <64 hex>` answers `not-allowed` with the device id for a phone not on the list.

## Limits

- 20 requests per minute from one IP address to the app routes (`wrangler.toml`).
- One check per phone every 5 minutes, or every 15 after 6 failures in a row. A check the app asks for runs at most once a minute.
- Up to 20 watched courses per phone.
