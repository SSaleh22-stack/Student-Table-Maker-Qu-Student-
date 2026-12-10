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
