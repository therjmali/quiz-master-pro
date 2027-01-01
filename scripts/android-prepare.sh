#!/usr/bin/env bash
# Generates the native Android project (Capacitor), applies branding and versioning.
#
# Usage:  scripts/android-prepare.sh <versionName> <versionCode>
# Needs:  a built web bundle in dist/ (run `VITE_BASE=/ npm run build` first) and `npm ci` done.
set -euo pipefail

VERSION_NAME="${1:?usage: android-prepare.sh <versionName> <versionCode>}"
VERSION_CODE="${2:?usage: android-prepare.sh <versionName> <versionCode>}"

if [ ! -f dist/index.html ]; then
  echo "dist/index.html not found - build the web bundle first (VITE_BASE=/ npm run build)" >&2
  exit 1
fi
case "$VERSION_CODE" in ''|*[!0-9]*) echo "versionCode must be an integer, got '$VERSION_CODE'" >&2; exit 1;; esac

[ -d android ] || npx cap add android
npx cap sync android

RES=android/app/src/main/res

# Launcher icons (legacy, round and adaptive foreground) + adaptive-icon background colour
for d in android-res/mipmap-*; do
  name=$(basename "$d")
  mkdir -p "$RES/$name"
  cp "$d"/*.png "$RES/$name/" 2>/dev/null || true
  # adaptive-icon XML of the extra icon styles (mipmap-anydpi-v26)
  cp "$d"/*.xml "$RES/$name/" 2>/dev/null || true
done
# Values: background and widget strings
mkdir -p "$RES/values"
cp android-res/values/*.xml "$RES/values/"

# Drawables (shapes) + widget layouts + AppWidget XML
mkdir -p "$RES/drawable" "$RES/layout" "$RES/xml"
if [ -d android-res/drawable ]; then
  cp android-res/drawable/*.xml "$RES/drawable/"
fi
if [ -d android-res/layout ]; then
  cp android-res/layout/*.xml "$RES/layout/"
fi
if [ -d android-res/xml ]; then
  cp android-res/xml/*.xml "$RES/xml/"
fi
if [ -d android-res/raw ]; then
  mkdir -p "$RES/raw"
  cp android-res/raw/*.xml "$RES/raw/"
fi

# Native code: MainActivity registers QmNative + AppWidget providers
APP_ID=$(sed -n "s/.*appId: *'\([^']*\)'.*/\1/p" capacitor.config.ts | head -1)
JAVA_DIR="android/app/src/main/java/$(echo "$APP_ID" | tr . /)"
mkdir -p "$JAVA_DIR"
cp android-res/java/*.java "$JAVA_DIR/"

MANIFEST=android/app/src/main/AndroidManifest.xml
GRADLE=android/app/build.gradle

# Full sensor orientation: phone + tablet, portrait + landscape.
# The web layer handles dynamic re-layout via CSS (dvh/dvw, flexbox, orientation media
# queries) — no app restart or state loss on rotation.  screenOrientation="any" allows
# the device to rotate freely; CSS @media (orientation: landscape) handles the layout.
if grep -q 'android:screenOrientation' "$MANIFEST"; then
  sed -i 's#android:screenOrientation="[^"]*"#android:screenOrientation="any"#' "$MANIFEST"
else
  sed -i '/<activity /a\        android:screenOrientation="any"' "$MANIFEST"
fi

# Handle configuration changes at the native level so the WebView does NOT reload on
# rotation / screen-size change.  This preserves quiz state (current question, answers,
# timer, zoom level) across orientation switches on tablets and phones.
if grep -q 'android:configChanges' "$MANIFEST"; then
  sed -i 's#android:configChanges="[^"]*"#android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|uiMode|density|fontScale|layoutDirection|keyboard|keyboardHidden|locale"#g' "$MANIFEST"
else
  sed -i '/<activity /a\        android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|uiMode|density|fontScale|layoutDirection|keyboard|keyboardHidden|locale"' "$MANIFEST"
fi

# The app is offline-first, but optional online features (AI, sync, e-mail) need network access.
if ! grep -q 'android.permission.INTERNET' "$MANIFEST"; then
  sed -i 's#<application#<uses-permission android:name="android.permission.INTERNET" />\n    <application#' "$MANIFEST"
fi

# Package visibility (Android 11+) for direct file share into official Claude / Gemini apps.
if ! grep -q 'com.anthropic.claude' "$MANIFEST"; then
  sed -i 's#<application#<queries>\n        <package android:name="com.anthropic.claude" />\n        <package android:name="com.google.android.apps.bard" />\n    </queries>\n    <application#' "$MANIFEST"
fi

# In-app updates: let the user confirm installing the downloaded update (Android still asks every time).
if ! grep -q 'android.permission.REQUEST_INSTALL_PACKAGES' "$MANIFEST"; then
  sed -i 's#<application#<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <application#' "$MANIFEST"
fi
# The updater hands the verified APK to Android through the Capacitor template's FileProvider
# (authority ${applicationId}.fileprovider, cache path). Fail the build if a template change removes it.
grep -q 'REQUEST_INSTALL_PACKAGES' "$MANIFEST" || { echo "::error::REQUEST_INSTALL_PACKAGES was not added to the manifest" >&2; exit 1; }
grep -q '\.fileprovider' "$MANIFEST" || { echo "::error::FileProvider is missing from the manifest - the in-app updater cannot install" >&2; exit 1; }
grep -q 'cache-path' "$RES/xml/file_paths.xml" || { echo "::error::file_paths.xml has no cache-path - the in-app updater cannot install" >&2; exit 1; }
[ -f "$JAVA_DIR/ApkUpdater.java" ] || { echo "::error::ApkUpdater.java was not copied" >&2; exit 1; }

# Android Home Screen AppWidgets (labelled so the widget picker shows four distinct names; the date/time
# broadcasts let the providers redraw "today" numbers and exam days when the calendar day changes)
if ! grep -q "StudyWidgetProvider" "$MANIFEST"; then
  WIDGET_XML="$(mktemp)"
  for spec in "Study:study" "Focus:focus" "Subject:subject" "Exam:exam"; do
    cls="${spec%%:*}"; key="${spec##*:}"
    cat >> "$WIDGET_XML" <<EOF
    <receiver android:name=".${cls}WidgetProvider" android:label="@string/rj_widget_${key}_name" android:exported="true">
        <intent-filter>
            <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            <action android:name="android.intent.action.DATE_CHANGED" />
            <action android:name="android.intent.action.TIME_SET" />
            <action android:name="android.intent.action.TIMEZONE_CHANGED" />
        </intent-filter>
        <meta-data android:name="android.appwidget.provider" android:resource="@xml/rj_${key}_widget_info" />
    </receiver>
EOF
  done
  sed -i 's#</application>#@@RJ_WIDGET_RECEIVERS@@\n    </application>#' "$MANIFEST"
  sed -i -e "/@@RJ_WIDGET_RECEIVERS@@/{r $WIDGET_XML" -e 'd}' "$MANIFEST"
  rm -f "$WIDGET_XML"
fi
for c in StudyWidgetProvider FocusWidgetProvider SubjectWidgetProvider ExamWidgetProvider; do
  grep -q "\.$c" "$MANIFEST" || { echo "::error::$c receiver is missing from the manifest" >&2; exit 1; }
done
grep -q "@@RJ_WIDGET_RECEIVERS@@" "$MANIFEST" && { echo "::error::widget receiver marker was not replaced" >&2; exit 1; }

if ! grep -q "PhotoWidgetProvider" "$MANIFEST"; then
  sed -i 's#</application>#    <receiver android:name=".PhotoWidgetProvider" android:label="@string/rj_widget_photo_name" android:exported="true">\n        <intent-filter>\n            <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />\n            <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />\n        </intent-filter>\n        <meta-data android:name="android.appwidget.provider" android:resource="@xml/rj_photo_widget_info" />\n    </receiver>\n    </application>#' "$MANIFEST"
fi

# ONE launcher icon the user can switch between built-in styles (activity-alias set, only one enabled).
# MainActivity stops being a launcher entry itself, otherwise the home screen would show two icons.
python3 scripts/android-icon-aliases.py "$MANIFEST" "$RES"
grep -q 'activity-alias' "$MANIFEST" || { echo "::error::launcher icon aliases were not added to the manifest" >&2; exit 1; }

# Version
sed -i -E "s/versionCode [0-9]+/versionCode ${VERSION_CODE}/; s/versionName \"[^\"]*\"/versionName \"${VERSION_NAME}\"/" "$GRADLE"
grep -q "versionCode ${VERSION_CODE}" "$GRADLE" || { echo "failed to set versionCode in $GRADLE" >&2; exit 1; }
grep -q "versionName \"${VERSION_NAME}\"" "$GRADLE" || { echo "failed to set versionName in $GRADLE" >&2; exit 1; }

echo "Prepared Android project: ${VERSION_NAME} (${VERSION_CODE})"
