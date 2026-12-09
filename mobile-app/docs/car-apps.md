# Android Auto and CarPlay

The car screen shows **today's lectures**: the course, its time, its room, and whether it is on now, next, or over. Once today's lectures are over, it shows the next study day's lectures instead. Tapping a lecture that has a room starts navigation to its building, searched by name (`جامعة القصيم مبنى 5`). It has no tasks, typing, or long text, which keeps it within what the car platforms allow (see "Why lectures only" below).

It reads the same snapshot as the home-screen widgets, so it works without opening the app. Holidays and the academic calendar are respected the same way.

| Part | File |
| --- | --- |
| Android Auto service and screen | `modules/qu-widgets/android/src/main/java/net/qustudent/widgets/car/` |
| CarPlay scene | `modules/qu-widgets/ios/CarPlaySceneDelegate.swift` |
| On/off switches | `plugins/withCarApps.ts`, set in `app.json` |

## Turning it on or off

**Right now both are off** (held back from the release after 1.0.4): `app.json` has
`["./plugins/withCarApps", { "androidAuto": false }]`. To release them, put back the settings below,
and the CarPlay paragraph under "CarPlay" step 4 into the App Review notes in `store.config.json`.

Turned on, `app.json` has:

```json
["./plugins/withCarApps", {
  "androidAuto": true,
  "carPlayEntitlement": "com.apple.developer.carplay-driving-task"
}]
```

Leave out a key, or set `androidAuto` to `false`, and that platform is built exactly as before.
`android/` is generated, so after changing `androidAuto` run `npx expo prebuild --platform android --no-install`
again before a local build. It rebuilds `android/` from scratch: set `versionCode` again in
`android/app/build.gradle` afterwards (it goes back to 1), and put back `package.json`'s `android`
and `ios` scripts, which it rewrites. EAS builds run prebuild themselves.

## Android Auto

### Test it on the computer (Desktop Head Unit)

1. Install it: Android Studio › SDK Manager › SDK Tools › **Android Auto Desktop Head Unit Emulator**
   (or `sdkmanager "extras;google;auto"`). It lands in `D:/Android/sdk/extras/google/auto/`.
2. Install a **debug** build on your phone. Release builds only talk to Google's car hosts.
3. On the phone, open Android Auto's settings (Settings › Connected devices › Connection preferences ›
   Android Auto). Tap **Version** 10 times to unlock developer settings. In the ⋮ menu, turn on
   **Unknown sources** (apps not installed from Play) and tap **Start head unit server**.
4. Connect the phone by USB, then:
   ```powershell
   D:\Android\sdk\platform-tools\adb.exe forward tcp:5277 tcp:5277
   ```
   ```powershell
   D:\Android\sdk\extras\google\auto\desktop-head-unit.exe
   ```
5. QU Student appears in the car's app launcher.

### Send it to Google

- **Ship it as its own release.** Google reviews Android Auto by hand and holds *every* update of the
  app until that review passes. If it is turned down, set `androidAuto` to `false` and ship the update
  without it.
- In Play Console, add **Android Auto** under *Advanced settings › Form factors* and accept the
  Android Auto terms. Google's car review starts only after this.
- Upload the build to the **closed testing** track first. That gets the car review without touching
  production.
- Review notes to paste:

  > QU Student's Android Auto screen is a place list (category POI): it lists the student's lectures
  > for the day, with the building of each one, and tapping a lecture starts navigation to that
  > building on the Qassim University campus. There is no typing, no long text and no media.
  > To see it with data: open the app, go to Home › الاستيراد من البوابة, and press and hold the title
  > "استيراد المقررات" / "Import courses" for 3 seconds. This loads sample sections with rooms.
  > On Friday and Saturday (the Saudi weekend) the screen shows Sunday's lectures.

## CarPlay

The CarPlay screen needs the entitlement Apple granted. Without it in the provisioning profile, the
iPhone build cannot be signed.

1. Apple granted the **driving task** category, so turned on, `app.json` has
   `"carPlayEntitlement": "com.apple.developer.carplay-driving-task"`. Driving-task apps may use lists,
   grids, information and point-of-interest screens. This one is a single list.
2. EAS can't add CarPlay entitlements to the profiles it makes. In the developer website, make an
   **App Store** provisioning profile for `net.qustudent.app` and pick the CarPlay entitlement under
   *Additional Entitlements*. Then give it to EAS with `npx eas-cli credentials` (iOS › production ›
   Provisioning Profile › upload). The widget, Share and Safari extensions keep their own profiles.
3. Build with EAS as usual. Test it on a real CarPlay car or head unit, or in Xcode's iOS Simulator
   (I/O › External Displays › CarPlay) on a Mac.
4. Add this paragraph to the end of the App Review notes in `store.config.json` (it relies on the
   sample-sections step the notes already explain), and send them with `npx eas-cli metadata:push`
   along with the build that has CarPlay:

   > CarPlay (driving task): the CarPlay screen lists the student's lectures for the day with the
   > building of each one, and tapping a lecture opens Maps with directions to that building on campus.
   > There is no typing, no long text and no media. With the sample sections loaded as above, it shows
   > today's lectures; on Friday and Saturday (the Saudi weekend) it shows Sunday's.

**Check first in the car:** the CarPlay scene is added beside the phone's scene, which stays
single-window (`UIApplicationSupportsMultipleScenes: false`). Confirm the CarPlay screen connects with
that setting. If it doesn't, the setting has to be `true`, and the app must then be checked on the iPad,
where `true` also allows several windows.

## Why lectures only

- **Google:** the allowed Android Auto app types are media, messaging, navigation, places (POI),
  smart home (IoT) and weather. The car quality rules say an app "must not include features outside
  the app types intended for cars". Showing lectures as places to drive to fits POI. A homework list
  doesn't fit any type.
- **Apple:** CarPlay apps are limited to the categories in the granted entitlement. Driving-related
  content (where to go next) fits best. Reading homework while driving does not.
- On iPhone, the Tasks, Timetable and Countdown **widgets** already appear on the CarPlay dashboard
  (iOS 26 and later), with or without this CarPlay screen.
