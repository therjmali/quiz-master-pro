#!/usr/bin/env bash
# Static verification of a built APK. Fails (non-zero) on any problem.
#
# Usage:  scripts/verify-apk.sh <file.apk> <expectedVersionName> <expectedVersionCode> [packageId]
# Needs:  Android build-tools on PATH or under $ANDROID_HOME (aapt2, apksigner), unzip.
set -euo pipefail

APK="${1:?apk path}"; WANT_NAME="${2:?versionName}"; WANT_CODE="${3:?versionCode}"
WANT_PKG="${4:-com.rjmali.quizmaster}"

BT=""
if [ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME/build-tools" ]; then
  BT="$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)"
fi
tool() { if command -v "$1" >/dev/null 2>&1; then command -v "$1"; elif [ -n "$BT" ] && [ -x "$BT/$1" ]; then echo "$BT/$1"; else echo "missing tool: $1" >&2; exit 1; fi; }
AAPT2="$(tool aapt2)"; APKSIGNER="$(tool apksigner)"

FAIL=0
ok()   { printf '  PASS  %s\n' "$1"; }
bad()  { printf '  FAIL  %s\n' "$1"; FAIL=1; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

echo "Verifying $APK"
BADGING="$("$AAPT2" dump badging "$APK")"
LIST="$(unzip -Z1 "$APK")"

check "package id is $WANT_PKG"        "grep -q \"package: name='$WANT_PKG'\" <<<\"\$BADGING\""
check "versionName is $WANT_NAME"      "grep -q \"versionName='$WANT_NAME'\" <<<\"\$BADGING\""
check "versionCode is $WANT_CODE"      "grep -q \"versionCode='$WANT_CODE'\" <<<\"\$BADGING\""
check "launchable activity declared"   "grep -q 'launchable-activity' <<<\"\$BADGING\""
check "app label is RJ QUIZ"          "grep -q \"application-label:'RJ QUIZ'\" <<<\"\$BADGING\""
check "classes.dex present"            "grep -q '^classes.*\\.dex$' <<<\"\$LIST\""
check "bundled web app: index.html"    "grep -qx 'assets/public/index.html' <<<\"\$LIST\""
check "bundled web app: manifest"      "grep -qx 'assets/public/manifest.webmanifest' <<<\"\$LIST\""
check "bundled web app: offline sw.js" "grep -qx 'assets/public/sw.js' <<<\"\$LIST\""
check "bundled fonts (>= 8 woff2)"     "[ \"\$(grep -c '^assets/public/assets/.*\\.woff2$' <<<\"\$LIST\")\" -ge 8 ]"
# Android shortens resource paths in the APK (res/-B.png), so icons are checked by NAME in the resource table
RES="$("$AAPT2" dump resources "$APK" 2>/dev/null || true)"
res_has() { grep -qE "resource 0x[0-9a-fA-F]+ $1( |\$)" <<<"$RES"; }
RES_OK=0
if [ -z "$RES" ]; then echo "  INFO  resource table not readable - icon resources are not checked"
elif res_has "mipmap/ic_launcher"; then RES_OK=1; ok "launcher icons present (resource table)"
else bad "launcher icons missing from the resource table"; fi
check "capacitor config bundled"       "grep -qx 'assets/capacitor.config.json' <<<\"\$LIST\""

# ONE launcher icon, switchable between the built-in styles: every style (src/platform/iconStyles.json) has its
# <activity-alias> in the manifest and its icon files in the APK. (The binary manifest keeps names as UTF-16 or UTF-8.)
STYLES_JSON="$(dirname "$0")/../src/platform/iconStyles.json"
MANIFEST_BIN="$(mktemp)"; unzip -p "$APK" AndroidManifest.xml > "$MANIFEST_BIN"
in_manifest() { python3 - "$MANIFEST_BIN" "$1" <<'PY'
import sys
data = open(sys.argv[1], 'rb').read(); n = sys.argv[2]
sys.exit(0 if (n.encode('utf-16le') in data or n.encode() in data) else 1)
PY
}
if in_manifest "activity-alias"; then ok "manifest has launcher aliases (activity-alias)"; else bad "manifest has no activity-alias - the launcher icon cannot be switched"; fi
while read -r KEY DEFAULT; do
  CLS="Icon$(python3 -c "print('$KEY'.capitalize())")"
  if in_manifest "$CLS"; then ok "launcher alias .$CLS declared"; else bad "launcher alias .$CLS is missing from the manifest"; fi
  if [ "$KEY" != "$DEFAULT" ]; then
    if [ "$RES_OK" = 1 ]; then
      if res_has "mipmap/ic_launcher_${KEY}" && res_has "mipmap/ic_launcher_${KEY}_round" && res_has "mipmap/ic_launcher_${KEY}_foreground" && res_has "color/ic_launcher_background_${KEY}"; then ok "icon resources of style $KEY are in the APK"; else bad "icon resources of style $KEY are missing from the APK"; fi
    fi
  fi
done < <(python3 -c "import json; c = json.load(open('$STYLES_JSON')); [print(s['key'], c['default']) for s in c['styles']]")
rm -f "$MANIFEST_BIN"

# The bundled page must not depend on any remote script or stylesheet.
INDEX="$(unzip -p "$APK" assets/public/index.html)"
REMOTE="$(grep -oE '<(script|link)[^>]+(src|href)="https?://[^"]+"' <<<"$INDEX" || true)"
if [ -z "$REMOTE" ]; then ok "index.html has no remote script/style dependencies"; else bad "index.html references remote resources: $REMOTE"; fi

# Signature (v2+) must verify.
if "$APKSIGNER" verify --min-sdk-version 24 "$APK" >/dev/null 2>&1; then ok "APK signature verifies"; else bad "APK signature does not verify"; fi

SIZE=$(stat -c%s "$APK")
echo "  INFO  size $(( SIZE / 1024 )) KiB, $(grep -c . <<<"$LIST") entries"
echo "$BADGING" | grep -E "^(sdkVersion|targetSdkVersion|uses-permission)" | sed 's/^/  INFO  /'

if [ "$FAIL" -ne 0 ]; then echo "APK verification FAILED"; exit 1; fi
echo "APK verification passed"
