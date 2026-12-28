# Android Auto and CarPlay

The car screens were redesigned in December 2026 (the Figma file "QU Student — Car screens (Android
Auto & CarPlay)", drawn by `design-options/car-figma-plugin`). They read the same snapshot as the
home-screen widgets (`src/lib/widgets.ts`, plus the car-only part in `src/lib/carData.ts`), so they work
without opening the app. Holidays and the academic calendar are respected the same way.

## What they show

| | Android Auto | CarPlay |
| --- | --- | --- |
| **المحاضرات** | Today's lectures: the one on now ("الآن · المحاضرة 2 من 4", minutes left in green), then the rest of the day ("آخرها 5:15"), the next one with its countdown, free time of 30 min or more between them, and a flask or book icon for labs and lectures. Each row has the course's tile and an arrow that starts navigation. Once today's are over: the next study day. | The same, as list items (labs say عملي in the detail line). |
| Lecture details (tap) | Time and state, room and instructor, absences (from the absence calculator, coloured by its level), tasks due for the course, the course's big tile. Navigate, and the course's tasks. | Information screen with the same items and Navigate. |
| Exam period | During the calendar's final exams: each course with its exam period from the portal (the portal gives a period number, not a date or hall). | Same. |
| Holiday | The holiday's name and "تعود الدراسة … · بعد 9 أيام". | Same, as the list's empty message. |
| **المهام** | Overdue, today's and tomorrow's open tasks (no count in the tab's title: see below). A tap ticks a task off; it stays as "تمّت · اضغط مرة أخرى للتراجع" until the car screen closes. A timer icon for quizzes, a sheet for homework (guessed from the title). Tasks with notes get a button that opens the notes, shown only while parked. | Same, without the notes (CarPlay has no parked mode). |
| **التقويم** | The academic calendar: closing soon (withdrawal, transfers…), going on now, coming up; a tap opens the event, and the final exams list each course's exam period. | Same. |
| **المذكرات** | Only when `carNotebooks` is on (below): the notebooks changed last, read only. A notebook opens its pages, a page opens with Previous and Next; opening works only while parked. On cars with Car App API level 7 the page is drawn on the screen itself and fills it at full height beside a small card with the buttons (`car/PageSurface.kt`); older cars show it as a pane's side picture. With `carNotebookFullScreen` on (below) it fills the whole screen with no card. | — (not allowed for driving-task apps) |

Cars whose Android Auto is older than car API level 6 can't show tabs: they get the Lectures tab as one
list. All text follows the app's language (Arabic or English).

**Direction.** Android Auto and CarPlay lay the screen out in the *phone's* language, not the app's, and
an app can't change that: on an English phone the rows' pictures stay on the left and text lines start
on the left. What the app does about it:
- Every line goes through `CarTxt.d` (Android) / `CarText.d` (iOS), which wraps it in a Unicode isolate
  in the app's direction (RLI … PDI for Arabic), so its parts read in the right order ("مبنى 5 · CS 101",
  times, counts).
- When the car's direction differs from the app's, the tabs are listed in reverse, so المحاضرات sits on
  the right for Arabic on an English phone. CarPlay opens on the lectures tab all the same (iOS 17+).
- The notebook page's Next and Previous buttons sit on the side their arrows point to.

**Fixed tab titles.** Android Auto treats a tab bar whose titles or icons changed as a new screen and
closes the app after five, so the titles never change while the car screen is open (the tasks tab had a
live count, "المهام · 3", which changed with every tick). CarPlay keeps the same titles.

**Over-the-air updates must carry the car data.** The car reads the `car` part of the widget snapshot,
which only app code from the car redesign on (8b8943c) writes. On 14 December 2026 the closed-test build
28 (1.0.5) showed an empty calendar and «لا مذكرات بعد» because it ran the 12 December update (runtime
1.0.5, built from a branch made before the redesign): the first launch wrote the car data, the update
took over from the next launch and wrote snapshots without it. Never publish an update for a runtime
from code older than that runtime's newest native build; giving each native build that changes what the
JS must write its own version (runtime) avoids it. When `car` is missing, the calendar and notebooks tabs
now say «افتح التطبيق مرة …» instead of "nothing coming up".

**Before-lecture alert** (More › Settings › "نبّهني قبل كل محاضرة", off by default): 15 minutes before
each lecture, a notification with the time, the room and a Navigate button, on the phone and in the car.
Android: native (`car/LectureAlerts.kt`, scheduled from the snapshot), with Android Auto's
CarAppExtender. iOS: `src/lib/lectureAlerts.ts`, in a notification category allowed in CarPlay (iOS 18.4+,
once CarPlay is on). Android may deliver it a few minutes late when the phone doesn't allow exact alarms.

| Part | File |
| --- | --- |
| Car data in the snapshot | `src/lib/carData.ts` (tests: `tests/lib/carData.test.ts`) |
| Android Auto | `modules/qu-widgets/android/src/main/java/net/qustudent/widgets/car/` |
| Notebook page pictures (Android) | `src/notebook/export/carPages.ts` → `notebooks/<id>/car/<n>.png` (shown at most 256 px in grids, 480 px opened; `CarArt` sizes), or `<n>.jpg` 1200 px wide with `carNotebookFullScreen` |
| CarPlay scene | `modules/qu-widgets/ios/CarPlaySceneDelegate.swift` |
| Before-lecture alert | `car/LectureAlerts.kt` (Android), `src/lib/lectureAlerts.ts` (iOS) |
| On/off switches | `plugins/withCarApps.ts`, set in `app.json` |

## Turning it on or off

**Right now both are on** (since 10 December 2026, with the redesign), and the CarPlay paragraph is in
the App Review notes in `store.config.json`. The first build with them is Android 1.0.5 (versionCode 28).
To leave them out of a release, set `"androidAuto": false` and drop `carPlayEntitlement`.

Turned on, `app.json` has:

```json
["./plugins/withCarApps", {
  "androidAuto": true,
  "carNotebooks": true,
  "carNotebookFullScreen": false,
  "carPlayEntitlement": "com.apple.developer.carplay-driving-task"
}]
```

- `carNotebooks` adds the Android Auto notebooks tab. Google's rules for places apps allow no pictures
  other than icons and driving aids (quality rule IU-1), so it has its own switch: if the car review
  objects, set it to `false` and the rest stays. The app saves page pictures only on phones where the
  car screen has been opened with the tab on. It also asks for the car's drawing surface
  (`androidx.car.app.ACCESS_SURFACE` and `androidx.car.app.MAP_TEMPLATES`): a places app may draw only
  on the surface of `MapWithContentTemplate`, which is how an opened page fills the screen. Turning a
  page only draws again, so it never counts towards the car's limit of screens in a row.
- `carNotebookFullScreen` (off; chosen by the user on 28 December 2026 from the Figma file "QU Student —
  Car PDF full screen", option B) lets an opened page fill the whole car screen. See the next section
  before turning it on.
- Leave out a key, or set `androidAuto` to `false`, and that platform is built exactly as before.

`android/` is generated, so after changing `androidAuto` run `npx expo prebuild --platform android --no-install`
again before a local build. It rebuilds `android/` from scratch: set `versionCode` again in
`android/app/build.gradle` afterwards (it goes back to 1), and put back `package.json`'s `android`
and `ios` scripts, which it rewrites. EAS builds run prebuild themselves.

### A page with no card (`carNotebookFullScreen`)

`MapWithContentTemplate`, the only drawing screen for places apps, always keeps a card beside the page.
`NavigationTemplate` has none, and hides its buttons after a few seconds, but Android Auto opens it only
to apps that declare the **navigation** category. So this switch adds that category to POI, and asks for
`androidx.car.app.NAVIGATION_TEMPLATES` and the car's speed (`com.google.android.gms.permission.CAR_SPEED`).

- The page is as wide as the screen and starts at its top. Drag to read on; pinch, double tap or + and −
  to zoom (`car/PageView.kt`). Next, previous and close are at the top; the page's number shows for 3
  seconds after it opens.
- While the car moves the page is replaced by «الصفحات تُعرض عند التوقف فقط» and comes back when it stops
  (`car/CarMotion.kt`). The phone asks for the speed permission the first time a page is opened. Without
  it, or in a car that doesn't share its speed, the page stays on while driving.
- **Google's review will most likely refuse it**: navigation apps must give turn-by-turn directions
  (quality rules NF-1 to NF-7). Closed testing only reports it; open testing and production block, and
  hold every update of the app. **Internal testing has no car review**, so that is where to try it.
- **Navigation requests.** Android Auto sends "navigate to…" to the navigation app opened last. With this
  switch on that can be QU Student itself, for voice commands and for its own lecture arrow. The app then
  opens Google Maps on the phone with the place (`passToMaps`). Check this in the car first.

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

A real car only shows the app when Google Play installed it (Android Auto 18 rejects sideloaded car
apps), so test in a car through the Play internal testing track.

### Send it to Google

- **Ship it as its own release.** Google reviews Android Auto by hand and holds *every* update of the
  app until that review passes. If it is turned down, set `androidAuto` (or just `carNotebooks`) to
  `false` and ship the update without it.
- In Play Console, check *Test and release › Advanced settings › Form factors*. Older guides say to add
  **Android Auto** there; in December 2026 the list offered only Android TV, Wear OS, Android Automotive
  OS and Play Games on PC (Automotive OS is a different platform: don't add it), and the car build went
  for review without it, since an earlier build with the car service had already been through Google's
  Android Auto check.
- Upload the build to the **closed testing** track first. That gets the car review without touching
  production.
- Review notes to paste:

  > QU Student's Android Auto screen is a place app (category POI) for university students: the
  > Lectures tab lists the day's lectures with the building of each one, and tapping the arrow starts
  > navigation to that building on the Qassim University campus. The Tasks and Calendar tabs show what
  > is due today and the university's calendar dates, in short lines; there is no typing and no media.
  > Task notes and the notebooks tab open only while parked.
  > To see it with data: open the app, go to Home › الاستيراد من البوابة, and press and hold the title
  > "استيراد المقررات" / "Import courses" for 3 seconds. This loads sample sections with rooms.
  > On Friday and Saturday (the Saudi weekend) the screen shows Sunday's lectures.

## CarPlay

The CarPlay screen needs the entitlement Apple granted. Without it in the provisioning profile, the
iPhone build cannot be signed.

1. Apple granted the **driving task** category, so turned on, `app.json` has
   `"carPlayEntitlement": "com.apple.developer.carplay-driving-task"`. Driving-task apps may use tab
   bars, lists, grids, information and point-of-interest screens, at most two screens deep (three from
   iOS 26.4): a tab, then a details screen.
2. EAS can't add CarPlay entitlements to the profiles it makes. In the developer website, make an
   **App Store** provisioning profile for `net.qustudent.app` and pick the CarPlay entitlement under
   *Additional Entitlements*. Then give it to EAS with `npx eas-cli credentials` (iOS › production ›
   Provisioning Profile › upload). The widget, Share and Safari extensions keep their own profiles.
3. Build with EAS as usual (this machine has no Xcode, so the Swift is first compiled there). Test it
   on a real CarPlay car or head unit, or in Xcode's iOS Simulator (I/O › External Displays › CarPlay)
   on a Mac.
4. Add this paragraph to the end of the App Review notes in `store.config.json` (it relies on the
   sample-sections step the notes already explain), and send them with `npx eas-cli metadata:push`
   along with the build that has CarPlay:

   > CarPlay (driving task): the Lectures tab lists the student's lectures for the day with the
   > building of each one, and a lecture's Navigate button opens Maps with directions to that building on
   > campus. The Tasks and Calendar tabs show what is due today and the university's calendar dates in
   > short lines. There is no typing, no long text and no media. With the sample sections loaded as
   > above, it shows today's lectures; on Friday and Saturday (the Saudi weekend) it shows Sunday's.

**Check first in the car:** the CarPlay scene is added beside the phone's scene, which stays
single-window (`UIApplicationSupportsMultipleScenes: false`). Confirm the CarPlay screen connects with
that setting. If it doesn't, the setting has to be `true`, and the app must then be checked on the iPad,
where `true` also allows several windows.

## Review risk

- **Google:** the allowed Android Auto app types are media, messaging, navigation, places (POI),
  smart home (IoT) and weather. The car quality rules say an app "must not include features outside
  the app types intended for cars". Lectures as places to drive to fit POI; the Tasks, Calendar and
  Notebooks tabs go beyond it, and the notebooks' pictures break IU-1. They were added knowing this
  (December 2026): if the review objects, turn off `carNotebooks` first, then the car screen. Since
  1.0.7 an opened page is drawn on the map template's surface, which Google means for maps: one more
  reason the review may object to the notebooks tab.
- **Apple:** CarPlay apps are limited to the categories in the granted entitlement, for tasks that help
  with the drive. The Tasks and Calendar tabs may be questioned the same way.
- On iPhone, the Tasks, Timetable and Countdown **widgets** already appear on the CarPlay dashboard
  (iOS 26 and later), with or without this CarPlay screen.
