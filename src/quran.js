/* القرآن الكريم — تحميل البيانات المدمجة (نص عثماني، Tanzil) وعرض السور والبحث */
export const Quran = (() => {
  let data = null;      // {surahs, juzStarts}
  let loading = null;
  const byId = new Map();

  function load() {
    if (data) return Promise.resolve(data);
    if (loading) return loading;
    loading = fetch('data/quran.json')
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((j) => {
        data = j;
        j.surahs.forEach((s) => byId.set(s.id, s));
        return data;
      });
    return loading;
  }

  function surah(id) { return byId.get(id) || null; }
  function all() { return data ? data.surahs : []; }

  /* البحث: اسم السورة أو نص الآيات */
  function search(query) {
    const q = (query || '').trim();
    if (!q) return [];
    const norm = normalizeArabic(q);
    const byName = all().filter((s) =>
      s.name.includes(q) || normalizeArabic(s.name).includes(norm) || String(s.id) === q);
    const byText = [];
    if (q.length >= 2) {
      for (const s of all()) {
        s.ayas.forEach((a, i) => {
          if (a.includes(q) || normalizeArabic(a).includes(norm)) {
            byText.push({ surah: s, ayah: i + 1, text: a });
            if (byText.length >= 60) return byText;
          }
        });
      }
    }
    return { byName, byText };
  }

  function normalizeArabic(t) {
    return (t || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '') // التشكيل والتطويل
      .replace(/[أإآٱ]/g, 'ا')                        // همزات الألف + ألف الوصل (ٱ)
      .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  }

  /* الجزء الذي تبدأ فيه آية معينة */
  function juzOf(surahId, ayahNum) {
    if (!data || !data.juzStarts) return null;
    let juz = 1;
    for (const j of data.juzStarts) {
      if (j.surah < surahId || (j.surah === surahId && j.ayah <= ayahNum)) juz = Math.max(juz, j.juz);
      else break;
    }
    return juz;
  }

  const BISMILLAH = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';

  return { load, surah, all, search, juzOf, normalizeArabic, BISMILLAH };
})();
