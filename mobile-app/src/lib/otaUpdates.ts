/**
 * Over-the-air updates (EAS Update, expo-updates): JavaScript and asset fixes reach installed apps
 * without a new App Store / Google Play release. Native changes (a new native library, a patch to
 * native code, app.json native settings) still need a store release with a higher `version`: the
 * runtime version is the app version (app.json runtimeVersion policy "appVersion"), so an update only
 * ever reaches builds of the same version.
 *
 * WHEN AN UPDATE SHOWS: the next time the app is opened, never in the middle of use.
 * - At every cold start expo-updates checks the channel of this build (eas.json: production for the
 *   store builds, preview, development) and downloads a new update in the background
 *   (checkAutomatically ON_LOAD, fallbackToCacheTimeout 0: the launch never waits for the network).
 * - Phones keep apps suspended for days, so useOtaUpdates also checks when the app comes back to the
 *   foreground (at most every RECHECK_MS) and downloads in the background. The download is applied at
 *   the next cold start; nothing reloads while the student is using the app.
 *
 * Off on web, in development (Metro, Expo Go, development builds: the API rejects there) and in a
 * build where expo-updates is disabled. Every failure (offline, server error) is ignored: the next
 * check tries again. Publishing: see mobile-app/README.md ("Over-the-air updates").
 */
import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

/** A foreground check runs at most this often (ms). */
export const RECHECK_MS = 30 * 60 * 1000;

let busy = false;
let lastCheck = 0;

/** Checks the channel and downloads a newer update in the background; it applies at the next cold start. */
async function fetchInBackground(): Promise<void> {
  const now = Date.now();
  if (busy || now - lastCheck < RECHECK_MS) return;
  busy = true;
  lastCheck = now;
  try {
    const result = await Updates.checkForUpdateAsync();
    if (result.isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // offline or the update server failed: the next check tries again
  } finally {
    busy = false;
  }
}

/** Downloads new updates when the app returns to the foreground (once, in the root layout). */
export function useOtaUpdates(): void {
  useEffect(() => {
    if (__DEV__ || Platform.OS === 'web' || !Updates.isEnabled) return undefined;
    // expo-updates has just checked at launch.
    lastCheck = Date.now();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void fetchInBackground();
    });
    return () => sub.remove();
  }, []);
}
