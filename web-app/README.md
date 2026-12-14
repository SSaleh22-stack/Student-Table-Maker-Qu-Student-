# QU Student - Web App for iPad

This is a standalone web application version of the Chrome extension that works on iPad Safari and other browsers.

## Features

- ✅ Import a major's offered courses without signing in, from 12 universities and colleges. The server can't reach six more (`WEB_HIDDEN` in `src/lib/guestImport.ts`): King Saud still shows, sending students to the app (`APP_ONLY`), the other five are hidden
- ✅ Build visual timetables
- ✅ Course review autofill helper
- ✅ Works on iPad, iPhone, and desktop browsers
- ✅ No installation required - just open in browser

## How to Use on iPad

1. **Host the web app** on a web server (or use local development server)
2. **Open Safari on iPad** and navigate to the web app URL
3. **Add to Home Screen** (optional) for app-like experience:
   - Tap the Share button
   - Select "Add to Home Screen"
   - The app will work like a native app

## Import Courses Without Signing In

«استيراد المقررات» works like the app's «بدون تسجيل الدخول» import:

1. **Choose the university** from the logo grid (QU first, then the one used last time)
2. **Choose the campus, degree, major and term**, then «جلب المقررات»
3. **Tick courses from the study plan** by level, or import them all
4. **Pick a section for each course** in «المقررات المطروحة»

A browser can't read the universities' pages from this site, so the QU Student server
(`section-watch-worker`, `src/offered.js`) reads them right then with the app's own readers.
The university list, its logos and the plan helpers come from `mobile-app/src/lib/portal`
(`src/lib/guestImport.ts`). See `TROUBLESHOOTING.md`.

The old bookmarklet is gone. `public/bookmarklet-code.js` stays only so a bookmark saved
before shows a note pointing here.

## Setup Instructions

1. Install dependencies:
   ```bash
   cd web-app
   npm install
   ```

2. Start development server:
   ```bash
   npm run dev
   ```

3. For production, build and serve:
   ```bash
   npm run build
   npm run preview
   ```

## Deployment Options

- **GitHub Pages**: Free hosting for static sites
- **Netlify**: Free hosting with easy deployment
- **Vercel**: Free hosting for web apps
- **Your own server**: Any web server that can serve static files

