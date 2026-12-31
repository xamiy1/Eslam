#!/usr/bin/env python3
"""توليد الترجمة الإنجليزية المدمجة public/data/translation-en.json من قاعدة بيانات Tanzil.

المصدر: حزمة npm ‏`quran` — جدول en (ترجمة M.H. Shakir)، نفس مصدر generate_quran.py.
الاستخدام: python3 scripts/generate_translation.py /tmp/q/package/data/qurandb
المخرج: {"translator": "shakir", "surahs": [[ayah1_en, ...], ...]} — 114 سورة و6236 آية.
"""
import json, os, sqlite3, sys

def main():
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(1)
    con = sqlite3.connect(sys.argv[1]); cur = con.cursor()
    rows = cur.execute("SELECT chapter, verse, en FROM en ORDER BY chapter, verse").fetchall()
    translators = [r[0] for r in cur.execute("SELECT DISTINCT translator FROM en")]
    surahs = []
    for ch in range(1, 115):
        surahs.append([txt for c, _v, txt in rows if c == ch])
    total = sum(len(s) for s in surahs)
    assert total == 6236, f"total ayahs: {total}"
    out = {"translator": translators[0] if translators else "shakir", "surahs": surahs}
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    dest = os.path.join(root, "public/data/translation-en.json")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"wrote {dest} ({os.path.getsize(dest)} bytes, translator={out['translator']})")

if __name__ == "__main__":
    main()
