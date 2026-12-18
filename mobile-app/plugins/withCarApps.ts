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
 *   drawn on the surface of the map template, the only way a places app can fill the screen with it
 *   (car/PageSurface.kt). Off, neither permission is asked for.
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
}

const CAR_SERVICE = 'net.qustudent.widgets.car.QuCarAppService';
/** The car's drawing surface, for the notebooks tab's full-screen page (car/PageSurface.kt). */
const SURFACE_PERMISSIONS = ['androidx.car.app.ACCESS_SURFACE', 'androidx.car.app.MAP_TEMPLATES'];
const CARPLAY_DELEGATE = 'QUCarPlaySceneDelegate';
const CARPLAY_ROLE = 'CPTemplateApplicationSceneSessionRoleApplication';

const withAndroidAuto: ConfigPlugin<{ notebooks: boolean }> = (config, { notebooks }) =>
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
          category: [{ $: { 'android:name': 'androidx.car.app.category.POI' } }],
        },
      ],
    });
    app.service = services;

    const asked = (cfg.modResults.manifest['uses-permission'] ?? []).filter((p) => !SURFACE_PERMISSIONS.includes(p.$['android:name']));
    if (notebooks) SURFACE_PERMISSIONS.forEach((name) => asked.push({ $: { 'android:name': name } }));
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
  if (props?.androidAuto) config = withAndroidAuto(config, { notebooks: props.carNotebooks === true });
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
