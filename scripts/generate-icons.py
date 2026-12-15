#!/usr/bin/env python3
"""Regenerates every app icon from one parametric design (no font or external asset needed).

    pip install pillow && python3 scripts/generate-icons.py

The icon styles (colours, names) live in ONE file, src/platform/iconStyles.json. Add a style there and re-run.

Outputs
  public/icons/*                         PWA icons (any + maskable), Apple touch icon, favicon  (= the "classic" style)
  public/icons/launcher/<key>-*.png      the art of every style, for the app header, the web-app icon and the picker
  android-res/mipmap-*/                  Android legacy, round and adaptive-foreground launcher icons
                                         (classic keeps the plain ic_launcher* names, every other style is ic_launcher_<key>*)
  android-res/mipmap-anydpi-v26/         adaptive-icon XML of every non-classic style
  android-res/values/                    adaptive-icon background colours + the style list the native code reads
Replace the artwork by editing draw_glyph() or by dropping your own PNGs over the generated files.
"""
from pathlib import Path
from PIL import Image, ImageDraw
import json
import math

ROOT = Path(__file__).resolve().parent.parent
SS = 4  # supersampling factor for crisp anti-aliased edges
CONFIG = json.loads((ROOT / "src" / "platform" / "iconStyles.json").read_text())
STYLES = CONFIG["styles"]
DEFAULT_KEY = CONFIG["default"]


def vgrad(size, top, bottom):
    w, h = size
    img = Image.new("RGB", size)
    px = img.load()
    for y in range(h):
        t = y / max(1, h - 1)
        row = tuple(round(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        for x in range(w):
            px[x, y] = row
    return img


def glyph_mask(n, diameter):
    """Mask of a 'Q' ring with tail. `diameter` is the ring's diameter as a fraction of the canvas."""
    m = Image.new("L", (n, n), 0)
    d = ImageDraw.Draw(m)
    c = n / 2
    r = diameter * n / 2
    stroke = r * 0.30
    d.ellipse([c - r, c - r, c + r, c + r], fill=255)
    d.ellipse([c - r + stroke, c - r + stroke, c + r - stroke, c + r - stroke], fill=0)
    # tail pointing down-right
    a = math.radians(45)
    x0, y0 = c + math.cos(a) * r * 0.55, c + math.sin(a) * r * 0.55
    x1, y1 = c + math.cos(a) * r * 1.22, c + math.sin(a) * r * 1.22
    w = stroke * 0.95
    d.line([x0, y0, x1, y1], fill=255, width=round(w))
    for (x, y) in ((x0, y0), (x1, y1)):
        d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=255)
    return m


def check_mask(n, diameter):
    m = Image.new("L", (n, n), 0)
    d = ImageDraw.Draw(m)
    c = n / 2
    r = diameter * n / 2
    w = round(r * 0.20)
    pts = [(c - r * 0.34, c + r * 0.02), (c - r * 0.08, c + r * 0.30), (c + r * 0.38, c - r * 0.26)]
    d.line(pts, fill=255, width=w, joint="curve")
    for (x, y) in (pts[0], pts[-1]):
        d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=255)
    return m


def compose(px, mode, style):
    """mode: tile | maskable | foreground | round"""
    n = px * SS
    diameter = {"tile": 0.52, "maskable": 0.44, "foreground": 0.40, "round": 0.50}[mode]
    if mode == "foreground":
        base = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    else:
        base = vgrad((n, n), tuple(style["bgTop"]), tuple(style["bgBottom"])).convert("RGBA")

    glyph = vgrad((n, n), tuple(style["glyphTop"]), tuple(style["glyphBottom"])).convert("RGBA")
    base.paste(glyph, (0, 0), glyph_mask(n, diameter))
    check = Image.new("RGBA", (n, n), tuple(style["check"]) + (255,))
    base.paste(check, (0, 0), check_mask(n, diameter))

    if mode == "tile":
        mask = Image.new("L", (n, n), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, n - 1, n - 1], radius=round(n * 0.22), fill=255)
        out = Image.new("RGBA", (n, n), (0, 0, 0, 0))
        out.paste(base, (0, 0), mask)
        base = out
    elif mode == "round":
        mask = Image.new("L", (n, n), 0)
        ImageDraw.Draw(mask).ellipse([0, 0, n - 1, n - 1], fill=255)
        out = Image.new("RGBA", (n, n), (0, 0, 0, 0))
        out.paste(base, (0, 0), mask)
        base = out
    return base.resize((px, px), Image.LANCZOS)


def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)
    print("wrote", path.relative_to(ROOT))


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print("wrote", path.relative_to(ROOT))


def res_name(key):
    """Android resource base name: the default style keeps the plain Capacitor name."""
    return "ic_launcher" if key == DEFAULT_KEY else f"ic_launcher_{key}"


def adaptive_xml(key):
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        f'    <background android:drawable="@color/ic_launcher_background_{key}"/>\n'
        f'    <foreground android:drawable="@mipmap/ic_launcher_{key}_foreground"/>\n'
        '</adaptive-icon>\n'
    )


def main():
    keys = [s["key"] for s in STYLES]
    assert DEFAULT_KEY in keys and len(set(keys)) == len(keys), "iconStyles.json: default must exist, keys must be unique"
    classic = next(s for s in STYLES if s["key"] == DEFAULT_KEY)
    pub = ROOT / "public" / "icons"
    save(compose(192, "tile", classic), pub / "icon-192.png")
    save(compose(512, "tile", classic), pub / "icon-512.png")
    save(compose(512, "maskable", classic), pub / "icon-maskable-512.png")
    save(compose(180, "maskable", classic), pub / "apple-touch-icon.png")
    save(compose(32, "tile", classic), pub / "favicon-32.png")

    # The art of every style for the app itself (header brand mark, favicon, web-app manifest, the picker)
    for style in STYLES:
        k = style["key"]
        save(compose(192, "tile", style), pub / "launcher" / f"{k}-192.png")
        save(compose(512, "tile", style), pub / "launcher" / f"{k}-512.png")
        save(compose(512, "maskable", style), pub / "launcher" / f"{k}-maskable-512.png")
        save(compose(180, "maskable", style), pub / "launcher" / f"{k}-180.png")

    # Android: legacy launcher icons (48dp) and adaptive foreground (108dp) per density
    densities = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
    for style in STYLES:
        base = res_name(style["key"])
        for name, scale in densities.items():
            d = ROOT / "android-res" / f"mipmap-{name}"
            save(compose(round(48 * scale), "tile", style), d / f"{base}.png")
            save(compose(round(48 * scale), "round", style), d / f"{base}_round.png")
            save(compose(round(108 * scale), "foreground", style), d / f"{base}_foreground.png")
        if style["key"] != DEFAULT_KEY:  # the default style uses the adaptive XML that Capacitor's template already has
            any_dpi = ROOT / "android-res" / "mipmap-anydpi-v26"
            write(any_dpi / f"{base}.xml", adaptive_xml(style["key"]))
            write(any_dpi / f"{base}_round.xml", adaptive_xml(style["key"]))

    values = ROOT / "android-res" / "values"
    write(
        values / "ic_launcher_background.xml",
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        f'    <color name="ic_launcher_background">{classic["adaptiveBg"]}</color>\n</resources>\n',
    )
    # Per-style background colours + the list the native code reads (so Java never carries its own copy)
    lines = ['<?xml version="1.0" encoding="utf-8"?>', "<resources>"]
    for style in STYLES:
        if style["key"] != DEFAULT_KEY:
            lines.append(f'    <color name="ic_launcher_background_{style["key"]}">{style["adaptiveBg"]}</color>')
    lines.append(f'    <string name="rj_icon_default" translatable="false">{DEFAULT_KEY}</string>')
    lines.append('    <string-array name="rj_icon_keys" translatable="false">')
    for style in STYLES:
        lines.append(f'        <item>{style["key"]}</item>')
    lines.append("    </string-array>")
    lines.append("</resources>")
    write(values / "ic_launcher_styles.xml", "\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
