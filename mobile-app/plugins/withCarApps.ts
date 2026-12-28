/**
 * Car screens: Android Auto and CarPlay show today's lectures (a tap on the arrow starts navigation to
 * the building), the tasks, and the academic calendar, as tabs (docs/car-apps.md). The screens are in
 * modules/qu-widgets (android/.../car/, ios/CarPlaySceneDelegate.swift) and read the widgets' snapshot,
 * so they work without opening the app.
 *
 * Each platform stays off until app.json turns it on, so a release can leave it out:
 *
 * - androidAuto: true declares the car service (category POI, places to drive to). Google reviews
 *   Android Auto support by hand and holds every update of the app until it passes, so send the first
 *   build with it as its own release. If Google turns it down, set it back to false to ship updates.
 *
 * - carPlayEntitlement: the entitlement Apple granted, e.g. "com.apple.developer.carplay-driving-task".
 *   It adds the CarPlay scene to the scene manifest from Expo's template and the entitlement. The App
 *   Store provisioning profile must include that entitlement: Apple adds it only to profiles made in the
 *   developer website ("Additional Entitlements"), which then go to EAS with `eas credentials`.
 *
 * - carNotebooks: true adds the Notebooks tab (المذكرات) to Android Auto, read only and opened only
 *   while parked. Google's rules for places apps allow no pictures other than icons, so it has its own
 *   switch: set it to false if the car review objects, and the rest of the car screen stays.
 *   It also asks for the car's drawing surface (ACCESS_SURFACE and MAP_TEMPLATES): an opened page is
 *   drawn on the surface of the map template, beside the card that template always keeps
 *   (car/PageSurface.kt). Off, neither permission is asked for.
 *
 * - carNotebookFullScreen: true lets an opened page fill the whole car screen with nothing on it (with
 *   carNotebooks only). Android Auto has one screen without a card, NavigationTemplate, and opens it
 *   only to apps declared as navigation apps, so this declares that category too, with its permission,
 *   and the permission to read the car's speed (pages hide while driving). What that brings:
 *     - Google's review most likely refuses it: navigation apps must give turn-by-turn directions.
 *       Keep it off in builds for open testing and production; internal testing has no car review.
 *     - Android Auto sends navigation requests to the navigation app opened last. That can now be this
 *       app, also for its own lecture arrow: it hands them to Google Maps (car/CarCommon.kt passToMaps).
 */
import {
  AndroidConfig,
  type ConfigPlugin,
  createRunOncePlugin,
  withAndroidManifest,
  withEntitlementsPlist,
  withInfoPlist,
} from 'expo/config-plugins';

export interface CarAppsProps {
  androidAuto?: boolean;
  carPlayEntitlement?: string;
  carNotebooks?: boolean;
  carNotebookFullScreen?: boolean;
}

const CAR_SERVICE = 'net.qustudent.widgets.car.QuCarAppService';
/** The car's drawing surface, for the notebooks tab's full-screen page (car/PageSurface.kt). */
const SURFACE_PERMISSIONS = ['androidx.car.app.ACCESS_SURFACE', 'androidx.car.app.MAP_TEMPLATES'];
/** The same for a page that fills the screen, and the car's speed (car/CarMotion.kt). */
const FULL_SCREEN_PERMISSIONS = [
  'androidx.car.app.ACCESS_SURFACE',
  'androidx.car.app.NAVIGATION_TEMPLATES',
  'com.google.android.gms.permission.CAR_SPEED',
];
const CAR_PERMISSIONS = new Set([...SURFACE_PERMISSIONS, ...FULL_SCREEN_PERMISSIONS]);
const CARPLAY_DELEGATE = 'QUCarPlaySceneDelegate';
const CARPLAY_ROLE = 'CPTemplateApplicationSceneSessionRoleApplication';

const withAndroidAuto: ConfigPlugin<{ notebooks: boolean; fullScreen: boolean }> = (config, { notebooks, fullScreen }) =>
  withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'com.google.android.gms.car.application', '@xml/qw_car_app_desc', 'resource');
    // Hosts from the first Car App API level get the lectures as one list; level 6 and later get tabs.
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'androidx.car.app.minCarApiLevel', '1');
    // Read by car/CarCommon.kt notebooksOn().
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'net.qustudent.car.notebooks', notebooks ? 'true' : 'false');

    const services = (app.service ?? []).filter((s) => s.$['android:name'] !== CAR_SERVICE);
    services.push({
      $: {
        'android:name': CAR_SERVICE,
        'android:exported': 'true',
        // Same as the widgets: the screen uses java.time (Android 8+). Expo types this attribute as
        // 'true' | 'false', but the manifest also takes a resource reference.
        'android:enabled': '@bool/qw_widgets_enabled' as AndroidConfig.Manifest.StringBoolean,
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'androidx.car.app.CarAppService' } }],
          category: ['POI', ...(fullScreen ? ['NAVIGATION'] : [])].map((c) => ({
            $: { 'android:name': `androidx.car.app.category.${c}` },
          })),
        },
      ],
    });
    app.service = services;

    const asked = (cfg.modResults.manifest['uses-permission'] ?? []).filter((p) => !CAR_PERMISSIONS.has(p.$['android:name']));
    const needed = fullScreen ? FULL_SCREEN_PERMISSIONS : notebooks ? SURFACE_PERMISSIONS : [];
    needed.forEach((name) => asked.push({ $: { 'android:name': name } }));
    cfg.modResults.manifest['uses-permission'] = asked;
    return cfg;
  });

type SceneConfig = Record<string, string>;
interface SceneManifest {
  UIApplicationSupportsMultipleScenes?: boolean;
  UISceneConfigurations?: Record<string, SceneConfig[]>;
}

const withCarPlay: ConfigPlugin<string> = (config, entitlement) => {
  config = withInfoPlist(config, (cfg) => {
    // Expo SDK 58's template declares the phone's scene; CarPlay is added beside it. Without the template
    // (`expo config --type introspect`) the phone's scene is declared the way the template does it.
    const manifest = (cfg.modResults.UIApplicationSceneManifest ??= {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          { UISceneConfigurationName: 'Default Configuration', UISceneDelegateClassName: 'EXExpoAppSceneDelegate' },
        ],
      },
    }) as SceneManifest;
    manifest.UISceneConfigurations ??= {};
    manifest.UISceneConfigurations[CARPLAY_ROLE] = [
      {
        UISceneClassName: 'CPTemplateApplicationScene',
        UISceneConfigurationName: 'CarPlay',
        UISceneDelegateClassName: CARPLAY_DELEGATE,
      },
    ];
    return cfg;
  });
  return withEntitlementsPlist(config, (cfg) => {
    cfg.modResults[entitlement] = true;
    return cfg;
  });
};

const withCarApps: ConfigPlugin<CarAppsProps | void> = (config, props) => {
  if (props?.androidAuto) {
    const notebooks = props.carNotebooks === true;
    config = withAndroidAuto(config, { notebooks, fullScreen: notebooks && props.carNotebookFullScreen === true });
  }
  const entitlement = props?.carPlayEntitlement;
  if (entitlement) {
    if (!/^com\.apple\.developer\.carplay-[a-z-]+$/.test(entitlement)) {
      throw new Error(`withCarApps: "${entitlement}" is not a CarPlay entitlement (com.apple.developer.carplay-…).`);
    }
    config = withCarPlay(config, entitlement);
  }
  return config;
};

export default createRunOncePlugin(withCarApps, 'withCarApps', '1.0.0');
