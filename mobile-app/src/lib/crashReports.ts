/**
 * Automatic crash reports (Firebase Crashlytics), always on in release builds (firebase.json).
 *
 * Getting the Crashlytics instance installs its handler for uncaught JavaScript errors, so this runs
 * first thing at startup (src/app/_layout.tsx). Native crashes are caught by the Firebase SDK itself.
 *
 * A report carries the error and where it happened, the app version, device model, OS version and
 * the app language. No user id and nothing the student entered (timetable, grades, tasks, notes).
 * Debug builds send nothing (crashlytics_debug_enabled is false). The web build uses
 * crashReports.web.ts, which does nothing.
 *
 * The package is loaded LAZILY, and only when Firebase's native modules are in the app binary
 * (TurboModuleRegistry.get, as googleAuth.native.ts does for Google sign-in). Expo Go and builds made
 * before Crashlytics was added have none: importing the package at the top threw "Native module
 * NativeRNFBTurboApp is not registered" while the root layout loaded, so the whole app failed to
 * start. Without them crash reporting is simply off.
 */
import type * as CrashlyticsModule from '@react-native-firebase/crashlytics';
import { TurboModuleRegistry } from 'react-native';

import type { Lang } from '@/lib/i18n';

type Crashlytics = typeof CrashlyticsModule;

/** The package (null: not in this binary); undefined until the first call. */
let pkg: Crashlytics | null | undefined;

function loadPackage(): Crashlytics | null {
  if (pkg !== undefined) return pkg;
  pkg = null;
  try {
    if (TurboModuleRegistry.get('NativeRNFBTurboApp') && TurboModuleRegistry.get('NativeRNFBTurboCrashlytics')) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      pkg = require('@react-native-firebase/crashlytics') as Crashlytics;
    }
  } catch {
    pkg = null;
  }
  return pkg;
}

/** Never lets crash reporting itself break the app (for example a build without the native module). */
function crashlytics(): { m: Crashlytics; c: ReturnType<Crashlytics['getCrashlytics']> } | null {
  const m = loadPackage();
  if (!m) return null;
  try {
    return { m, c: m.getCrashlytics() };
  } catch {
    return null;
  }
}

export function startCrashReports(): void {
  crashlytics();
}

/** The app language, attached to later reports. */
export function setCrashReportLanguage(lang: Lang): void {
  const r = crashlytics();
  if (r) r.m.setAttribute(r.c, 'lang', lang).catch(() => {});
}
