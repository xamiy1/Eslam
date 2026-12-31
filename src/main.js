import './style.css';
import { ADHKAR, TASBEEH, HADITHS, DUAS, NAMES, CITIES, METHODS } from './data.js';
import { PrayerService } from './prayer.js';
import { Quran } from './quran.js';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

/* ================= أدوات ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const daySeed = () => {
  const d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
};

let toastTimer = null;
function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

async function copyText(text, msg = 'تم النسخ') {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    ta.remove();
  }
  toast(msg);
}

const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

let audioCtx = null;
function initAudio() {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
}
function beep(freq = 880, dur = 0.18, delay = 0) {
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime + delay;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(t); o.stop(t + dur + 0.05);
  } catch (e) {}
}
function adhanAlert() { beep(660, 0.35, 0); beep(880, 0.5, 0.35); }

/* ================= الحالة ================= */
const STORAGE_KEY = 'eslam-state-v1';
const defaults = {
  theme: 'dark',
  cityId: 'gravelines',
  geo: null, // {lat,lng,tz,name}
  methodId: 'MuslimWorldLeague',
  madhab: 'Shafi',
  fontSize: 27,
  bookmarks: [], // [{s,a}]
  lastRead: null, // {s,a}
  adhkarCat: (() => { const h = new Date().getHours(); return (h >= 12 && h < 24) ? 'evening' : 'morning'; })(),
  adhkarProgress: {},
  tasbeeh: { dhikrIdx: 0, count: 0, target: 100, total: 0, totalDate: '', rounds: 0 },
  notifEnabled: false,
  notifIds: [],
};
let state;
try {
  state = { ...defaults, ...(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')) };
  state.tasbeeh = { ...defaults.tasbeeh, ...(state.tasbeeh || {}) };
  state.adhkarProgress = state.adhkarProgress || {};
  state.bookmarks = Array.isArray(state.bookmarks) ? state.bookmarks : [];
} catch (e) { state = { ...defaults }; }
function save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {} }

const isBookmarked = (s, a) => state.bookmarks.some((b) => b.s === s && b.a === a);
function toggleBookmark(s, a) {
  if (isBookmarked(s, a)) state.bookmarks = state.bookmarks.filter((b) => !(b.s === s && b.a === a));
  else state.bookmarks.push({ s, a });
  save();
}

/* ================= الموقع ومواقيت الصلاة ================= */
function currentCity() {
  if (state.cityId === 'geo' && state.geo) {
    return { id: 'geo', name: state.geo.name || 'موقعي الحالي', lat: state.geo.lat, lng: state.geo.lng, tz: state.geo.tz || PrayerService.deviceTz() };
  }
  const c = CITIES.find((x) => x.id === state.cityId) || CITIES.find((x) => x.id === 'gravelines');
  return { ...c, tz: c.tz || PrayerService.deviceTz() };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

let prayerInfo = null;
let alertedFor = null;

function refreshPrayer(schedule = true) {
  const c = currentCity();
  const locEl = $('#location-info');
  if (c.lat == null) {
    locEl.textContent = 'اضغط «استخدم موقعي الحالي» لتحديد موقعك، أو اختر مدينة من القائمة.';
    return null;
  }
  prayerInfo = PrayerService.getNextPrayerInfo(c.lat, c.lng, c.tz, state.methodId, state.madhab);
  locEl.textContent = `${c.name} • خط العرض ${c.lat.toFixed(3)}، الطول ${c.lng.toFixed(3)} • ${c.tz}`;
  renderHomePrayer(c);
  renderPrayerView(c);
  updateQiblaTexts(c);
  if (schedule) syncNotifications();
  return prayerInfo;
}

function renderHomePrayer(c) {
  if (!prayerInfo) return;
  const { list, next, current } = prayerInfo;
  $('#hero-city').textContent = c.name;
  $('#hijri-date').textContent = PrayerService.hijriDate();
  $('#greg-date').textContent = PrayerService.gregorianDate(c.tz);
  $('#header-date').textContent = `${PrayerService.hijriDate()}`;
  if (next) {
    $('#hero-prayer-name').textContent = next.name;
    $('#hero-prayer-time').textContent = 'الساعة ' + PrayerService.fmtTime(next.date, c.tz);
  }
  $('#home-prayer-chips').innerHTML = list.map((p) => `
    <div class="chip-time ${current && p.key === current.key ? 'current' : ''} ${next && p.key === next.key ? 'next' : ''}">
      <b>${esc(p.name)}</b><span>${esc(PrayerService.fmtTime(p.date, c.tz))}</span>
    </div>`).join('');
}

function renderPrayerView(c) {
  if (!prayerInfo) return;
  const { list, next, current } = prayerInfo;
  $('#prayer-times-list').innerHTML = list.map((p) => `
    <li class="${current && p.key === current.key ? 'current' : ''} ${next && p.key === next.key ? 'next' : ''}">
      <b>${esc(p.name)}</b><span class="t">${esc(PrayerService.fmtTime(p.date, c.tz))}</span>
    </li>`).join('');
  if (next) $('#prayer-next-label').textContent = `الصلاة القادمة: ${next.name}${next.tomorrow ? ' (غداً)' : ''}`;
}

/* العد العكسي كل ثانية + تنبيه عند دخول الوقت (والتطبيق مفتوح) */
let lastMinute = -1;
function tick() {
  const now = new Date();
  if (prayerInfo && prayerInfo.next) {
    const txt = PrayerService.countdownText(prayerInfo.next.date);
    const h = $('#hero-countdown'), p = $('#prayer-countdown');
    if (h) h.textContent = txt;
    if (p) p.textContent = txt;
    if (now >= prayerInfo.next.date) {
      const key = prayerInfo.next.key + '@' + prayerInfo.next.date.getTime();
      if (alertedFor !== key) {
        alertedFor = key;
        adhanAlert();
        vibrate([150, 80, 150]);
        toast(`حان الآن وقت صلاة ${prayerInfo.next.name} — تقبل الله`);
        setTimeout(() => refreshPrayer(true), 1500);
      }
    }
  }
  if (now.getMinutes() !== lastMinute) {
    lastMinute = now.getMinutes();
    const c = currentCity();
    if (c.lat != null) {
      $('#hijri-date').textContent = PrayerService.hijriDate();
      $('#greg-date').textContent = PrayerService.gregorianDate(c.tz);
    }
    // تصفير عدّاد السبحة اليومي
    const today = String(daySeed());
    if (state.tasbeeh.totalDate !== today) { state.tasbeeh.total = 0; state.tasbeeh.rounds = 0; state.tasbeeh.totalDate = today; save(); renderTasbeeh(); }
  }
}

/* ================= إشعارات الصلاة (أندرويد) ================= */
async function syncNotifications() {
  if (!Capacitor.isNativePlatform()) return;
  const ids = state.notifIds || [];
  try {
    if (!state.notifEnabled) {
      if (ids.length) await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
      state.notifIds = []; save();
      return;
    }
    const perm = await LocalNotifications.requestPermissions();
    if (!perm || perm.display !== 'granted') {
      toast('لم يتم منح إذن الإشعارات — فعّله من إعدادات التطبيق');
      state.notifEnabled = false; save(); syncNotifToggles();
      return;
    }
    if (ids.length) { try { await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) }); } catch (e) {} }
    const c = currentCity();
    if (c.lat == null) return;
    const now = new Date();
    const items = [];
    let id = 3000;
    for (let d = 0; d < 3; d++) {
      const date = PrayerService.todayInTz(c.tz);
      date.setDate(date.getDate() + d);
      const { times } = PrayerService.getTimes(c.lat, c.lng, c.tz, state.methodId, state.madhab, date);
      for (const k of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
        const t = times[k];
        if (t && t > now) {
          items.push({
            id: id++,
            title: `حان الآن وقت صلاة ${PrayerService.PRAYER_NAMES[k]}`,
            body: `${PrayerService.PRAYER_NAMES[k]} • ${PrayerService.fmtTime(t, c.tz)} — ${c.name}`,
            schedule: { at: t, allowWhileIdle: true },
          });
        }
      }
    }
    if (items.length) {
      try { await LocalNotifications.schedule({ notifications: items }); }
      catch (e) {
        // احتياطي دون المنبه الدقيق إن رفض النظام إذن المنبهات
        items.forEach((i) => { i.schedule.allowWhileIdle = false; });
        await LocalNotifications.schedule({ notifications: items });
      }
      state.notifIds = items.map((i) => i.id); save();
    }
  } catch (e) { console.warn('LocalNotifications:', e); }
}

function syncNotifToggles() {
  ['#notif-toggle', '#notif-toggle-2'].forEach((sel) => { const el = $(sel); if (el) el.checked = !!state.notifEnabled; });
}

/* ================= التنقل بين الشاشات ================= */
const VIEWS = ['home', 'quran', 'prayer', 'adhkar', 'tasbeeh', 'more', 'qibla', 'names', 'hadith'];
const NAV_MAP = { qibla: 'more', names: 'more', hadith: 'more' };
let quranReady = false;

function showView(name) {
  if (!VIEWS.includes(name)) name = 'home';
  VIEWS.forEach((v) => $('#view-' + v).classList.toggle('active', v === name));
  const navKey = NAV_MAP[name] || name;
  $$('#bottom-nav button').forEach((b) => b.classList.toggle('active', b.dataset.nav === navKey));
  window.scrollTo({ top: 0 });
  if (name === 'quran' && !quranReady) { quranReady = true; renderSurahList(); }
  if (name === 'qibla') initCompass();
  if (name === 'adhkar') renderAdhkar();
}

/* ================= بلاطات الأقسام ================= */
const ICONS = {
  quran: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6c-1.8-1.4-4-2-8-2v14c4 0 6.2.6 8 2 1.8-1.4 4-2 8-2V4c-4 0-6.2.6-8 2z"/><path d="M12 6v14"/></svg>',
  prayer: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
  adhkar: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-4.6-7-10a4.6 4.6 0 0 1 7-3.9A4.6 4.6 0 0 1 19 11c0 5.4-7 10-7 10z"/></svg>',
  tasbeeh: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-linecap="round"><circle cx="12" cy="12" r="9" stroke-width="3.4" stroke-dasharray="0.1 4.4"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>',
  qibla: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5 13.2 13.2 8.5 15.5 10.8 10.8z"/></svg>',
  names: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 2l2.2 4.8L19.2 5l-1.8 5L22 12l-4.6 2 1.8 5-5-1.8L12 22l-2.2-4.8L4.8 19l1.8-5L2 12l4.6-2L4.8 5l5 1.8z"/></svg>',
  hadith: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5z"/></svg>',
  duas: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21v-8.5M8 12.5 6.2 9.8c-.7-1 .8-2 1.7-1.2L8 9.5V4.8a1.4 1.4 0 0 1 2.8 0V9V3.6a1.4 1.4 0 0 1 2.8 0V9V4.4a1.4 1.4 0 0 1 2.8 0V11c0 4.5-2.6 10-8.4 10z"/></svg>',
};
const TILES_HOME = [
  ['quran', 'القرآن الكريم'], ['prayer', 'الصلاة'], ['adhkar', 'الأذكار'], ['tasbeeh', 'السبحة'],
  ['qibla', 'القبلة'], ['names', 'أسماء الله'], ['hadith', 'أحاديث', 'hadith'], ['hadith', 'أدعية', 'duas'],
];
const TILES_MORE = [
  ['qibla', 'بوصلة القبلة'], ['names', 'أسماء الله الحسنى'], ['hadith', 'الأحاديث', 'hadith'], ['hadith', 'الأدعية المأثورة', 'duas'],
];

function renderTiles(el, tiles) {
  el.innerHTML = tiles.map(([view, label, sub]) =>
    `<button class="tile" data-nav="${view}" ${sub ? `data-subtab="${sub}"` : ''}>${ICONS[view === 'hadith' && sub === 'duas' ? 'duas' : view]}<span>${esc(label)}</span></button>`).join('');
}

/* ================= الرئيسية ================= */
const AYAH_OF_DAY_POOL = [
  [2, 152], [13, 28], [94, 6], [2, 286], [65, 3], [3, 160], [40, 7], [29, 69], [8, 46], [42, 19],
];

function renderHomeStatic() {
  const h = HADITHS[daySeed() % HADITHS.length];
  $('#hadith-of-day-text').textContent = '«' + h.text + '»';
  $('#hadith-of-day-ref').textContent = h.source;
}

async function renderHomeQuran() {
  try {
    const [sId, aNum] = AYAH_OF_DAY_POOL[daySeed() % AYAH_OF_DAY_POOL.length];
    const s = Quran.surah(sId);
    if (s) {
      $('#ayah-of-day-text').textContent = s.ayas[aNum - 1] || '';
      $('#ayah-of-day-ref').textContent = `سورة ${s.name} — الآية ${aNum}`;
      $('#btn-open-ayah-day').onclick = () => openReader(sId, aNum);
    }
  } catch (e) {}
  renderResume();
  renderHomeBookmarks();
}

function renderResume() {
  const el = $('#home-resume');
  const lr = state.lastRead;
  if (!lr || (lr.s === 1 && lr.a <= 1)) { el.innerHTML = ''; return; }
  const s = Quran.surah(lr.s);
  const name = s ? s.name : '';
  el.innerHTML = `
    <article class="card resume-card">
      <h3 class="section-title" style="margin-top:0">متابعة القراءة</h3>
      <p style="margin:0 0 10px">سورة <b>${esc(name)}</b> — الآية ${lr.a}</p>
      <button class="btn btn-gold btn-block" id="btn-resume">أكمل من حيث توقفت</button>
    </article>`;
  $('#btn-resume').onclick = () => openReader(lr.s, lr.a);
}

function renderHomeBookmarks() {
  const el = $('#home-bookmarks');
  if (!state.bookmarks.length) { el.innerHTML = ''; return; }
  const rows = state.bookmarks.slice(0, 6).map((b) => {
    const s = Quran.surah(b.s);
    return `<button class="surah-row" data-open-reader="${b.s}:${b.a}">
      <span class="surah-num">${b.s}</span>
      <span class="surah-info"><b>سورة ${esc(s ? s.name : '')}</b><small>الآية ${b.a} • الجزء ${Quran.juzOf(b.s, b.a) || '—'}</small></span>
      <span class="chev">‹</span></button>`;
  }).join('');
  el.innerHTML = `<h3 class="section-title">علاماتي المرجعية</h3><div class="surah-list">${rows}</div>`;
}

/* ================= القرآن ================= */
let quranFilter = 'all';

function surahRow(s) {
  const hasBm = state.bookmarks.some((b) => b.s === s.id);
  return `<button class="surah-row" data-open-reader="${s.id}:1">
    <span class="surah-num">${s.id}</span>
    <span class="surah-info"><b>${esc(s.name)}</b>
    <small>${esc(s.type)} • ${s.ayasCount} آية • الجزء ${Quran.juzOf(s.id, 1) || '—'}${hasBm ? ' • محفوظة' : ''}</small></span>
    <span class="chev">‹</span></button>`;
}

function renderSurahList() {
  const list = $('#surah-list');
  let surahs = Quran.all();
  if (quranFilter === 'مكية' || quranFilter === 'مدنية') surahs = surahs.filter((s) => s.type === quranFilter);
  if (quranFilter === 'favorites') {
    const ids = [...new Set(state.bookmarks.map((b) => b.s))];
    surahs = surahs.filter((s) => ids.includes(s.id));
  }
  list.innerHTML = surahs.length ? surahs.map(surahRow).join('')
    : '<div class="empty-state">لا توجد نتائج مطابقة</div>';
}

let searchTimer = null;
function onQuranSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const q = $('#quran-search').value.trim();
    const box = $('#quran-search-results');
    if (!q) { box.innerHTML = ''; $('#quran-list-title').style.display = ''; $('#surah-list').style.display = ''; return; }
    $('#quran-list-title').style.display = 'none';
    $('#surah-list').style.display = 'none';
    const { byName, byText } = Quran.search(q);
    let html = '';
    if (byName.length) html += `<h3 class="section-title">السور</h3><div class="surah-list">${byName.map(surahRow).join('')}</div>`;
    if (byText.length) {
      html += '<h3 class="section-title">نتائج في النص</h3>' + byText.map((r) => {
        let snippet = r.text;
        if (snippet.includes(q)) snippet = esc(snippet).replaceAll(esc(q), `<mark>${esc(q)}</mark>`);
        else snippet = esc(snippet.length > 180 ? snippet.slice(0, 180) + '…' : snippet);
        return `<article class="card search-result-item" data-open-reader="${r.surah.id}:${r.ayah}">
          <b>سورة ${esc(r.surah.name)} — الآية ${r.ayah}</b>
          <p class="snippet">${snippet}</p></article>`;
      }).join('');
    }
    box.innerHTML = html || '<div class="empty-state">لا نتائج لـ «' + esc(q) + '»</div>';
  }, 220);
}

/* ================= قارئ السورة ================= */
let readerSurah = null;
let readerAyah = 1;

function applyFontSize() {
  const el = $('#reader-text');
  if (el) el.style.fontSize = state.fontSize + 'px';
  const label = state.fontSize <= 23 ? 'صغير' : state.fontSize <= 29 ? 'متوسط' : state.fontSize <= 34 ? 'كبير' : 'كبير جداً';
  const fl = $('#font-size-label');
  if (fl) fl.textContent = `${label} (${state.fontSize})`;
}

function updateReaderBookmarkBtn() {
  const on = readerSurah && isBookmarked(readerSurah.id, readerAyah);
  $('#reader-bookmark').innerHTML = on
    ? '<svg viewBox="0 0 24 24" width="22" height="22" fill="#e8c766" stroke="#e8c766" stroke-width="1.6"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>'
    : '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
}

async function openReader(surahId, focusAyah = 1) {
  await Quran.load().catch(() => toast('تعذّر تحميل بيانات القرآن'));
  const s = Quran.surah(surahId);
  if (!s) return;
  readerSurah = s;
  readerAyah = focusAyah || 1;
  $('#reader-surah-name').textContent = 'سورة ' + s.name;
  {
    const j = Quran.juzOf(s.id, 1);
    $('#reader-surah-meta').textContent = `${s.type} • آياتها ${s.ayasCount} • تبدأ في الجزء ${j || '—'}`;
  }
  const bis = $('#reader-bismillah');
  if (s.id === 9) { bis.hidden = true; } else { bis.hidden = false; bis.textContent = Quran.BISMILLAH; }

  const start = s.id === 1 ? 1 : 0; // البسملة هي الآية الأولى في الفاتحة وتظهر في الترويسة
  $('#reader-text').innerHTML = s.ayas.map((a, i) => {
    if (i < start) return '';
    const n = i + 1;
    const cls = ['ayah', isBookmarked(s.id, n) ? 'bookmarked' : ''].join(' ');
    return `<span class="${cls}" data-ayah="${n}" data-surah="${s.id}">${esc(a)}<span class="ayah-num">${n}</span></span> `;
  }).join('');
  $('#reader-end').textContent = '﴿صدق الله العظيم﴾';
  $('#reader-prev').disabled = s.id <= 1;
  $('#reader-next').disabled = s.id >= 114;
  $('#reader-next-2').style.display = s.id >= 114 ? 'none' : '';
  hideAyahActions();
  applyFontSize();
  updateReaderBookmarkBtn();

  const reader = $('#reader');
  reader.hidden = false;
  document.body.style.overflow = 'hidden';
  $('#reader-body').scrollTop = 0;

  state.lastRead = { s: s.id, a: readerAyah };
  save();

  if (focusAyah > Math.max(1, start + 1)) {
    requestAnimationFrame(() => {
      const el = $(`#reader-text .ayah[data-ayah="${focusAyah}"]`);
      if (el) {
        el.scrollIntoView({ block: 'center' });
        selectAyah(s.id, focusAyah, false);
      }
    });
  }
}

function closeReader() {
  $('#reader').hidden = true;
  document.body.style.overflow = '';
  renderResume();
  renderHomeBookmarks();
  if (quranReady) renderSurahList();
}

function selectAyah(surahId, ayahNum, savePos = true) {
  readerAyah = ayahNum;
  $$('#reader-text .ayah').forEach((el) => el.classList.toggle('selected', +el.dataset.ayah === ayahNum));
  const s = Quran.surah(surahId);
  const juz = Quran.juzOf(surahId, ayahNum);
  $('#ayah-actions-label').textContent = `سورة ${s ? s.name : ''} • آية ${ayahNum}${juz ? ` • الجزء ${juz}` : ''}`;
  $('#ayah-actions').hidden = false;
  updateReaderBookmarkBtn();
  if (savePos) { state.lastRead = { s: surahId, a: ayahNum }; save(); }
}

function hideAyahActions() { const b = $('#ayah-actions'); if (b) b.hidden = true; }

/* ================= الأذكار ================= */
function adhkarCat() { return ADHKAR.find((c) => c.id === state.adhkarCat) || ADHKAR[0]; }

function renderAdhkarCats() {
  $('#adhkar-cats').innerHTML = ADHKAR.map((c) =>
    `<button class="chip ${c.id === state.adhkarCat ? 'active' : ''}" data-adhkar-cat="${c.id}">${esc(c.title)}</button>`).join('');
}

function renderAdhkar() {
  renderAdhkarCats();
  const cat = adhkarCat();
  const prog = (state.adhkarProgress[cat.id] = state.adhkarProgress[cat.id] || {});
  let doneWeight = 0, totalWeight = 0;
  const html = cat.items.map((it, idx) => {
    const count = Math.min(prog[idx] || 0, it.repeat);
    doneWeight += count; totalWeight += it.repeat;
    const done = count >= it.repeat;
    return `<article class="card dhikr-card ${done ? 'done' : ''}" data-dhikr-idx="${idx}">
      <p class="dhikr-text">${esc(it.text)}</p>
      ${it.virtue ? `<p class="dhikr-virtue">✦ ${esc(it.virtue)}</p>` : ''}
      <div class="dhikr-footer">
        <span class="card-ref" style="margin:0">${esc(it.source || '')}</span>
        <span class="dhikr-count ${done ? 'complete' : ''}">${done ? 'تم ✓' : `${count} / ${it.repeat}`}</span>
      </div></article>`;
  }).join('');
  $('#adhkar-list').innerHTML =
    `<p class="hint" style="margin:2px 4px 10px">${esc(cat.subtitle || '')} — اضغط على الذكر للعدّ</p>` + html +
    `<button class="btn btn-ghost btn-block" id="adhkar-reset">تصفير تقدّم هذا القسم</button>`;
  const pct = totalWeight ? Math.round((doneWeight / totalWeight) * 100) : 0;
  $('#adhkar-progress-fill').style.width = pct + '%';
  $('#adhkar-progress-text').textContent = `${pct}%`;
  const reset = $('#adhkar-reset');
  if (reset) reset.onclick = () => {
    state.adhkarProgress[cat.id] = {}; save(); renderAdhkar(); toast('تم تصفير القسم');
  };
}

/* ================= السبحة ================= */
function renderTasbeehChips() {
  $('#tasbeeh-list').innerHTML = TASBEEH.map((d, i) =>
    `<button class="chip ${i === state.tasbeeh.dhikrIdx ? 'active' : ''}" data-tasbeeh="${i}">${esc(d)}</button>`).join('');
  $$('#tasbeeh-targets .seg-tab').forEach((b) =>
    b.classList.toggle('active', +b.dataset.target === state.tasbeeh.target));
}

function renderTasbeeh() {
  const t = state.tasbeeh;
  $('#tasbeeh-dhikr').textContent = TASBEEH[t.dhikrIdx] || TASBEEH[0];
  $('#tasbeeh-count').textContent = t.count;
  $('#tasbeeh-target-label').textContent = t.target > 0 ? `من ${t.target}` : 'بلا هدف';
  $('#tasbeeh-total').textContent = t.total;
  $('#tasbeeh-rounds').textContent = t.rounds;
  const C = 2 * Math.PI * 88;
  const ring = $('#tasbeeh-ring-fg');
  ring.style.strokeDasharray = C;
  const frac = t.target > 0 ? t.count / t.target : (t.count % 100) / 100;
  ring.style.strokeDashoffset = C * (1 - Math.min(frac, 1));
}

function tasbeehTap() {
  const t = state.tasbeeh;
  const today = String(daySeed());
  if (t.totalDate !== today) { t.total = 0; t.rounds = 0; t.totalDate = today; }
  t.count++; t.total++;
  beep(520, 0.05);
  if (t.target > 0 && t.count >= t.target) {
    t.rounds++;
    vibrate([90, 60, 90]);
    adhanAlert();
    toast(`أتممت ${t.target} مرة من «${TASBEEH[t.dhikrIdx]}» — تقبل الله`);
    t.count = 0;
  }
  save(); renderTasbeeh();
}

/* ================= القبلة والبوصلة ================= */
let compassStarted = false;
let currentBearing = null;

function updateQiblaTexts(c) {
  const city = c || currentCity();
  if (city.lat == null) { $('#qibla-info').textContent = 'اختر مدينة أو حدّد موقعك لعرض اتجاه القبلة.'; return; }
  currentBearing = PrayerService.qiblaBearing(city.lat, city.lng);
  const dist = Math.round(haversineKm(city.lat, city.lng, PrayerService.MAKKAH.lat, PrayerService.MAKKAH.lng));
  $('#qibla-info').innerHTML = `اتجاه القبلة من ${esc(city.name)}: <b>${currentBearing.toFixed(1)}°</b> من الشمال • المسافة إلى الكعبة: ${dist.toLocaleString('ar')} كم`;
  updateCompassStatic(city, dist);
}

function updateCompassStatic(city, dist) {
  const b = currentBearing;
  $('#qibla-bearing').textContent = b != null ? `القبلة على بُعد ${b.toFixed(1)}° من الشمال` : 'اتجاه القبلة';
  $('#qibla-distance').textContent = city.lat != null
    ? `من ${city.name} إلى الكعبة المشرفة: ${dist.toLocaleString('ar')} كم تقريباً`
    : 'حدّد موقعك أولاً من صفحة الصلاة';
  const marker = $('#qibla-marker');
  if (marker && b != null) marker.setAttribute('transform', `rotate(${b} 150 150)`);
}

function buildDialLabels() {
  const g = $('#dial-labels');
  if (!g || g.children.length) return;
  const labels = [[0, 'شمال', '#c0392b'], [90, 'شرق'], [180, 'جنوب'], [270, 'غرب']];
  const NS = 'http://www.w3.org/2000/svg';
  for (const [deg, txt, fill] of labels) {
    const t = document.createElementNS(NS, 'text');
    t.textContent = txt;
    t.setAttribute('x', '150'); t.setAttribute('y', '44');
    t.setAttribute('text-anchor', 'middle');
    if (fill) t.setAttribute('fill', fill);
    t.setAttribute('transform', `rotate(${deg} 150 150)`);
    g.appendChild(t);
    const tick = document.createElementNS(NS, 'line');
    tick.setAttribute('x1', '150'); tick.setAttribute('y1', deg === 0 ? 18 : 26);
    tick.setAttribute('x2', '150'); tick.setAttribute('y2', '36');
    tick.setAttribute('stroke', deg === 0 ? '#c0392b' : 'var(--gold)');
    tick.setAttribute('stroke-width', '3');
    tick.setAttribute('transform', `rotate(${deg} 150 150)`);
    g.appendChild(tick);
  }
}

async function initCompass() {
  buildDialLabels();
  updateQiblaTexts(currentCity());
  if (compassStarted) return;
  compassStarted = true;
  let gotHeading = false;
  const onOrient = (e) => {
    if (!$('#view-qibla').classList.contains('active')) return;
    let heading = null;
    if (e.webkitCompassHeading != null) heading = e.webkitCompassHeading;
    else if (e.alpha != null) heading = (360 - e.alpha) % 360;
    if (heading == null) return;
    if (!gotHeading) {
      gotHeading = true;
      $('#compass-status').textContent = 'البوصلة تعمل — أدر الهاتف (وهو مستوٍ) حتى يقع مؤشر الكعبة الذهبي في أعلى المؤشر تماماً.';
    }
    const rotor = $('#compass-rotor');
    if (rotor) rotor.setAttribute('transform', `rotate(${-heading} 150 150)`);
  };
  window.addEventListener('deviceorientationabsolute', onOrient, true);
  window.addEventListener('deviceorientation', onOrient, true);
}

async function enableCompassSensor() {
  initAudio();
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') { toast('تم رفض إذن البوصلة'); return; }
    }
    toast('البوصلة مفعّلة — حرّك هاتفك بحركة ∞ للمعايرة إن احتجت');
  } catch (e) { toast('تعذّر تفعيل البوصلة على هذا الجهاز'); }
}

/* ================= الأسماء ================= */
function renderNames(filter = '') {
  const q = filter.trim();
  const items = NAMES.map((n, i) => ({ name: n[0], meaning: n[1], num: i + 1 }))
    .filter((x) => !q || x.name.includes(q) || Quran.normalizeArabic(x.name).includes(Quran.normalizeArabic(q)));
  $('#names-grid').innerHTML = items.length ? items.map((x) =>
    `<button class="name-card" data-name-num="${x.num}"><b>${esc(x.name)}</b><small>الاسم رقم ${x.num}</small></button>`).join('')
    : '<div class="empty-state">لا توجد نتائج</div>';
}

function openNameSheet(num) {
  const [name, meaning] = NAMES[num - 1];
  if (!name) return;
  openSheet(`
    <p class="hint" style="text-align:center;margin:0">الاسم رقم ${num} من 99</p>
    <h3>${esc(name)}</h3>
    <p style="text-align:center;font-size:17px">${esc(meaning)}</p>
    <button class="btn btn-gold btn-block" id="sheet-name-copy">نسخ الاسم والمعنى</button>
    <button class="btn btn-ghost btn-block" id="sheet-close">إغلاق</button>`);
  $('#sheet-name-copy').onclick = () => copyText(`الله — ${name}: ${meaning}`);
  $('#sheet-close').onclick = closeSheet;
}

/* ================= الأحاديث والأدعية ================= */
let hadithTab = 'hadith';

function renderHadithList() {
  $$('#hadith-tabs .seg-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === hadithTab));
  const data = hadithTab === 'hadith' ? HADITHS : DUAS;
  const dayIdx = daySeed() % data.length;
  $('#hadith-list').innerHTML = data.map((x, i) => `
    <article class="card text-item">
      ${i === dayIdx ? '<span class="chip active" style="margin-bottom:8px;display:inline-block">عن اليوم</span>' : ''}
      <p class="quote-text">«${esc(x.text)}»</p>
      <p class="card-ref">${esc(x.source || '')}</p>
      <div class="actions"><button class="btn btn-ghost btn-sm" data-copy-text="${esc(x.text)}" data-copy-type="${hadithTab}">نسخ</button></div>
    </article>`).join('');
}

/* ================= النافذة السفلية ================= */
function openSheet(html) {
  $('#sheet-content').innerHTML = html;
  $('#sheet').hidden = false;
  $('#sheet-backdrop').hidden = false;
}
function closeSheet() {
  $('#sheet').hidden = true;
  $('#sheet-backdrop').hidden = true;
}

/* ================= تحديد الموقع ================= */
async function locateMe() {
  if (!('geolocation' in navigator)) { toast('المتصفح لا يدعم تحديد الموقع'); return; }
  toast('جارٍ تحديد موقعك…');
  try {
    const pos = await new Promise((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }));
    state.geo = {
      lat: pos.coords.latitude, lng: pos.coords.longitude,
      tz: PrayerService.deviceTz(), name: `موقعي (${pos.coords.latitude.toFixed(2)}°، ${pos.coords.longitude.toFixed(2)}°)`,
    };
    state.cityId = 'geo';
    $('#city-select').value = 'geo';
    save();
    refreshPrayer(true);
    toast('تم تحديد موقعك بنجاح');
  } catch (e) {
    const msgs = { 1: 'تم رفض إذن الموقع من إعدادات الجهاز', 2: 'الموقع غير متاح حالياً — اختر مدينة من القائمة', 3: 'انتهت مهلة تحديد الموقع — حاول مجدداً' };
    toast(msgs[e.code] || 'تعذّر تحديد الموقع');
  }
}

/* ================= الإعدادات ================= */
function applyTheme() {
  document.body.dataset.theme = state.theme;
  const tgl = $('#theme-toggle');
  if (tgl) tgl.checked = state.theme === 'dark';
}

function setTheme(t) { state.theme = t; save(); applyTheme(); }

/* ================= التهيئة ================= */
function populateSelects() {
  $('#city-select').innerHTML = CITIES.map((c) =>
    `<option value="${c.id}">${esc(c.name)}${c.note ? ' — ' + esc(c.note) : ''}</option>`).join('');
  $('#city-select').value = CITIES.some((c) => c.id === state.cityId) ? state.cityId : 'gravelines';
  $('#method-select').innerHTML = METHODS.map((m) =>
    `<option value="${m.id}">${esc(m.name)} — ${esc(m.desc)}</option>`).join('');
  if (!METHODS.some((m) => m.id === state.methodId)) state.methodId = 'MuslimWorldLeague';
  $('#method-select').value = state.methodId;
  $$('#madhab-tabs .seg-tab').forEach((b) => b.classList.toggle('active', b.dataset.madhab === state.madhab));
}

function wireEvents() {
  document.addEventListener('pointerdown', initAudio, { once: false });

  // التنقل
  document.addEventListener('click', (e) => {
    const navBtn = e.target.closest('[data-nav]');
    if (navBtn) {
      const sub = navBtn.dataset.subtab;
      if (sub) { hadithTab = sub; renderHadithList(); }
      showView(navBtn.dataset.nav);
      return;
    }
    const readerBtn = e.target.closest('[data-open-reader]');
    if (readerBtn) {
      const [s, a] = readerBtn.dataset.openReader.split(':').map(Number);
      openReader(s, a || 1);
      return;
    }
    const copyBtn = e.target.closest('[data-copy-text]');
    if (copyBtn) {
      copyText(copyBtn.dataset.copyText, 'تم نسخ النص');
      return;
    }
  });

  $$('#bottom-nav button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.nav)));

  $('#btn-theme').addEventListener('click', () => setTheme(state.theme === 'dark' ? 'light' : 'dark'));
  $('#theme-toggle').addEventListener('change', (e) => setTheme(e.target.checked ? 'dark' : 'light'));

  // القرآن
  $('#quran-search').addEventListener('input', onQuranSearch);
  $$('#quran-filter-tabs .seg-tab').forEach((b) => b.addEventListener('click', () => {
    quranFilter = b.dataset.filter;
    $$('#quran-filter-tabs .seg-tab').forEach((x) => x.classList.toggle('active', x === b));
    renderSurahList();
  }));

  // القارئ
  $('#reader-close').addEventListener('click', closeReader);
  $('#reader-prev').addEventListener('click', () => readerSurah && readerSurah.id > 1 && openReader(readerSurah.id - 1, 1));
  $('#reader-next').addEventListener('click', () => readerSurah && readerSurah.id < 114 && openReader(readerSurah.id + 1, 1));
  $('#reader-next-2').addEventListener('click', () => readerSurah && readerSurah.id < 114 && openReader(readerSurah.id + 1, 1));
  $('#reader-font-plus').addEventListener('click', () => { state.fontSize = Math.min(40, state.fontSize + 2); save(); applyFontSize(); });
  $('#reader-font-minus').addEventListener('click', () => { state.fontSize = Math.max(19, state.fontSize - 2); save(); applyFontSize(); });
  $('#font-plus').addEventListener('click', () => { state.fontSize = Math.min(40, state.fontSize + 2); save(); applyFontSize(); });
  $('#font-minus').addEventListener('click', () => { state.fontSize = Math.max(19, state.fontSize - 2); save(); applyFontSize(); });
  $('#reader-bookmark').addEventListener('click', () => {
    if (!readerSurah) return;
    toggleBookmark(readerSurah.id, readerAyah);
    updateReaderBookmarkBtn();
    $$(`#reader-text .ayah[data-ayah="${readerAyah}"]`).forEach((el) => el.classList.toggle('bookmarked', isBookmarked(readerSurah.id, readerAyah)));
    toast(isBookmarked(readerSurah.id, readerAyah) ? 'حُفظت العلامة' : 'أُزيلت العلامة');
  });
  $('#reader-text').addEventListener('click', (e) => {
    const ay = e.target.closest('.ayah');
    if (ay) selectAyah(+ay.dataset.surah, +ay.dataset.ayah);
  });
  $('#ayah-close').addEventListener('click', hideAyahActions);
  $('#ayah-copy').addEventListener('click', () => {
    const s = Quran.surah(readerSurah.id);
    const txt = s ? s.ayas[readerAyah - 1] : '';
    copyText(`${txt} ﴿${readerSurah.name} — الآية ${readerAyah}﴾`, 'تم نسخ الآية');
  });
  $('#ayah-bookmark').addEventListener('click', () => {
    toggleBookmark(readerSurah.id, readerAyah);
    $$(`#reader-text .ayah[data-ayah="${readerAyah}"]`).forEach((el) => el.classList.toggle('bookmarked', isBookmarked(readerSurah.id, readerAyah)));
    updateReaderBookmarkBtn();
    toast(isBookmarked(readerSurah.id, readerAyah) ? 'حُفظت العلامة' : 'أُزيلت العلامة');
  });

  // الصلاة
  $('#city-select').addEventListener('change', (e) => {
    state.cityId = e.target.value;
    const city = CITIES.find((c) => c.id === state.cityId);
    if (city && city.method) {
      state.methodId = city.method;
      $('#method-select').value = city.method;
    }
    save(); refreshPrayer(true);
  });
  $('#method-select').addEventListener('change', (e) => { state.methodId = e.target.value; save(); refreshPrayer(true); });
  $$('#madhab-tabs .seg-tab').forEach((b) => b.addEventListener('click', () => {
    state.madhab = b.dataset.madhab;
    $$('#madhab-tabs .seg-tab').forEach((x) => x.classList.toggle('active', x === b));
    save(); refreshPrayer(true);
  }));
  $('#btn-geolocate').addEventListener('click', locateMe);

  const onNotif = async (e) => {
    state.notifEnabled = e.target.checked;
    save(); syncNotifToggles();
    if (state.notifEnabled) {
      initAudio();
      if (!Capacitor.isNativePlatform()) {
        toast('الإشعارات عند فتح التطبيق في المتصفح — ثبّت التطبيق (APK) لتصلك التنبيهات وهاتفك مغلق الشاشة');
      } else {
        toast('سيتم تنبيهك عند دخول وقت كل صلاة بإذن الله');
      }
    }
    await syncNotifications();
  };
  $('#notif-toggle').addEventListener('change', onNotif);
  $('#notif-toggle-2').addEventListener('change', onNotif);

  // الأذكار
  $('#adhkar-cats').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-adhkar-cat]');
    if (!chip) return;
    state.adhkarCat = chip.dataset.adhkarCat; save(); renderAdhkar();
  });
  $('#adhkar-list').addEventListener('click', (e) => {
    const card = e.target.closest('[data-dhikr-idx]');
    if (!card || e.target.closest('#adhkar-reset')) return;
    const cat = adhkarCat();
    const idx = +card.dataset.dhikrIdx;
    const item = cat.items[idx];
    const prog = (state.adhkarProgress[cat.id] = state.adhkarProgress[cat.id] || {});
    const wasDone = (prog[idx] || 0) >= item.repeat;
    prog[idx] = Math.min((prog[idx] || 0) + 1, item.repeat);
    state.tasbeeh.total++; // يُحتسب في مجموع السبحة اليومي
    save();
    vibrate(25);
    beep(640, 0.06);
    const nowDone = prog[idx] >= item.repeat;
    if (nowDone && !wasDone) {
      vibrate([70, 40, 70]);
      const allDone = cat.items.every((it, i) => (prog[i] || 0) >= it.repeat);
      if (allDone) { toast(`تقبل الله! أتممت «${cat.title}»`); adhanAlert(); }
    }
    renderAdhkar();
    updateTasbeehStatsOnly();
  });

  // السبحة
  $('#tasbeeh-btn').addEventListener('click', tasbeehTap);
  $('#tasbeeh-list').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tasbeeh]');
    if (!chip) return;
    state.tasbeeh.dhikrIdx = +chip.dataset.tasbeeh;
    state.tasbeeh.count = 0;
    save(); renderTasbeehChips(); renderTasbeeh();
  });
  $('#tasbeeh-targets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-target]');
    if (!b) return;
    state.tasbeeh.target = +b.dataset.target;
    state.tasbeeh.count = 0;
    save(); renderTasbeehChips(); renderTasbeeh();
  });
  $('#tasbeeh-reset').addEventListener('click', () => {
    state.tasbeeh.count = 0; save(); renderTasbeeh(); toast('تم تصفير العدّاد');
  });

  // القبلة
  $('#btn-compass').addEventListener('click', enableCompassSensor);

  // الأسماء
  $('#names-search').addEventListener('input', (e) => renderNames(e.target.value));
  $('#names-grid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-name-num]');
    if (card) openNameSheet(+card.dataset.nameNum);
  });

  // الأحاديث
  $$('#hadith-tabs .seg-tab').forEach((b) => b.addEventListener('click', () => { hadithTab = b.dataset.tab; renderHadithList(); }));

  // النافذة السفلية
  $('#sheet-backdrop').addEventListener('click', closeSheet);

  // حذف البيانات
  $('#btn-reset-data').addEventListener('click', () => {
    openSheet(`
      <h3 style="font-size:26px">حذف كل البيانات؟</h3>
      <p style="text-align:center">سيتم حذف العلامات وتقدم الأذكار وعدّادات السبحة والإعدادات. لا يمكن التراجع عن هذا الإجراء.</p>
      <button class="btn btn-gold btn-block" id="confirm-reset">نعم، احذف الكل</button>
      <button class="btn btn-ghost btn-block" id="cancel-reset">إلغاء</button>`);
    $('#cancel-reset').onclick = closeSheet;
    $('#confirm-reset').onclick = () => {
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      state = JSON.parse(JSON.stringify(defaults));
      state.adhkarCat = defaults.adhkarCat;
      save(); closeSheet();
      applyTheme(); populateSelects(); syncNotifToggles();
      renderAdhkar(); renderTasbeehChips(); renderTasbeeh(); refreshPrayer(true);
      toast('تم حذف البيانات');
    };
  });
}

function updateTasbeehStatsOnly() {
  $('#tasbeeh-total').textContent = state.tasbeeh.total;
}

/* ================= التشغيل ================= */
async function init() {
  applyTheme();
  populateSelects();
  state.tasbeeh.totalDate = state.tasbeeh.totalDate || String(daySeed());
  if (state.tasbeeh.totalDate !== String(daySeed())) { state.tasbeeh.total = 0; state.tasbeeh.rounds = 0; state.tasbeeh.totalDate = String(daySeed()); }

  renderTiles($('#quick-grid'), TILES_HOME);
  renderTiles($('#more-grid'), TILES_MORE);
  renderHomeStatic();
  renderAdhkarCats();
  renderAdhkar();
  renderTasbeehChips();
  renderTasbeeh();
  renderNames();
  renderHadithList();
  syncNotifToggles();
  applyFontSize();
  wireEvents();
  buildDialLabels();

  refreshPrayer(true);
  setInterval(tick, 1000);
  tick();

  try {
    await Quran.load();
    renderSurahList();
    await renderHomeQuran();
  } catch (e) {
    console.warn('Quran load failed', e);
    $('#surah-list').innerHTML = '<div class="empty-state">تعذّر تحميل القرآن. تحقق من ملف data/quran.json</div>';
  }
  showView('home');
}

init();
