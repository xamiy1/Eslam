#!/usr/bin/env python3
"""توليد نغمة الأذان المدمجة android/app/src/main/res/raw/adhan_tone.wav

نغمة مُركَّبة (مقام الحجاز على درجة ري عالية) بلا تسجيلات خارجية — تنبيه عند الصلاة
ولشاشة البداية. التشغيل: python3 scripts/make_tone.py
"""
import math, os, struct, wave

SR = 22050
BASE = 587.33  # D5 — طبقة عالية كما طُلب لبداية التطبيق
# (إزاحة نصف درجة من D، عدد النبضات) — لحن تكبيري حجازي مبسّط
PHRASE = [
    (0, 1.0), (0, 1.0), (0, 1.0), (1, 2.0), (0, 1.5), (-1, 0.5), (0, 2.0), (None, 0.5),
    (0, 1.0), (0, 1.0), (0, 1.0), (1, 2.0), (0, 1.5), (-1, 0.5), (0, 2.5), (None, 0.5),
]
FINALE = [(5, 1.0), (5, 1.0), (3, 2.0), (1, 1.5), (0, 0.5), (-1, 0.5), (0, 3.0)]
# عبارة التكبير مرتين ثم خاتمة — نحو 20 ثانية رنيناً كالأذان الحقيقي في افتتاحيته
MELODY = PHRASE + PHRASE + FINALE
BEAT = 0.42

def main():
    frames = bytearray()
    phase = 0.0
    for semi, beats in MELODY:
        n = int(SR * BEAT * beats)
        if semi is None:
            frames += b"\x00\x00" * n
            continue
        freq = BASE * (2 ** (semi / 12.0))
        for i in range(n):
            t = i / SR
            env = min(1.0, i / (SR * 0.04)) * min(1.0, (n - i) / (SR * 0.09))
            env = env ** 0.7
            vib = 1.0 + 0.004 * math.sin(2 * math.pi * 5.0 * t)
            phase += 2 * math.pi * freq * vib / SR
            val = (math.sin(phase) + 0.45 * math.sin(2 * phase) + 0.16 * math.sin(3 * phase)) / 1.61
            val *= 0.5 * env
            frames += struct.pack("<h", int(max(-1.0, min(1.0, val)) * 32767))
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    dest = os.path.join(root, "android/app/src/main/res/raw/adhan_tone.wav")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with wave.open(dest, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(bytes(frames))
    secs = len(frames) / 2 / SR
    print(f"wrote {dest} ({os.path.getsize(dest)} bytes, {secs:.1f}s)")

if __name__ == "__main__":
    main()
