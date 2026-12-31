#!/usr/bin/env python3
"""إعادة توليد ملف القرآن المدمج public/data/quran.json من قاعدة بيانات Tanzil.

المصدر: حزمة npm ‏`quran` (نص عثماني عن مصحف المدينة) — ملفها data/qurandb (SQLite).
خطوات إعادة التوليد:
    mkdir /tmp/q && cd /tmp/q && npm pack quran@0.0.9 && tar xzf quran-0.0.9.tgz
    python3 scripts/generate_quran.py /tmp/q/package/data/qurandb

المخرج: JSON مدمج (~1.4MB) فيه السور الـ114 وآياتها الـ6236 ومواضع بدايات الأجزاء.
"""
import json
import os
import sqlite3
import sys


def main() -> None:
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    db_path = sys.argv[1]
    con = sqlite3.connect(db_path)
    cur = con.cursor()

    ayas: dict[int, list[str]] = {}
    for chapter, _verse, text in cur.execute("SELECT chapter, verse, ar FROM ar ORDER BY chapter, verse"):
        ayas.setdefault(chapter, []).append(text)

    surahs = []
    for count, arname, tname, enname, typ, sid in cur.execute(
        "SELECT ayas, arname, tname, enname, type, id FROM chapters ORDER BY id"
    ):
        surahs.append({
            "id": sid,
            "name": arname,
            "translit": tname,
            "meaning": enname,
            "type": "مكية" if typ == "Meccan" else "مدنية",
            "ayasCount": count,
            "ayas": ayas.get(sid, []),
        })

    juz = cur.execute("SELECT surah, ayah, id FROM juz WHERE id IS NOT NULL ORDER BY id").fetchall()
    out = {
        "source": "Tanzil Uthmani text via npm quran package (6236 ayahs)",
        "juzStarts": [{"surah": s, "ayah": a, "juz": j} for s, a, j in juz],
        "surahs": surahs,
    }

    total = sum(len(s["ayas"]) for s in surahs)
    assert len(surahs) == 114, f"عدد السور: {len(surahs)}"
    assert total == 6236, f"عدد الآيات: {total}"

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    dest = os.path.join(root, "public/data/quran.json")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {dest} ({os.path.getsize(dest)} bytes, {total} ayahs)")


if __name__ == "__main__":
    main()
