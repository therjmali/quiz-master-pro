# App icon

One universal icon. Pick it in **Settings → App Icon & Device → App icon**.

## What you can choose

| Choice | Android home screen (real icon) | Inside the app (header, Settings) | Browser tab, touch icon, web-app (PWA) icon |
|---|---|---|---|
| **Icon style** (Default, Gold, Ocean, Forest, Violet, Rose, Light, Neon, Holo, Titanium, Champion) | ✅ changes | ✅ | ✅ |
| **Your own picture** | ❌ stays on the selected style | ✅ | ✅ |
| **Reset** | back to Default | built-in look | built-in look |

There is **no extra shortcut**. Earlier versions pinned a second icon next to the app when you changed the picture; that
is gone. On the first start after updating, an old pinned shortcut is switched off (Android cannot delete it from inside
an app, so it stays greyed out until you remove it from the home screen by hand).

## Why a picture cannot be the home-screen icon

Android reads launcher icons from the installed package only. An installed app cannot paint an arbitrary picture there.
The only ways are an extra shortcut (what we removed), switching between icons that are already inside the package (what
the styles do), or building the picture into the APK. Niagram and the Morphe / ReVanced branding patches work the same
way: bundled styles at run time, a custom icon only at build time.

To bake your own artwork into the real launcher icon, replace the artwork (see "Add or change a style") and release a new
APK.

## How the style switch works (Android)

1. `scripts/android-icon-aliases.py` (run by `scripts/android-prepare.sh`) removes the `MAIN/LAUNCHER` filter from
   `MainActivity` and adds one `<activity-alias>` per style (`.IconClassic`, `.IconOcean`, …) that points at
   `MainActivity`. Only the default alias is enabled in the manifest. It stops the build when the result is wrong
   (two enabled aliases, `MainActivity` still a launcher entry, a missing icon file, …).
2. `QmNative.setLauncherIcon({ key })` (`android-res/java/QmNativePlugin.java`) enables the new alias **first**, then
   disables all others (`DONT_KILL_APP`), so the app is never without an icon. Only keys of the generated style list are
   accepted. `QmNative.getLauncherIcons()` reports the styles and the current one and repairs a broken state (none or
   several enabled).
3. `src/platform/launcherIcon.ts` is the web side. `chooseIconStyle` switches the launcher first; if the phone refuses,
   nothing else changes. At start-up the phone is the truth: the app's own icon is brought in line with the launcher icon.
4. CI proves it: `scripts/verify-apk.sh` checks that every alias and its icon resources are in the APK (by name in the resource table, because Android shortens the file paths inside an APK), and
   `scripts/emulator-smoke.sh` asks the emulator how many launcher icons the app has (must be exactly one).

Widgets and the emulator test start `MainActivity` explicitly, so they keep working without the launcher filter.

### What to expect on a phone

- Some launchers move the icon back to the app drawer when the style changes. Drag it to the home screen again.
- A few launchers need a few seconds, or a restart of the launcher, to show the new icon.
- This is the standard Android mechanism. It was not tried on a real phone in this release (see CHANGELOG).

## Add or change a style

1. Put four 1024 px layers in `assets/icon-art/<name>/`: `background.png`, `foreground.png`, `monochrome.png` (white
   on transparent, used by Android 13 themed icons) and `mini.png` (favicon). The canvas is the 108 dp adaptive icon;
   keep the artwork inside the middle 66 dp circle.
2. Add the style to **`src/platform/iconStyles.json`** (`art` = that folder), then run
   `pip install pillow && python3 scripts/generate-icons.py` and commit the results. **Never remove or rename a
   released style key**: a phone using it would be left without a launcher icon.
3. `npm run verify:repo` and `npm run test:unit` check that nothing is missing or out of step.

Resource names: the default style keeps Capacitor's plain `ic_launcher*` names, every other style is
`ic_launcher_<key>*`.

## Files

| File | Role |
|---|---|
| `src/platform/iconStyles.json` / `iconStyles.ts` | the one list of styles |
| `src/platform/appIcon.ts` | picture + style store, favicon / touch icon / manifest, `useAppIconArt` |
| `src/platform/launcherIcon.ts` | Android bridge: choose, reset, sync, retire the old shortcut |
| `src/components/shared/AppIconMark.tsx` | the header brand mark |
| `src/components/profile/settings/sectionsPlatform.tsx` | the picker in Settings |
| `assets/icon-art/` | the layered source artwork |
| `scripts/generate-icons.py` | builds every size from the artwork |
| `scripts/android-icon-aliases.py` | manifest step (aliases) |
| `android-res/java/QmNativePlugin.java` | `getLauncherIcons`, `setLauncherIcon`, `clearLegacyShortcut` |
| `scripts/ui-qa-v331.mjs`, `tests/iconStyles.test.ts` | tests |
