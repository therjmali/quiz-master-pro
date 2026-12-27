#!/usr/bin/env python3
"""Regenerates every app icon from layered artwork.

    pip install pillow && python3 scripts/generate-icons.py

Sources (nothing else is hand-edited):
  src/platform/iconStyles.json     the list of styles; "art" names the artwork folder, "default" the real app icon
  assets/icon-art/<art>/           background.png, foreground.png, monochrome.png, mini.png
                                   (1024 px = the 108 dp adaptive-icon canvas, artwork inside the 66 dp safe circle)
Outputs
  public/icons/*, public/favicon.svg       PWA, Apple touch and browser icons of the default style
  public/icons/launcher/<key>-*.png        art of every style, for the app header, web-app icon and picker
  android-res/mipmap-*/                    legacy, round and adaptive (background/foreground/monochrome) layers
  android-res/values/, drawable/           background colours, style list, splash themes
  index.html                               colour of the instant web splash
pngquant is used to shrink the PNG files when it is installed; without it they are only larger.
"""
import base64
import io
import json
import re
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
EXTRA_FIELDS = ["#B4452B", "#10101C"]  # gallery-colour splash fields that must keep existing
XML = '<?xml version="1.0" encoding="utf-8"?>\n'


# ------------------------------------------------------------------ images
def resize(img, px):
    return img.convert("RGBa").resize((px, px), Image.LANCZOS).convert("RGBA")


def crop(img, dp):
    """Central `dp` x `dp` of the 108 dp canvas."""
    side = round(img.width * dp / 108)
    o = (img.width - side) // 2
    return img.crop((o, o, o + side, o + side))


def masked(img, px, shape):
    out = resize(crop(img, 72), px)
    big = px * 4
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    if shape == "round":
        draw.ellipse([0, 0, big - 1, big - 1], fill=255)
    else:
        draw.rounded_rectangle([0, 0, big - 1, big - 1], radius=round(big * 0.22), fill=255)
    mask = mask.resize((px, px), Image.LANCZOS)
    alpha = Image.composite(out.getchannel("A"), Image.new("L", out.size, 0), mask)
    out.putalpha(alpha)
    return out


def opaque(img, px, dp):
    return resize(crop(img, dp), px).convert("RGB")


def render(art_dir):
    """Every size of one artwork, as {name: PIL image or SVG text}."""
    art = {n: Image.open(Path(art_dir) / f"{n}.png").convert("RGBA")
           for n in ("background", "foreground", "monochrome", "mini")}
    full = art["background"].copy()
    full.alpha_composite(art["foreground"])
    out = {
        "web-192": masked(full, 192, "tile"),
        "web-512": masked(full, 512, "tile"),
        "web-180": opaque(full, 180, 80),
        "web-maskable-512": opaque(full, 512, 84),
        "favicon-32": masked(art["mini"], 32, "tile"),
    }
    buf = io.BytesIO()
    masked(art["mini"], 96, "tile").save(buf, "PNG", optimize=True)
    out["favicon.svg"] = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">'
        f'<image width="96" height="96" href="data:image/png;base64,{base64.b64encode(buf.getvalue()).decode()}"/></svg>\n'
    )
    for density, scale in DENSITIES.items():
        small, layer = round(48 * scale), round(108 * scale)
        out[f"{density}-legacy"] = masked(full, small, "tile")
        out[f"{density}-round"] = masked(full, small, "round")
        out[f"{density}-foreground"] = resize(art["foreground"], layer)
        out[f"{density}-background"] = resize(art["background"], layer).convert("RGB")
        out[f"{density}-monochrome"] = resize(art["monochrome"], layer)
    return out


def save(obj, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(obj, str):
        path.write_text(obj, encoding="utf-8")
        return
    obj.save(path, "PNG", optimize=True)
    if shutil.which("pngquant"):
        # exit codes 98 / 99 = "kept the original" - both are fine
        subprocess.run(["pngquant", "--quality", "88-100", "--speed", "1", "--strip", "--skip-if-larger",
                        "--force", "--output", str(path), "--", str(path)], check=False)


# ------------------------------------------------------------------ plan
def res_name(cfg, key):
    """Android resource base name: the default style keeps the plain Capacitor name."""
    return "ic_launcher" if key == cfg["default"] else f"ic_launcher_{key}"


def image_plan(cfg):
    """[(destination relative to the repo, art folder, render name), ...]"""
    plan = []
    for style in cfg["styles"]:
        key, art = style["key"], style["art"]
        for dest, name in (("192", "web-192"), ("512", "web-512"), ("180", "web-180"), ("maskable-512", "web-maskable-512")):
            plan.append((f"public/icons/launcher/{key}-{dest}.png", art, name))
        base = res_name(cfg, key)
        for density in DENSITIES:
            for suffix, name in (("", "legacy"), ("_round", "round"), ("_foreground", "foreground"),
                                 ("_background", "background"), ("_monochrome", "monochrome")):
                plan.append((f"android-res/mipmap-{density}/{base}{suffix}.png", art, f"{density}-{name}"))
    art = next(s["art"] for s in cfg["styles"] if s["key"] == cfg["default"])
    for dest, name in (("icons/icon-192.png", "web-192"), ("icons/icon-512.png", "web-512"),
                       ("icons/icon-maskable-512.png", "web-maskable-512"), ("icons/apple-touch-icon.png", "web-180"),
                       ("icons/favicon-32.png", "favicon-32"), ("favicon.svg", "favicon.svg")):
        plan.append((f"public/{dest}", art, name))
    return plan


# ------------------------------------------------------------------ Android XML
def _mix(a, b, t):
    return "#" + "".join(f"{round(int(a[i:i + 2], 16) * (1 - t) + b[i // 2] * t):02X}" for i in (1, 3, 5))


def _is_light(hexcolour):
    r, g, b = (int(hexcolour[i:i + 2], 16) for i in (1, 3, 5))
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150


def adaptive_xml(base):
    return (
        XML + '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        f'    <background android:drawable="@mipmap/{base}_background"/>\n'
        f'    <foreground android:drawable="@mipmap/{base}_foreground"/>\n'
        f'    <monochrome android:drawable="@mipmap/{base}_monochrome"/>\n'
        "</adaptive-icon>\n"
    )


def splash_styles(cfg):
    lines = [XML + "<resources>",
             "    <!-- Generated by scripts/generate-icons.py. Cold-start splash themes (Android 13+ setSplashScreenTheme). -->"]
    for s in cfg["styles"]:
        key, bg = s["key"], s["adaptiveBg"]
        default = key == cfg["default"]
        colour = bg if default else f"@color/ic_launcher_background_{key}"
        lines += [f'    <style name="QmLaunch_{key}" parent="AppTheme.NoActionBarLaunch">',
                  f'        <item name="windowSplashScreenBackground">{colour}</item>',
                  f'        <item name="windowSplashScreenAnimatedIcon">@mipmap/{res_name(cfg, key)}_foreground</item>',
                  f'        <item name="windowSplashScreenIconBackgroundColor">{colour}</item>']
        if default:
            lines.append('        <item name="android:background">@drawable/rj_splash</item>')
        if _is_light(bg):
            lines.append('        <item name="android:windowLightStatusBar">true</item>')
        lines.append("    </style>")
    lines += ["", "    <!-- Colour-only splash fields for user-uploaded gallery app icons -->"]
    for c in dict.fromkeys([s["adaptiveBg"].upper() for s in cfg["styles"]] + EXTRA_FIELDS):
        lines += [f'    <style name="QmField_{c[1:]}" parent="AppTheme.NoActionBarLaunch">',
                  f'        <item name="windowSplashScreenBackground">{c}</item>',
                  '        <item name="windowSplashScreenAnimatedIcon">@drawable/rj_splash_blank</item>',
                  f'        <item name="windowSplashScreenIconBackgroundColor">{c}</item>',
                  f'        <item name="android:background">{c}</item>',
                  "    </style>"]
    return "\n".join(lines + ["</resources>"]) + "\n"


def text_files(cfg):
    """{destination relative to the repo: text} for every generated XML file."""
    default = next(s for s in cfg["styles"] if s["key"] == cfg["default"])
    files = {}
    for s in cfg["styles"]:
        base = res_name(cfg, s["key"])
        for suffix in ("", "_round"):
            files[f"android-res/mipmap-anydpi-v26/{base}{suffix}.xml"] = adaptive_xml(base)

    files["android-res/values/ic_launcher_background.xml"] = (
        XML + f'<resources>\n    <color name="ic_launcher_background">{default["adaptiveBg"]}</color>\n</resources>\n')
    lines = [XML + "<resources>"]
    lines += [f'    <color name="ic_launcher_background_{s["key"]}">{s["adaptiveBg"]}</color>'
              for s in cfg["styles"] if s["key"] != cfg["default"]]
    lines.append(f'    <string name="rj_icon_default" translatable="false">{cfg["default"]}</string>')
    lines.append('    <string-array name="rj_icon_keys" translatable="false">')
    lines += [f'        <item>{s["key"]}</item>' for s in cfg["styles"]]
    lines += ["    </string-array>", "</resources>"]
    files["android-res/values/ic_launcher_styles.xml"] = "\n".join(lines) + "\n"
    files["android-res/values/rj_splash_styles.xml"] = splash_styles(cfg)

    bg = default["adaptiveBg"]
    files["android-res/drawable/rj_splash.xml"] = (
        XML + '<layer-list xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <item>\n        <shape android:shape="rectangle">\n            <gradient\n'
        '                android:angle="270"\n'
        f'                android:startColor="{_mix(bg, default["bgTop"], 0.2)}"\n'
        f'                android:endColor="{_mix(bg, default["bgBottom"], 0.5)}" />\n'
        "        </shape>\n    </item>\n    <item\n"
        '        android:width="168dp"\n        android:height="168dp"\n        android:gravity="center">\n'
        '        <bitmap\n            android:gravity="fill"\n            android:src="@mipmap/ic_launcher_foreground" />\n'
        "    </item>\n</layer-list>\n")
    return files


def web_splash(html, cfg):
    """Colour the instant splash of index.html like the default icon."""
    bg = next(s for s in cfg["styles"] if s["key"] == cfg["default"])["adaptiveBg"]
    ink = "#111827" if _is_light(bg) else "#f8fafc"
    html = re.sub(r"(#rj-splash\{[^}]*?background:)#[0-9A-Fa-f]{6};color:#[0-9A-Fa-f]{6}", rf"\g<1>{bg};color:{ink}", html)
    return re.sub(r"var bg='#[0-9A-Fa-f]{6}'", f"var bg='{bg}'", html)


def main():
    cfg = json.loads((ROOT / "src" / "platform" / "iconStyles.json").read_text())
    keys = [s["key"] for s in cfg["styles"]]
    assert cfg["default"] in keys and len(set(keys)) == len(keys), "iconStyles.json: default must exist, keys must be unique"
    cache = {}
    for dest, art, name in image_plan(cfg):
        if art not in cache:
            cache[art] = render(ROOT / "assets" / "icon-art" / art)
        save(cache[art][name], ROOT / dest)
    for dest, text in text_files(cfg).items():
        save(text, ROOT / dest)
    index = ROOT / "index.html"
    index.write_text(web_splash(index.read_text(encoding="utf-8"), cfg), encoding="utf-8")
    print(f"Icons written for {len(keys)} styles; default artwork: "
          f"{next(s['art'] for s in cfg['styles'] if s['key'] == cfg['default'])}")


if __name__ == "__main__":
    main()
