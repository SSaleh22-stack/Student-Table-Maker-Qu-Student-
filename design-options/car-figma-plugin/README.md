# Car screens (Android Auto and CarPlay) Figma designs

A local Figma plugin that draws the redesigned car screens in Arabic (RTL): a **Lectures** tab and a **Tasks** tab, for Android Auto and CarPlay. PNG previews of every board go in [`../car-previews`](../car-previews).

## Run it

1. Open the Figma desktop app and the design file "QU Student — Car screens (Android Auto & CarPlay)".
2. Menu → Plugins → Development → **Import plugin from manifest…** and pick `manifest.json` in this folder. You only do this once.
3. Run **QU Car Screens** from Plugins → Development. After that, **Ctrl+Alt+P** reruns it.

Each run **deletes everything on the pages named "Car screens" and "Ideas (N)" (N is the number of ideas; older Ideas pages are removed)** and draws them again. Don't hand-edit those pages: rerunning throws your edits away.

To refresh the previews: select all on the page (Ctrl+A), Export (Ctrl+Shift+E), and save into `../car-previews`. Every board already has a 1× PNG export setting.

## What it draws

- **Read me**: what's new, the templates used, limits, the review risk, and the colours.
- **Android Auto** (1280×720): Lectures tab during the day, lecture details (tap a lecture), Tasks tab, a task just checked off (with the toast), Tasks tab with nothing due, and the Lectures tab after the day's last lecture (next study day).
- **CarPlay** (1200×720): Lectures tab, lecture details, Tasks tab, a task just checked off, **Calendar tab** (deadlines closing soon and upcoming events from the academic calendar, `mobile-app/src/lib/calendar/snapshot.ts`), and a calendar event's details. The final-exams event lists each course's exam period, because the portal gives a period number ("فترة الاختبار 2"), not a date.

The **Ideas (17)** page draws 17 possible additions, each on its own boards with a note on what it needs and how much work it is: lecture alert, campus map, exact navigation, free time, day summary, lab/lecture icon, absences, task count, homework/quiz icon, task notes when parked, Android Auto calendar, holiday screen, exam-period mode, Siri, Google's assistant, English (left-to-right) boards, and a read-only notebook preview on Android Auto (parked only, high review risk). None of them is in the main design until chosen.

Only the car platforms' own templates are used (Android Auto: TabTemplate, ListTemplate, PaneTemplate, MessageTemplate, CarToast; CarPlay: CPTabBarTemplate, CPListTemplate, CPInformationTemplate), so every board can be built as drawn. The car draws the final pixels (font, sizes, spacing).

Decisions behind it (9 Dec 2026): Tasks get their own tab; the car shows overdue, today's and tomorrow's tasks; a tap checks a task off (tap again to undo); both Android Auto and CarPlay.

Sample data follows `mobile-app/src/lib/sampleCourses.ts`. Course tiles use the app's palette in `mobile-app/src/lib/courses.ts`; text follows the widgets' wording in `modules/qu-widgets/android/.../Txt.kt` (lecture times in 12-hour form without ص/م, task times with ص/م).

## Edit it

Change `code.js`, then rerun the plugin. Figma reads the file from disk on every run. The app icon is embedded in `ICON_B64` (base64 of `mobile-app/assets/images/icon.png`).

Figma reverses a time range inside Arabic text ("10:00–11:30" shows as "11:30–10:00") and ignores direction marks (LRI/PDI, RLM/LRM), so `tl()` draws the time as its own text next to the Arabic part. The app wraps times in LRI…PDI, which the car shows correctly. Task lines start with Arabic, because a line that starts with a course code reads left to right. The English boards are drawn in Arabic order and then flipped by `mirror()`.
