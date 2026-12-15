#!/usr/bin/env bash
# Runtime smoke test on a running Android emulator/device (used in CI by android.yml).
#
#  1. installs the APK
#  2. launches it; checks the process is alive and its window is in the foreground
#  3. checks the WebView actually rendered app content (accessibility tree) and the screen is not blank
#  4. switches the device to airplane mode, force-stops and relaunches - proves a true offline cold start
#  5. keeps screenshots, UI dumps and logcat in <outDir>; failures become GitHub annotations
#
# Usage:  scripts/emulator-smoke.sh <file.apk> [packageId] [outDir]
set -uo pipefail

APK="${1:?apk path}"
PKG="${2:-com.rjmali.quizmaster}"
OUT="${3:-smoke-output}"
mkdir -p "$OUT"
FAIL=0
REPORT="$OUT/report.txt"
: > "$REPORT"

ok()   { printf 'PASS  %s\n' "$1" | tee -a "$REPORT"; }
bad()  { printf 'FAIL  %s\n' "$1" | tee -a "$REPORT"; echo "::error title=Emulator smoke test::$1"; FAIL=1; }
info() { printf 'INFO  %s\n' "$1" | tee -a "$REPORT"; }

finish() {
  # Surface the whole report (and a logcat excerpt) as annotations so it is readable without raw logs.
  local body; body=$(sed 's/%/%25/g' "$REPORT" | awk '{printf "%s%%0A", $0}')
  echo "::notice title=Smoke test report::${body}"
  if [ -s "$OUT/logcat-all.txt" ]; then
    local ex; ex=$(grep -E "$PKG|Capacitor|chromium|ActivityTaskManager|ActivityManager.*(ANR|crash)|Displayed|Force finishing" "$OUT/logcat-all.txt" | grep -v "uiautomator" | tail -30 | cut -c1-230 | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')
    echo "::notice title=Logcat (app + activity manager)::${ex}"
  fi
  local crash; crash=$(adb logcat -b crash -d 2>/dev/null | tail -30 | cut -c1-230 | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')
  [ -n "$crash" ] && echo "::notice title=Crash buffer::${crash}"
}
trap finish EXIT

adb wait-for-device
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'
adb logcat -c

echo "== install"
adb install -r "$APK" 2>&1 | tee "$OUT/install.log"
if grep -q "Success" "$OUT/install.log"; then ok "APK installs"; else bad "APK install failed: $(tr '\n' ' ' < "$OUT/install.log" | cut -c1-200)"; exit 1; fi

launch() {
  local out
  out=$(adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$PKG/.MainActivity" 2>&1 | tr -d '\r' | tr '\n' ' ')
  info "am start -> ${out:0:300}"
  if grep -qiE "error|exception|not exist" <<<"$out"; then bad "activity failed to start: ${out:0:200}"; fi
}

# True only for crashes of OUR app (not of uiautomator or other processes).
app_crashed() {
  adb logcat -b crash -d 2>/dev/null | grep -A4 "FATAL EXCEPTION" | grep -q "Process: $PKG"
}

check_running() {
  local label="$1" shot="$2" ui="$3"
  sleep 25

  if [ -n "$(adb shell pidof "$PKG" | tr -d '\r')" ]; then ok "$label: process is running"; else bad "$label: process is not running"; fi

  # topResumedActivity is the authoritative "which app is in front" signal (mCurrentFocus can briefly
  # point at the launcher during window transitions).
  local resumed; resumed=$(adb shell dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | head -2 | tr -d '\r' | tr '\n' ' ')
  info "$label: resumed -> ${resumed:0:240}"
  info "$label: pid -> $(adb shell pidof "$PKG" | tr -d '\r')"
  if grep -q "$PKG/" <<<"$resumed"; then ok "$label: app is the top resumed activity"; else bad "$label: app is not in the foreground"; fi

  adb exec-out screencap -p > "$shot"
  local size; size=$(stat -c%s "$shot")
  # A blank or single-colour screen compresses to a few KiB; a rendered UI is far larger.
  if [ "$size" -gt 25000 ]; then ok "$label: screen is rendered ($((size / 1024)) KiB screenshot)"; else bad "$label: screen looks blank ($size bytes)"; fi

  # Proof the WebView painted real app content: a rendered UI has gradients, cards and text covering a
  # meaningful part of the screen, while a blank page or a browser error page is almost one flat colour.
  local metrics frac uniq
  metrics=$(python3 - "$shot" <<'PY' 2>/dev/null
import sys
from collections import Counter
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGB")
im = im.resize((max(1, im.width // 4), max(1, im.height // 4)))
px = list(im.getdata())
top, n = Counter(px).most_common(1)[0]
print(f"{1 - n / len(px):.4f} {len(set(px))}")
PY
)
  frac=${metrics% *}; uniq=${metrics#* }
  info "$label: pixels differing from dominant colour: ${frac:-?}, distinct colours: ${uniq:-?}"
  if [ -n "$metrics" ] && awk -v f="$frac" -v u="$uniq" 'BEGIN { exit !(f >= 0.06 && u >= 150) }'; then
    ok "$label: app UI is painted (content covers $(awk -v f="$frac" 'BEGIN { printf "%.0f", f * 100 }')% of the screen)"
  else
    bad "$label: screen looks blank or like an error page (differing=$frac, colours=$uniq)"
  fi

  # Informational: the accessibility tree of a WebView is often empty for uiautomator.
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb pull /sdcard/ui.xml "$ui" >/dev/null 2>&1
  info "$label: UI dump labelled nodes: $(grep -oE '(text|content-desc)="[^"]+"' "$ui" 2>/dev/null | wc -l)"
}

echo "== first launch"
launch
check_running "first launch" "$OUT/01-first-launch.png" "$OUT/01-ui.xml"
adb logcat -d > "$OUT/logcat-all.txt" || true
if app_crashed; then bad "app crashed (see logcat excerpt)"; else ok "app did not crash"; fi
if grep -qi "Loading app at https://localhost" "$OUT/logcat-all.txt"; then info "Capacitor reports serving the bundled app from https://localhost"; fi

echo "== launcher icon: exactly ONE app icon on the home screen"
# Only the enabled <activity-alias> resolves as a launcher entry. Two would be a second icon, none would hide the app.
LQ=$(adb shell cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER "$PKG" 2>&1 | tr -d '\r')
info "launcher entries -> $(tr '\n' ' ' <<<"$LQ" | cut -c1-260)"
LN=$(grep -oE '^[0-9]+ activit' <<<"$LQ" | grep -oE '^[0-9]+' | head -1)
if grep -qi "no activities found" <<<"$LQ"; then bad "the app has NO launcher icon (no alias is enabled)"
elif [ -z "$LN" ]; then info "could not count launcher entries on this Android version (output not recognised)"
elif [ "$LN" = "1" ]; then ok "exactly one launcher icon is enabled"
else bad "expected ONE launcher icon, found $LN"; fi
# Informational: switching the alias with the package manager must leave exactly one icon (this proves the alias wiring)
if adb shell pm enable "$PKG/$PKG.IconOcean" >/dev/null 2>&1 && adb shell pm disable-user "$PKG/$PKG.IconClassic" >/dev/null 2>&1; then
  LQ2=$(adb shell cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER "$PKG" 2>&1 | tr -d '\r' | tr '\n' ' ')
  info "after switching to the Ocean alias -> ${LQ2:0:220}"
  adb shell pm enable "$PKG/$PKG.IconClassic" >/dev/null 2>&1; adb shell pm disable-user "$PKG/$PKG.IconOcean" >/dev/null 2>&1
else
  info "could not switch an alias from the shell on this device (not a failure)"
fi

echo "== airplane mode + cold start (offline)"
adb shell cmd connectivity airplane-mode enable >/dev/null 2>&1 || adb shell settings put global airplane_mode_on 1
sleep 4
adb shell am force-stop "$PKG"
adb logcat -c
launch
check_running "offline cold start" "$OUT/02-offline.png" "$OUT/02-ui.xml"
adb logcat -d >> "$OUT/logcat-all.txt" || true
if app_crashed; then bad "app crashed when launched offline"; else ok "app did not crash when launched offline"; fi

adb shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || true

if [ "$FAIL" -ne 0 ]; then echo "SMOKE TEST FAILED"; exit 1; fi
echo "SMOKE TEST PASSED"
