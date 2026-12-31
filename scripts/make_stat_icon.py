#!/usr/bin/env python3
"""توليد أيقونة الإشعار الصغيرة (جرس أبيض PNG) بكل الكثافات — PNG آمن للإشعارات على كل الأجهزة."""
from PIL import Image, ImageDraw
import pathlib

S = 384  # مساحة عمل فائقة الدقة ثم تصغير
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
W = (255, 255, 255, 255)
# مقبض علوي
d.ellipse([174, 34, 210, 70], fill=W)
# قبة الجرس
d.pieslice([92, 58, 292, 238], start=180, end=360, fill=W)
# جسم الجرس (يتسع للأسفل)
d.polygon([(112, 168), (272, 168), (298, 296), (86, 296)], fill=W)
# إطار سفلي مستدير
d.rounded_rectangle([74, 282, 310, 326], radius=22, fill=W)
# لسان الجرس
d.ellipse([168, 330, 216, 378], fill=W)

base = pathlib.Path("android/app/src/main/res")
densities = {
    "drawable-mdpi": 24,
    "drawable-hdpi": 36,
    "drawable-xhdpi": 48,
    "drawable-xxhdpi": 72,
    "drawable-xxxhdpi": 96,
    "drawable": 48,
}
for folder, size in densities.items():
    out_dir = base / folder
    out_dir.mkdir(parents=True, exist_ok=True)
    out = img.resize((size, size), Image.LANCZOS)
    out.save(out_dir / "ic_stat_eslam.png")
    print("wrote", out_dir / "ic_stat_eslam.png", f"{size}x{size}")
