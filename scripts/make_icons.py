#!/usr/bin/env python3
"""توليد أيقونات التطبيق v2: مسجد ذهبي (قبة وهلال ومآذن) بخط أنيق على خلفية زمردية متدرجة.

الاستخدام:  pip install pillow && python3 scripts/make_icons.py
المخرجات: public/icons/*.png + android/.../mipmap-*/ic_launcher*.png + شاشات البداية splash.png
"""
import math
import os

from PIL import Image, ImageDraw

GOLD = (232, 199, 102, 255)
EMERALD_TOP = (16, 96, 74)
EMERALD_BOT = (5, 32, 24)


def star_points(cx, cy, r_outer, r_inner, points=8, rotation=-math.pi / 2):
    pts = []
    for i in range(points * 2):
        r = r_outer if i % 2 == 0 else r_inner
        a = rotation + i * math.pi / points
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def _crescent(draw_layer, cx, cy, r, cut_dx, cut_dy, cut_r, fill):
    """يرسم هلالاً على طبقة RGBA عبر قناع الشفافية."""
    layer = Image.new("RGBA", draw_layer.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill)
    mask = layer.split()[3].copy()
    md = ImageDraw.Draw(mask)
    md.ellipse([cx + cut_dx - cut_r, cy + cut_dy - cut_r, cx + cut_dx + cut_r, cy + cut_dy + cut_r], fill=0)
    layer.putalpha(mask)
    draw_layer.alpha_composite(layer)


def make_icon(size: int, with_bg: bool = True) -> Image.Image:
    s = size / 1024.0

    def P(x, y):
        return (x * s, y * s)

    def R(x0, y0, x1, y1):
        return [x0 * s, y0 * s, x1 * s, y1 * s]

    overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # إطار دائري رفيع
    d.ellipse(R(72, 72, 952, 952), outline=GOLD, width=max(2, int(6 * s)))


    # هلال القبة مع سارية
    d.rectangle(R(507, 268, 517, 338), fill=GOLD)
    _crescent(overlay, 512 * s, 222 * s, 44 * s, 19 * s, -9 * s, 37 * s, GOLD)
    d.polygon(star_points(562 * s, 184 * s, 16 * s, 6 * s, points=4), fill=GOLD)

    # القبة البصلية
    dome_right = [(512, 330), (552, 378), (590, 432), (618, 492), (632, 552), (634, 618)]
    dome_left = [(1024 - x, y) for x, y in reversed(dome_right[1:])]
    dome_pts = [P(x, y) for x, y in dome_right] + [P(x, y) for x, y in dome_left]
    d.polygon(dome_pts, fill=GOLD)

    # الطبل والكورنيش وجسم المسجد
    d.rectangle(R(340, 618, 684, 664), fill=GOLD)          # drum
    d.rectangle(R(312, 664, 712, 690), fill=GOLD)          # cornice
    d.rectangle(R(320, 690, 704, 802), fill=GOLD)          # body

    # المآذن
    for cx in (205, 819):
        d.rectangle(R(cx - 16, 398, cx + 16, 802), fill=GOLD)                 # shaft
        d.rectangle(R(cx - 27, 502, cx + 27, 518), fill=GOLD)                 # balcony 1
        d.rectangle(R(cx - 27, 646, cx + 27, 662), fill=GOLD)                 # balcony 2
        d.polygon([P(cx, 334), P(cx - 25, 404), P(cx + 25, 404)], fill=GOLD)  # cap
        d.ellipse(R(cx - 8, 316, cx + 8, 334), fill=GOLD)                     # finial ball

    # خط الأرض
    d.rectangle(R(262, 802, 762, 814), fill=GOLD)
    d.rectangle(R(320, 826, 704, 834), fill=GOLD)

    # قصّ باب مقوّس في جسم المسجد
    mask = overlay.split()[3].copy()
    md = ImageDraw.Draw(mask)
    md.rectangle(R(480, 724, 544, 803), fill=0)
    md.ellipse(R(480, 692, 544, 756), fill=0)
    overlay.putalpha(mask)
    d = ImageDraw.Draw(overlay)

    if not with_bg:
        return overlay

    # خلفية متدرجة زمردية مع توهج مركزي خفيف
    img = Image.new("RGB", (size, size), EMERALD_TOP)
    px = img.load()
    for y in range(size):
        t = y / max(size - 1, 1)
        col = tuple(int(EMERALD_TOP[c] + (EMERALD_BOT[c] - EMERALD_TOP[c]) * t) for c in range(3))
        for x in range(size):
            px[x, y] = col
    img = img.convert("RGBA")
    img.alpha_composite(overlay)
    return img


def make_splash(width, height):
    """شاشة بداية زمردية بأيقونة التطبيق (الشعار فقط) في المنتصف."""
    img = Image.new("RGB", (width, height), EMERALD_BOT)
    px = img.load()
    for y in range(height):
        t = y / max(height - 1, 1)
        col = tuple(int(EMERALD_TOP[c] + (EMERALD_BOT[c] - EMERALD_TOP[c]) * t) for c in range(3))
        for x in range(width):
            px[x, y] = col
    img = img.convert("RGBA")
    s = int(min(width, height) * 0.5)
    icon = make_icon(1024, with_bg=False).resize((s, s), Image.LANCZOS)
    img.alpha_composite(icon, ((width - s) // 2, (height - s) // 2))
    return img


def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)
    print("wrote", path)


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    for name, size in densities.items():
        icon = make_icon(size)
        legacy = os.path.join(root, "android/app/src/main/res", f"mipmap-{name}", "ic_launcher.png")
        if os.path.isdir(os.path.dirname(legacy)):
            save(icon, legacy)
            save(icon, legacy.replace("ic_launcher.png", "ic_launcher_round.png"))
            # أيقونة تكيّفية: الشعار فقط (بلا خلفية) في منطقة الأمان المركزية
            fg = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            inner = make_icon(int(size * 0.66), with_bg=False)
            off = (size - inner.width) // 2
            fg.alpha_composite(inner, (off, off))
            save(fg, legacy.replace("ic_launcher.png", "ic_launcher_foreground.png"))
    for size in (192, 512, 1024):
        save(make_icon(size), os.path.join(root, "public/icons", f"icon-{size}.png"))
    import glob as _glob
    for splash_path in _glob.glob(os.path.join(root, "android/app/src/main/res", "drawable-*/splash.png")):
        with Image.open(splash_path) as existing:
            save(make_splash(existing.width, existing.height), splash_path)


if __name__ == "__main__":
    main()
