#!/usr/bin/env python3
"""Gives the Android app ONE launcher icon that the user can switch between built-in styles (like Niagram / Morphe).

    python3 scripts/android-icon-aliases.py <AndroidManifest.xml> <res dir>

How it works (the standard Android way to change an app's real home-screen icon):
  * MainActivity loses its own MAIN/LAUNCHER filter, so it is no longer a launcher entry itself;
  * one <activity-alias> per style (src/platform/iconStyles.json) points at MainActivity and carries the
    MAIN/LAUNCHER filter plus that style's icon;
  * only the default style is enabled in the manifest; the app enables exactly one alias at run time
    (PackageManager.setComponentEnabledSetting, see QmNativePlugin.setLauncherIcon).
Explicit starts of MainActivity (widgets, the emulator smoke test) keep working without the filter.
Idempotent: running it twice changes nothing. Fails (exit 1) when the result is not what it should be.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANDROID = "{http://schemas.android.com/apk/res/android}"
LAUNCHER = "android.intent.category.LAUNCHER"


def fail(msg):
    print(f"::error::{msg}", file=sys.stderr)
    sys.exit(1)


def alias_name(key):
    return ".Icon" + key.capitalize()


def res_name(key, default):
    return "ic_launcher" if key == default else f"ic_launcher_{key}"


def alias_xml(key, default, theme):
    ic = res_name(key, default)
    theme_attr = f'\n            android:theme="{theme}"' if theme else ""
    return (
        "        <activity-alias\n"
        f'            android:name="{alias_name(key)}"\n'
        '            android:targetActivity=".MainActivity"\n'
        f'            android:enabled="{"true" if key == default else "false"}"\n'
        '            android:exported="true"\n'
        '            android:label="@string/app_name"\n'
        f'            android:icon="@mipmap/{ic}"\n'
        f'            android:roundIcon="@mipmap/{ic}_round"{theme_attr}>\n'
        "            <intent-filter>\n"
        '                <action android:name="android.intent.action.MAIN" />\n'
        f'                <category android:name="{LAUNCHER}" />\n'
        "            </intent-filter>\n"
        "        </activity-alias>\n"
    )


def transform(text, keys, default):
    if "<activity-alias" in text:
        return text  # already done
    m = re.search(r'<activity\b[^>]*android:name="\.MainActivity"[^>]*>.*?</activity>', text, re.S)
    if not m:
        fail("MainActivity was not found in the manifest - the Capacitor template changed")
    block = m.group(0)
    theme_m = re.search(r'android:theme="([^"]+)"', block.split(">", 1)[0])
    theme = theme_m.group(1) if theme_m else ""
    stripped = re.sub(
        r"[ \t]*<intent-filter>(?:(?!</intent-filter>).)*?" + re.escape(LAUNCHER) + r"(?:(?!</intent-filter>).)*?</intent-filter>[ \t]*\n?",
        "",
        block,
        flags=re.S,
    )
    if stripped == block:
        fail("MainActivity has no LAUNCHER intent filter to move - the Capacitor template changed")
    aliases = "\n" + "\n".join(alias_xml(k, default, theme) for k in keys)
    return text[: m.start()] + stripped + aliases + text[m.end():]


def validate(manifest, res, keys, default):
    root = ET.parse(manifest).getroot()
    app = root.find("application")
    if app is None:
        fail("manifest has no <application>")
    main = next((a for a in app.findall("activity") if a.get(ANDROID + "name") == ".MainActivity"), None)
    if main is None:
        fail("MainActivity is missing")
    for f in main.findall("intent-filter"):
        if any(c.get(ANDROID + "name") == LAUNCHER for c in f.findall("category")):
            fail("MainActivity is still a launcher entry itself - the user would see two icons")
    aliases = app.findall("activity-alias")
    names = [a.get(ANDROID + "name") for a in aliases]
    if sorted(names) != sorted(alias_name(k) for k in keys):
        fail(f"launcher aliases {names} do not match the styles {keys}")
    enabled = [a.get(ANDROID + "name") for a in aliases if a.get(ANDROID + "enabled") != "false"]
    if enabled != [alias_name(default)]:
        fail(f"exactly the default alias must be enabled in the manifest, found {enabled}")
    for a in aliases:
        if a.get(ANDROID + "targetActivity") != ".MainActivity":
            fail(f"{a.get(ANDROID + 'name')} does not target MainActivity")
        launchers = [c for f in a.findall("intent-filter") for c in f.findall("category") if c.get(ANDROID + "name") == LAUNCHER]
        if len(launchers) != 1:
            fail(f"{a.get(ANDROID + 'name')} must have exactly one LAUNCHER filter")
    res = Path(res)
    for k in keys:
        base = res_name(k, default)
        for d in ("mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"):
            for suffix in ("", "_round", "_foreground"):
                if not (res / f"mipmap-{d}" / f"{base}{suffix}.png").is_file():
                    fail(f"icon file missing: mipmap-{d}/{base}{suffix}.png")
        if k != default:
            for suffix in ("", "_round"):
                if not (res / "mipmap-anydpi-v26" / f"{base}{suffix}.xml").is_file():
                    fail(f"adaptive icon missing: mipmap-anydpi-v26/{base}{suffix}.xml")
    colors = (res / "values" / "ic_launcher_styles.xml").read_text()
    for k in keys:
        if k != default and f'name="ic_launcher_background_{k}"' not in colors:
            fail(f"background colour of style {k} is missing")
        if f"<item>{k}</item>" not in colors:
            fail(f"style {k} is missing in the native style list")


def main():
    if len(sys.argv) != 3:
        fail("usage: android-icon-aliases.py <AndroidManifest.xml> <res dir>")
    manifest, res = Path(sys.argv[1]), sys.argv[2]
    cfg = json.loads((ROOT / "src" / "platform" / "iconStyles.json").read_text())
    keys = [s["key"] for s in cfg["styles"]]
    default = cfg["default"]
    text = manifest.read_text()
    new = transform(text, keys, default)
    if new != text:
        manifest.write_text(new)
    validate(manifest, res, keys, default)
    print(f"Launcher icon styles: {len(keys)} aliases, default '{default}' enabled, MainActivity is not a launcher entry")


main()
