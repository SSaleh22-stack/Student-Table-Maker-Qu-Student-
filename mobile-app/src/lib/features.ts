/**
 * Release switches for features that are built but not released yet.
 *
 * A feature whose flag is false is hidden in store builds (App Store, TestFlight, Play, preview
 * builds): no button leads to it and its screen sends the student back to Home. Development builds
 * always show it, so it can still be worked on and tested. To release one, set its flag to true.
 *
 * Also held back, in app.json rather than here (they are native settings): Android Auto and
 * CarPlay, in the "./plugins/withCarApps" entry. See docs/car-apps.md.
 *
 * The notebook has its own switch in src/notebook/flags.ts.
 */
import { Platform } from 'react-native';

/**
 * Blackboard: the calendar link, the university mail (Outlook) sign-in and the AI check of unclear
 * emails (app/blackboard.tsx, lib/blackboard). Off: the More screen hides "Connect Blackboard",
 * nothing is checked in the foreground or the background, and a background check left on by an
 * earlier test build is turned off.
 */
export const BLACKBOARD_FLAG = false;

/** Whether this build offers Blackboard. Never on the web, which has no background check or mail sign-in. */
export function blackboardEnabled(): boolean {
  return Platform.OS !== 'web' && (BLACKBOARD_FLAG || __DEV__);
}

/**
 * «مراقبة الشعب» (app/watch.tsx, components/watch, components/SectionWatcher.tsx): alerts when
 * watched sections change. Off: no home tile, the screen sends the student home, and nothing is
 * read or sent to the server watch. Held back from the update of 17 December 2026 (user's choice).
 */
export const SECTION_WATCH_FLAG = false;

/** Whether this build offers the section watch (phones only: the website has none). */
export function sectionWatchEnabled(): boolean {
  return Platform.OS !== 'web' && (SECTION_WATCH_FLAG || __DEV__);
}

/**
 * «تبديل الشعب» (app/swap.tsx, swap-add.tsx, swap-mine.tsx): students of a campus post section
 * swaps. Off: no home tile, and its screens send the student home. Held back from the update of
 * 17 December 2026 (user's choice).
 */
export const SWAP_FLAG = false;

/** Whether this build offers section swaps (phones only). */
export function swapEnabled(): boolean {
  return Platform.OS !== 'web' && (SWAP_FLAG || __DEV__);
}

/**
 * «نبّهني قبل كل محاضرة» (lib/lectureAlerts.ts on iOS, the native LectureAlerts.kt on Android): a
 * notification 15 minutes before each lecture. Off: More hides the switch and the setting counts as
 * off everywhere (no alerts are scheduled, also when an earlier test build turned it on). Held back
 * from the update of 17 December 2026 (user's choice): the Play Store build has no native part for it.
 */
export const LECTURE_ALERT_FLAG = false;

/** Whether this build offers the before-lecture alert. */
export function lectureAlertEnabled(): boolean {
  return Platform.OS !== 'web' && (LECTURE_ALERT_FLAG || __DEV__);
}
