#!/usr/bin/env python3
"""توليد أيقونات التطبيق (نجمة ثمانية وهلال ذهبي على خلفية زمردية) بأحجام أندرويد وPWA.

الاستخدام:  pip install pillow && python3 scripts/make_icons.py
المخرجات: public/icons/*.png  +  android/app/src/main/res/mipmap-*/ic_launcher*.png
"""
import math
import os

from PIL import Image, ImageDraw

GOLD = (232, 199, 102, 255)
EMERALD_TOP = (14, 90, 67)
EMERALD_BOT = (6, 35, 27)


def star_points(cx, cy, r_outer, r_inner, points=8, rotation=-math.pi / 2):
    pts = []
    for i in range(points * 2):
        r = r_outer if i % 2 == 0 else r_inner
        a = rotation + i * math.pi / points
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def make_icon(size: int) -> Image.Image:
    # تدرّج زمردي عمودي
    img = Image.new("RGB", (size, size), EMERALD_TOP)
    px = img.load()
    for y in range(size):
        t = y / max(size - 1, 1)
        col = tuple(int(EMERALD_TOP[c] + (EMERALD_BOT[c] - EMERALD_TOP[c]) * t) for c in range(3))
        for x in range(size):
            px[x, y] = col

    overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    cx = cy = size / 2
    # النجمة الثمانية الخارجية
    draw.polygon(star_points(cx, cy, size * 0.46, size * 0.27), fill=GOLD)
    # دائرة داخلية زمردية
    r_in = size * 0.165
    draw.ellipse([cx - r_in, cy - r_in, cx + r_in, cy + r_in], fill=EMERALD_TOP + (255,))
    # الهلال: دائرة ذهبية تُقصّ منها دائرة مزاحة بقناع
    crescent = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cd = ImageDraw.Draw(crescent)
    cr = size * 0.115
    cd.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=GOLD)
    # قصّ الجزء المزاح من قناع الشفافية ذاته (لا من قناع أبيض كامل)
    mask = crescent.split()[3].copy()
    md = ImageDraw.Draw(mask)
    ox, oy = cx + cr * 0.55, cy - cr * 0.25
    cr2 = cr * 0.88
    md.ellipse([ox - cr2, oy - cr2, ox + cr2, oy + cr2], fill=0)
    crescent.putalpha(mask)
    overlay.alpha_composite(crescent)

    img_rgba = img.convert("RGBA")
    img_rgba.alpha_composite(overlay)
    return img_rgba


def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)
    print("wrote", path)


def make_splash(width, height):
    """شاشة بداية زمردية بأيقونة التطبيق في المنتصف."""
    base = make_icon(1024)
    img = Image.new("RGB", (width, height), EMERALD_BOT)
    px = img.load()
    for y in range(height):
        tt = y / max(height - 1, 1)
        col = tuple(int(EMERALD_TOP[c] + (EMERALD_BOT[c] - EMERALD_TOP[c]) * tt) for c in range(3))
        for x in range(width):
            px[x, y] = col
    img = img.convert("RGBA")
    s = int(min(width, height) * 0.44)
    icon = base.resize((s, s), Image.LANCZOS)
    img.alpha_composite(icon, ((width - s) // 2, (height - s) // 2))
    return img


def main():
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    densities = {
        "mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192,
    }
    for name, size in densities.items():
        icon = make_icon(size)
        legacy = os.path.join(root, "android/app/src/main/res", f"mipmap-{name}", "ic_launcher.png")
        if os.path.isdir(os.path.dirname(legacy)):
            save(icon, legacy)
            save(icon, legacy.replace("ic_launcher.png", "ic_launcher_round.png"))
            # أيقونة تكيّفية: المحتوى في منطقة الأمان المركزية (66%) على شفاف
            fg_size = max(1, int(size * 1.0))
            fg = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
            inner = make_icon(int(size * 0.66))
            off = (fg_size - inner.width) // 2
            fg.alpha_composite(inner, (off, off))
            save(fg, legacy.replace("ic_launcher.png", "ic_launcher_foreground.png"))
    for size in (192, 512, 1024):
        save(make_icon(size), os.path.join(root, "public/icons", f"icon-{size}.png"))
    # شاشات البداية لمشروع أندرويد إن وُجد
    import glob as _glob
    for splash_path in _glob.glob(os.path.join(root, "android/app/src/main/res", "drawable-*/splash.png")):
        with Image.open(splash_path) as existing:
            save(make_splash(existing.width, existing.height), splash_path)


if __name__ == "__main__":
    main()
