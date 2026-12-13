# Android home-screen widgets

Four widgets (Daily Practice / Main, Subject Mastery, Exam Countdown, Quick Quiz) are drawn by Android code in
`android-res/java` and set up in **Settings → Integrations → Android Widgets** (the *Widget Studio*).

## Where things live

| Part | Files |
| --- | --- |
| Data the widgets show | `src/App.tsx` builds the numbers → `src/platform/widgetSync.ts` (`updateNativeWidgets`, `buildWidgetPayload`) |
| Settings (theme, size, background, opacity, corners, accent …) | `src/utils/widgetConfig.ts` (`normalizeWidgetConfig`, `resolveWidgetThemePreview`) |
| Drawing on Android | `WidgetRenderer.java` (themes, size, background bitmap, avatar, bars, date rules) + `StudyWidgetProvider`, `SubjectWidgetProvider`, `ExamWidgetProvider`, `FocusWidgetProvider` (`build(...)` returns the `RemoteViews`) |
| Layouts | `android-res/layout/rj_widget_*.xml`, picker info `android-res/xml/rj_*_widget_info.xml`, receivers are added to the manifest by `scripts/android-prepare.sh` |
| Studio preview | `src/components/widgets/` — `WidgetManagerModal` (page), `WidgetPreviewStage` (live preview, size chips), `WidgetHtmlPreview` (web replica) |
| Rules shared by app and phone | `src/utils/widgetLayoutModel.ts` (sizes, rows that fit, exam days, local day), `src/utils/widgetPreviewData.ts` |
| Native preview + health check | `WidgetPreview.java`, `QmNativePlugin.renderWidgetPreview` / `inspectWidgets` |

## What reaches the phone

`updateNativeWidgets(stats)` sends one JSON payload (numbers, `widgetConfig`, subjects, `examTarget` with `dateISO`,
`dayKey` = the **local** calendar day). The phone stores it and redraws every placed widget on a single background
thread. A widget is redrawn when the app pushes new data, every 30 minutes, when its size changes and when the
date, time or time zone changes.

* `dayKey` older than today → "today" numbers read 0 (lifetime numbers stay).
* Exam days are recounted on the phone from `dateISO` every time (same number the Dashboard shows, counted to the end
  of the exam day); exam day itself reads `TODAY!`, a finished exam never stays, no exam reads `Set Date`.
* Settings are clamped on both sides: opacity 25-100, corner radius 10-32, unknown values fall back to defaults.

## RemoteViews rules (why a widget can turn into a blank white card)

A launcher inflates a widget layout with `RemoteViews`, which only allows `FrameLayout`, `LinearLayout`,
`RelativeLayout`, `GridLayout`, `TextView`, `ImageView`, `Button`, `ImageButton`, `ProgressBar`, `Chronometer`,
`AnalogClock`, `TextClock`, `ViewFlipper`, `ViewStub`, `ListView`, `GridView`, `StackView`, `AdapterViewFlipper`
(+ `CheckBox`, `RadioButton`, `RadioGroup`, `Switch` on Android 12). **Anything else — `Space`, `View`,
`ConstraintLayout`, `ScrollView` — makes the whole widget fail** and the launcher shows an empty / "can't load" tile.
v3.28.0 used `<Space>` and the Main, Exam and Quick Quiz widgets came out white. Use a weighted empty `FrameLayout`
as a spacer. `tests/widgetNative.test.ts` lints every `rj_widget_*.xml` and checks that each `R.id` used in Java exists.

## Size and shape

* The widget's real size comes from the launcher options: portrait = *min width × max height*, landscape =
  *max width × min height* (`WidgetRenderer.measureBounds`).
* The card (gradient or photo, opacity, border, corners) is **one bitmap with the widget's exact aspect ratio**, so
  corners are round and have the radius you picked. The XML root's dark fill is made transparent after the bitmap is
  set, so translucent cards show the wallpaper and light themes have no dark fringe. Only the background is
  translucent; text stays solid.
* Text sizes, paddings, what is shown and how many subject rows fit follow `WidgetRenderer.boundsFixed` and
  `SubjectWidgetProvider.rowsFor`. `widgetLayoutModel.ts` mirrors these numbers and `tests/widgetNative.test.ts`
  fails when the two drift apart.

## Studio preview

* **In the Android app** the preview is the real widget: `WidgetPreview.render` builds the same `RemoteViews`, applies
  them to a view at 2.0x density, draws it to a PNG and the Studio shows that image. Corners, fonts, rows and sizes are
  identical to the home screen. The size chips offer *My widget* (the size of the widget you already placed), and the
  common cell sizes.
* **In a browser** `WidgetHtmlPreview` draws a replica at the same dp size (1 CSS px = 1 dp) using the same rules.
* If the phone cannot draw a widget the Studio shows the exact error and falls back to the replica.
* The **health banner** (`inspectWidgets`) loads every layout the way a launcher does and lists what fails and why.

## If a widget looks wrong on the phone

1. Open the Studio → read the health banner (it names the widget and the Android error).
2. `adb logcat -s RJWidget` shows build / update failures (they are logged, not swallowed). A failed build pushes a
   small "Tap to open" card instead of leaving the widget empty.
3. Remove and re-add the widget once after an update so the launcher reloads its layout.

## Tests

`npm run test:unit` (`tests/widgetNative.test.ts`, `tests/widgetConfig.test.ts`), `npm run test:ui:v329`
(real Chrome: scrolling, exact-size preview, size chips, rows per height, translucency, corners, exam days, and a
faked Android bridge for the native preview and the health banner), `npm run test:ui:v33` (Settings page).
The Java code is only compiled in the CI Android job; no emulator test draws the widgets, so a new device or
launcher is always worth one look.

## Checking the Java without Android Studio

The Android classes are compiled in the CI Android job, but they can be compile-checked earlier on any Linux box:
install a JDK (`apt-get install openjdk-21-jdk-headless`), download an `android.jar` (for example
`android-34/android.jar` from the public `Sable/android-platforms` repository on GitHub), generate a small `R.java`
from the ids / layouts / drawables / strings in `android-res`, add an empty `MainActivity extends Activity`, then run
`javac -cp android.jar` over `WidgetRenderer`, `WidgetPreview` and the four providers. For `QmNativePlugin` add tiny
stubs of the Capacitor classes it uses (`Plugin`, `PluginCall`, `PluginMethod`, `JSObject`, `CapacitorPlugin`). Avoid
`\u` sequences in Java sources (Java processes them before parsing) and keep every API call safe for Android 7
(minSdk 24) or guard it with `Build.VERSION.SDK_INT`.

## Subject Mastery rows (v3.30)
`name ........ score %` over `✅correct ❌wrong ⏭️skipped · attempted/total Qs · ⏱ time`. The % is the **Progress score** (net of negative
marking), the same number Progress shows for that subject; the header is the weighted score of all rows (`NN% score`). Under 300 dp wide the
"Qs" word and the time are left out. Payload fields: `correct`, `wrong`, `skipped`, `scoreNet`, `scoreMax` (older payloads without them
still draw the old `solved/total Qs` line). A row tap opens **Progress filtered to that subject** (`open-subject` + the subject name).
Code: `utils/subjectStats.ts`, `utils/widgetSubjectMeta.ts`, `SubjectWidgetProvider.subjectMeta` / `overallScorePct`.
