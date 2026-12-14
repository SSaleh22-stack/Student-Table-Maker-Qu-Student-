# Troubleshooting: «استيراد المقررات»

The website imports a major's offered courses without signing in. A browser can't read the universities' pages from qustudent.net, so it asks the QU Student server (`section-watch-worker`, routes `/v1/offered/…`), which reads the university's public page right then.

## «تعذّر الوصول إلى موقع الجامعة»

- The server or the university didn't answer. Try again in a moment.
- Check the server: `https://qu-student-section-watch.qasd-trips.workers.dev/v1/offered/lists?u=qu` should answer `{"ok":true,…}`.
- Live log of the server: `npx wrangler tail` in `section-watch-worker`.
- For Qassim University, when stu-gate doesn't answer, the import offers the server's saved copy (14 days at most).

## «تعذّر قراءة صفحة الجامعة»

The university answered with a page the reader can't read, or none at all: its page changed, or it doesn't let the server in. Six universities are hidden on the website for that (`WEB_HIDDEN` in `src/lib/guestImport.ts`, checked 14 December 2026): King Saud, Bisha, Vision and Al-Rayan refuse connections from Cloudflare's servers (error 522), the Royal Commission never answers them, and Majmaah shows a bot check. Placing the server's readers in Cloudflare's Middle East locations didn't help. The phone app reads them itself, so King Saud still shows on the website with a link to the app (`APP_ONLY`). The readers are the app's own, in `mobile-app/src/lib/portal`.

## «لا توجد مقررات مطروحة»

The university hasn't published its sections for that term yet (most publish when registration opens). Try the other term if there is one.

## The page shows CORS errors

Only qustudent.net, the github.io address and `http://localhost` may read the server from a browser (`section-watch-worker/src/web.js`). A new address must be added there and the server deployed again.

## Developing locally

1. Run the server: `npm --prefix section-watch-worker run dev -- --port 8799`.
2. Point the website at it: `web-app/.env.development.local` with `VITE_QU_SERVER_URL=http://127.0.0.1:8799` (not committed).
3. Run the website: `npm --prefix web-app run dev`.

## Kept in the browser

- `qu-student-courses`: the offered courses list (imported, or added by hand)
- `qu-student-timetable`: the timetable
- `qu-student-import-university`: the university picked last time («آخر استخدام»)
- `qu-student-import-courses`: the courses ticked last time, by university and major
