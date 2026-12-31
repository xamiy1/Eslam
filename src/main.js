import './style.css';
import '@fontsource/amiri/400.css';
import '@fontsource/amiri/700.css';
import '@fontsource/cairo/400.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import { ADHKAR, TASBEEH, HADITHS, DUAS, NAMES, CITIES, METHODS, RECITERS, TAFSIR_EDITIONS, CURRENCIES, PALETTES, TIMEZONES } from './data.js';
import { PrayerService } from './prayer.js';
import { Quran } from './quran.js';
import { Capacitor, registerPlugin } from '@capacitor/core';
import splashAdhanUrl from './assets/adhan-splash.mp3';
import { LocalNotifications } from '@capacitor/local-notifications';
import { SplashScreen } from '@capacitor/splash-screen';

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

/* لحن أذان حجازي مركّب (طبقة عالية) — لشاشة البداية وتنبيه الصلاة المدمج */
const ADHAN_NOTES = [[0,1],[0,1],[0,1],[1,2],[0,1.5],[-1,0.5],[0,2],[null,0.5],[0,1],[0,1],[0,1],[1,2],[0,1.5],[-1,0.5],[0,2.5]];
let activeToneNodes = [];
function stopTone() {
  activeToneNodes.forEach((o) => { try { o.stop(); } catch (e) {} });
  activeToneNodes = [];
}
function playAdhanMelody(maxMs = 9000) {
  if (!audioCtx) return;
  try {
    stopTone();
    const base = 587.33, beat = 0.42;
    const master = audioCtx.createGain(); master.gain.value = 0.42;
    const filter = audioCtx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 2600;
    master.connect(filter); filter.connect(audioCtx.destination);
    let t0 = audioCtx.currentTime + 0.03;
    const start = t0;
    for (const [semi, beats] of ADHAN_NOTES) {
      const dur = beats * beat;
      if ((t0 - start) * 1000 > maxMs) break;
      if (semi !== null) {
        const f = base * Math.pow(2, semi / 12);
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.85, t0 + 0.07);
        g.gain.setValueAtTime(0.85, t0 + Math.max(0.07, dur - 0.12));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        const o1 = audioCtx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f;
        const o2 = audioCtx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2;
        const g2 = audioCtx.createGain(); g2.gain.value = 0.35;
        o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(master);
        o1.start(t0); o2.start(t0); o1.stop(t0 + dur + 0.05); o2.stop(t0 + dur + 0.05);
        activeToneNodes.push(o1, o2);
      }
      t0 += dur;
    }
  } catch (e) {}
}

/* الصوت المخصص من الجهاز — يُحفظ في مفتاح منفصل حتى لا يعيق حفظ باقي الحالة */
function saveCustomSound(dataUrl, name) {
  try {
    if (dataUrl) { localStorage.setItem('eslam-custom-sound', dataUrl); localStorage.setItem('eslam-custom-sound-name', name || 'صوت مخصص'); }
    else { localStorage.removeItem('eslam-custom-sound'); localStorage.removeItem('eslam-custom-sound-name'); }
    return true;
  } catch (e) { return false; }
}
function getCustomSound() { try { return localStorage.getItem('eslam-custom-sound') || ''; } catch (e) { return ''; } }
function getCustomSoundName() { try { return localStorage.getItem('eslam-custom-sound-name') || ''; } catch (e) { return ''; } }

/* أذان تركي حقيقي (بصوت أنور دومان) لشاشة البداية — مقصوص من بداية التسجيل، مُدمج داخل التطبيق ويعمل دون إنترنت.
   المصدر: مجموعة Kiwifu/adhan-mp3 على GitHub (مخصصة للتطبيقات الإسلامية والاستخدام الشخصي) — انظر README وscripts/make_splash_adhan.sh.
   عند أي فشل في التشغيل نعود تلقائياً للحن الأذان المُركّب برمجياً. */
let splashAudioEl = null;
function playSplashAdhan() {
  try {
    const a = new Audio(splashAdhanUrl);
    a.volume = 0.9;
    splashAudioEl = a;
    a.addEventListener('error', () => { playAdhanMelody(5000); }, { once: true });
    const pr = a.play();
    if (pr) pr.catch(() => { playAdhanMelody(5000); });
  } catch (e) { playAdhanMelody(5000); }
}
function stopSplashAdhan() {
  try { if (splashAudioEl) { splashAudioEl.pause(); splashAudioEl.removeAttribute('src'); splashAudioEl = null; } } catch (e) {}
}

/* شاشة الرنين ملء الشاشة: تظهر عند الأذان أو المنبه الشخصي (أثناء فتح التطبيق أو عند فتحه من تنبيه ملء الشاشة)
   مع رنين متواصل واهتزاز متكرر حتى يضغط المستخدم «إيقاف التنبيه» — كالمنبه الحقيقي تماماً. */
let ringAudioEl = null;
let ringMelodyTimer = null;
let ringVibTimer = null;
let ringStopTimer = null;
function startRingMelodyLoop() {
  playAdhanMelody(11500);
  ringMelodyTimer = setInterval(() => { playAdhanMelody(11500); }, 11800);
}
function startForegroundRing(soundChoice, label, title) {
  const ov = $('#alarm-ring');
  if (!ov) return;
  stopForegroundRing(true);
  $('#alarm-ring-title').textContent = title || 'منبّه';
  $('#alarm-ring-label').textContent = label || '';
  const now = new Date();
  $('#alarm-ring-clock').textContent = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  ov.hidden = false;
  initAudio();
  let customOk = false;
  if (soundChoice === 'custom') {
    const url = getCustomSound();
    if (url) {
      try {
        const a = new Audio(url);
        a.loop = true; a.volume = 0.95;
        ringAudioEl = a;
        const pr = a.play();
        if (pr) pr.catch(() => { if (ringAudioEl === a) { ringAudioEl = null; startRingMelodyLoop(); } });
        customOk = true;
      } catch (e) {}
    }
  }
  if (!customOk) startRingMelodyLoop();
  try { vibrate([350, 150, 350, 150, 350]); } catch (e) {}
  ringVibTimer = setInterval(() => { try { vibrate([350, 150, 350]); } catch (e) {} }, 1600);
  ringStopTimer = setTimeout(stopForegroundRing, 120000);
}
function stopForegroundRing(silent) {
  if (ringMelodyTimer) { clearInterval(ringMelodyTimer); ringMelodyTimer = null; }
  if (ringVibTimer) { clearInterval(ringVibTimer); ringVibTimer = null; }
  if (ringStopTimer) { clearTimeout(ringStopTimer); ringStopTimer = null; }
  try { if (ringAudioEl) { ringAudioEl.pause(); ringAudioEl.removeAttribute('src'); ringAudioEl = null; } } catch (e) {}
  stopTone();
  try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {}
  if (!silent) { const ov = $('#alarm-ring'); if (ov) ov.hidden = true; }
}

function playSoundByChoice(choice) {
  initAudio();
  if (choice === 'custom') {
    const url = getCustomSound();
    if (url) {
      try {
        const a = new Audio(url); a.volume = 0.95;
        const pr = a.play();
        if (pr) pr.catch(() => adhanAlert());
        return;
      } catch (e) {}
    }
  }
  if (choice === 'built') { playAdhanMelody(11000); return; }
  adhanAlert();
}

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
  tasbeeh: { dhikrIdx: 0, count: 0, target: 100, total: 0, totalToday: 0, totalDate: '', rounds: 0, roundsToday: 0 },
  notifEnabled: false,
  notifIds: [],
  palette: 'emerald',
  pattern: 'stars',
  themeMode: null, // 'dark' | 'light' | 'auto' — يُشتق من theme القديم عند عدم وجوده
  reciter: 'ar.alafasy',
  showTranslation: false,
  eco: true, // توفير البيانات والبطارية: صوت 64kbps + تخزين مؤقت للتلاوة
  tzOverride: null, // تجاوز يدوي للمنطقة الزمنية المعروضة (null = تلقائي)
  settingsOpen: {}, // حالة طيّ مجموعات الإعدادات
  prayerSound: 'built', // 'built' | 'default' | 'custom' — الافتراضي يرن كالمنبه
  prayerReminders: {
    fajr: { on: true, mins: 10 }, dhuhr: { on: true, mins: 10 },
    asr: { on: true, mins: 10 }, maghrib: { on: true, mins: 5 }, isha: { on: true, mins: 10 },
  },
  alarmsCustom: [],
  alarmSeq: 1,
  zakat: {
    currency: 'EUR', nisab: 'gold', goldPrice: '', silverPrice: '', hawl: true,
    cash: '', stocks: '', goldGrams: '', goldValue: '', silverGrams: '', silverValue: '',
    trade: '', receivables: '', estate: '', debts: '',
    agWeight: '', agPrice: '', agRate: '10', lvSheep: '', lvCattle: '', lvCamels: '',
  },
};
let state;
try {
  state = { ...defaults, ...(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')) };
  state.tasbeeh = { ...defaults.tasbeeh, ...(state.tasbeeh || {}) };
  state.adhkarProgress = state.adhkarProgress || {};
  state.bookmarks = Array.isArray(state.bookmarks) ? state.bookmarks : [];
  state.prayerReminders = { ...defaults.prayerReminders, ...(state.prayerReminders || {}) };
  for (const k of Object.keys(defaults.prayerReminders)) {
    state.prayerReminders[k] = { ...defaults.prayerReminders[k], ...(state.prayerReminders[k] || {}) };
  }
  state.zakat = { ...defaults.zakat, ...(state.zakat || {}) };
  state.alarmsCustom = Array.isArray(state.alarmsCustom) ? state.alarmsCustom : [];
  if (!state.themeMode) state.themeMode = state.theme || 'dark';
  if (!PALETTES.some((x) => x.id === state.palette)) state.palette = 'emerald';
  if (!RECITERS.some((x) => x.id === state.reciter)) state.reciter = 'ar.alafasy';
} catch (e) { state = { ...defaults }; }
function save() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {} }

/* حفظ مضمون عند إخفاء التطبيق أو إغلاقه — حتى لا يضيع عدّ الاستغفار والأذكار */
function bindPersistenceFlush() {
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { save(); stopTicker(); stopCompassListener(); }
    else {
      startTicker(); tick(); checkForegroundReminders();
      const qv = $('#view-qibla'); if (qv && qv.classList.contains('active')) startCompassListener();
    }
  });
}

/* تصفير إحصائية «اليوم» فقط عند تغيّر التاريخ — العدّاد الحالي والجولات الكلية محفوظان دائماً */
function rollTasbeehDay() {
  const t = state.tasbeeh;
  const today = String(daySeed());
  if (t.totalDate !== today) { t.totalToday = 0; t.roundsToday = 0; t.totalDate = today; }
  if (typeof t.totalToday !== 'number') t.totalToday = t.total || 0;
  if (typeof t.roundsToday !== 'number') t.roundsToday = 0;
}
function bumpTasbeehTotal() {
  rollTasbeehDay();
  state.tasbeeh.total++; state.tasbeeh.totalToday++;
}

const isBookmarked = (s, a) => state.bookmarks.some((b) => b.s === s && b.a === a);
function toggleBookmark(s, a) {
  if (isBookmarked(s, a)) state.bookmarks = state.bookmarks.filter((b) => !(b.s === s && b.a === a));
  else state.bookmarks.push({ s, a });
  save();
}

/* ================= الموقع ومواقيت الصلاة ================= */
function currentCity() {
  if (state.cityId === 'geo' && state.geo) {
    return { id: 'geo', name: state.geo.name || 'موقعي الحالي', lat: state.geo.lat, lng: state.geo.lng, tz: state.tzOverride || state.geo.tz || PrayerService.deviceTz() };
  }
  const c = CITIES.find((x) => x.id === state.cityId) || CITIES.find((x) => x.id === 'gravelines');
  return { ...c, tz: state.tzOverride || c.tz || PrayerService.deviceTz() };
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
  renderReminderSummary();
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
let tickTimer = null;
function startTicker() { if (!tickTimer) tickTimer = setInterval(tick, 1000); }
function stopTicker() { if (tickTimer) { clearInterval(tickTimer); tickTimer = null; } }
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
        startForegroundRing(state.prayerSound, `حان الآن وقت صلاة ${prayerInfo.next.name} — تقبل الله`, 'الأذان');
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
    // تصفير إحصائية اليوم فقط (العدّاد الحالي والجولات الكلية لا يُمسان)
    const beforeToday = state.tasbeeh.totalToday;
    rollTasbeehDay();
    if (state.tasbeeh.totalToday !== beforeToday) { save(); renderTasbeeh(); }
    checkForegroundReminders();
    renderRamadanChip();
  }
}

/* ================= إشعارات الصلاة (أندرويد) ================= */
const PRAYER_REMINDER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

async function ensurePrayerChannels() {
  try {
    if (localStorage.getItem('eslam-adhan-channel-v') !== '2') {
      try { await LocalNotifications.deleteChannel({ id: 'prayer-adhan' }); } catch (e) {}
      try { localStorage.setItem('eslam-adhan-channel-v', '2'); } catch (e) {}
    }
  } catch (e) {}
  try {
    await LocalNotifications.createChannel({
      id: 'prayer-adhan', name: 'تنبيهات الصلاة — الأذان',
      description: 'تنبيهات مواقيت الصلاة بنغمة الأذان المدمجة',
      sound: 'adhan_tone.wav', importance: 4,
    });
  } catch (e) {}
  try {
    await LocalNotifications.createChannel({
      id: 'eslam-alerts', name: 'تنبيهات التطبيق',
      description: 'تنبيهات الصلاة والمنبهات بصوت النظام الافتراضي',
      importance: 4,
    });
  } catch (e) {}
}
function notifChannelFor(soundChoice) {
  // كل تنبيه على قناة صريحة منشأة: الأذان المدمج على 'prayer-adhan'، وصوت النظام على 'eslam-alerts'
  return (soundChoice === 'built' || soundChoice === 'custom') ? 'prayer-adhan' : 'eslam-alerts';
}
function nextAlarmDate(al) {
  const parts = String(al.time || '').split(':').map(Number);
  if (parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) return null;
  const now = new Date();
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), parts[0], parts[1], 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  return at;
}

const DeviceSettings = (() => { try { return registerPlugin('DeviceSettings'); } catch (e) { return null; } })();

/* ضمان إذن المنبهات الدقيقة — بدونه تتحول التنبيهات على أندرويد 13+ إلى مؤقتات غير دقيقة تتأخر كثيراً عند إغلاق التطبيق */
async function ensureExactAlarmPermission() {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const st = await LocalNotifications.checkExactNotificationSetting();
    if (st && st.exact_alarm === 'granted') return true;
    toast('يلزم إذن «المنبهات الدقيقة» لتصل التنبيهات في وقتها حتى والتطبيق مغلق — فعّله من الشاشة التالية ثم عد');
    await LocalNotifications.changeExactNotificationSetting();
    const st2 = await LocalNotifications.checkExactNotificationSetting();
    return !!(st2 && st2.exact_alarm === 'granted');
  } catch (e) { return true; }
}

async function ensureFullScreenPermission() {
  if (!Capacitor.isNativePlatform() || !DeviceSettings) return true;
  try {
    const fr = await DeviceSettings.fullScreenStatus();
    if (!fr || fr.enabled !== false) return true;
    toast('ليرن التنبيه ملء الشاشة كالمنبه الحقيقي فعّل «ملء الشاشة» من الشاشة التالية');
    await DeviceSettings.openFullScreenIntentSettings();
    return false;
  } catch (e) { return true; }
}

async function refreshNotifPermissionStatuses() {
  const exEl = $('#exact-status');
  const baEl = $('#battery-status');
  const npEl = $('#notif-perm-status');
  const pdEl = $('#pending-status');
  const fsEl = $('#fs-status');
  if (!exEl && !baEl && !npEl && !pdEl) return;
  if (!Capacitor.isNativePlatform()) {
    if (exEl) exEl.textContent = 'في المتصفح: التنبيهات الصوتية تعمل أثناء فتح التطبيق فقط — ثبّت نسخة APK لتصلك التنبيهات والتطبيق مغلق تماماً ودون إنترنت.';
    if (baEl) baEl.textContent = '';
    if (npEl) npEl.textContent = '';
    if (pdEl) pdEl.textContent = 'اختبار التنبيه متاح داخل نسخة APK فقط.';
    if (fsEl) fsEl.textContent = '';
    return;
  }
  try {
    const cp = await LocalNotifications.checkPermissions();
    const disp = cp && cp.display;
    let appEnabled = true;
    try { if (DeviceSettings) { const ns = await DeviceSettings.notificationStatus(); appEnabled = !ns || ns.enabled !== false; } } catch (e) {}
    if (npEl) {
      if (!appEnabled) npEl.textContent = 'إشعارات التطبيق متوقفة من إعدادات النظام — فعّلها من الزر التالي.';
      else if (disp === 'granted') npEl.textContent = 'إذن الإشعارات مفعّل ✓';
      else if (disp === 'denied') npEl.textContent = 'إذن الإشعارات مرفوض — لن تظهر أي تنبيهات. امنحه من الزر التالي.';
      else npEl.textContent = 'لم يُمنح إذن الإشعارات بعد — فعّل «تنبيهات الصلاة» من الأعلى.';
    }
  } catch (e) {}
  try {
    const pend = await LocalNotifications.getPending();
    const list = (pend && pend.notifications) || [];
    const now = Date.now();
    const upcoming = list
      .map((n) => ({ n, at: n.schedule && n.schedule.at ? new Date(n.schedule.at).getTime() : 0 }))
      .filter((x) => x.at > now)
      .sort((a, b) => a.at - b.at);
    if (pdEl) {
      if (upcoming.length) {
        const nx = upcoming[0];
        const when = new Date(nx.at).toLocaleString('ar', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        pdEl.textContent = `التنبيهات المجدولة فعلاً على جهازك: ${upcoming.length} — التالي: «${nx.n.title || 'تنبيه'}» ${when}.`;
      } else {
        pdEl.textContent = 'لا تنبيهات مجدولة حالياً — فعّل «تنبيهات الصلاة» من الأعلى (سيظهر طلب إذن الإشعارات) واضغط زر الاختبار للتجربة.';
      }
    }
  } catch (e) {}
  try {
    const st = await LocalNotifications.checkExactNotificationSetting();
    const ok = !!(st && st.exact_alarm === 'granted');
    if (exEl) exEl.textContent = ok
      ? 'المنبهات الدقيقة مفعّلة ✓ — ستصلك التنبيهات في وقتها حتى والتطبيق مغلق ودون اتصال بالإنترنت.'
      : 'المنبهات الدقيقة غير مفعّلة — قد تتأخر التنبيهات كثيراً عند إغلاق التطبيق. فعّلها بالزر التالي.';
  } catch (e) { if (exEl) exEl.textContent = ''; }
  try {
    let fsOk = true;
    if (DeviceSettings) { const fr = await DeviceSettings.fullScreenStatus(); fsOk = !fr || fr.enabled !== false; }
    if (fsEl) fsEl.textContent = fsOk
      ? 'ملء الشاشة عند الأذان مفعّل ✓ — سيظهر التنبيه كالمنبه الحقيقي تمام الشاشة حتى والهاتف مقفل، ويستمر حتى تفتح التطبيق.'
      : 'ملء الشاشة غير مفعّل — قد يظهر التنبيه كإشعار عادي. فعّله من الزر التالي ليظهر كالمنبه تماماً.';
  } catch (e) {}
  try {
    if (!DeviceSettings) throw new Error('no plugin');
    const res = await DeviceSettings.batteryOptimizationStatus();
    const ignored = !!(res && res.ignored);
    if (baEl) baEl.textContent = ignored
      ? 'تحسين بطارية التطبيق معطّل ✓ — لن يغلقه النظام في الخلفية، والتنبيهات مضمونة في وقتها.'
      : 'تنبيه: تحسين البطارية قد يغلق التطبيق في الخلفية على بعض الأجهزة ويمنع وصول التنبيهات. عطّله بالزر التالي واختر «السماح» لهذا التطبيق.';
  } catch (e) {
    if (baEl) baEl.textContent = 'على أجهزة شاومي وسامسونج وهواوي: عطّل «تحسين البطارية» عن هذا التطبيق من إعدادات النظام لضمان وصول التنبيهات والتطبيق مغلق.';
  }
}

async function scheduleTestNotification() {
  if (!Capacitor.isNativePlatform()) { toast('اختبار التنبيه متاح داخل تطبيق أندرويد — ثبّت APK للتجربة'); return; }
  try {
    const perm = await LocalNotifications.requestPermissions();
    if (!perm || perm.display !== 'granted') {
      toast('امنح إذن الإشعارات أولاً من زر «فتح إعدادات إشعارات التطبيق»');
      refreshNotifPermissionStatuses();
      return;
    }
    await ensurePrayerChannels();
    const at = new Date(Date.now() + 15000);
    await LocalNotifications.schedule({ notifications: [{
      id: 777001,
      title: 'تنبيه اختباري من تطبيق إسلام',
      body: 'إذا رأيت هذا الإشعار فالتنبيهات تعمل حتى والتطبيق مغلق. جرّب الاختبار الحقيقي: أغلق التطبيق تماماً وانتظر وقت الصلاة.',
      channelId: 'prayer-adhan',
      fullScreenIntent: true,
      ongoing: true,
      autoCancel: false,
      extra: { eslamAlarm: true, kind: 'test', label: 'تنبيه اختباري', sound: 'built' },
      schedule: { at, allowWhileIdle: true },
    }]});
    toast('تمت الجدولة: بعد 15 ثانية سيصلك إشعار اختباري — اقفل الشاشة الآن وانتظره');
    refreshNotifPermissionStatuses();
  } catch (e) { toast('تعذّرت جدولة التنبيه الاختباري'); }
}

function notifSignature() {
  try {
    return JSON.stringify({
      e: !!state.notifEnabled, s: state.prayerSound, c: state.cityId, g: state.geo || null,
      m: state.methodId, md: state.madhab, tz: state.tzOverride || null, r: state.prayerReminders,
      a: (state.alarmsCustom || []).map((a) => [a.id, a.time, a.label, a.sound, a.enabled]),
    });
  } catch (e) { return ''; }
}
async function syncNotifications(force = false) {
  if (!Capacitor.isNativePlatform()) return;
  const sig = notifSignature();
  if (!force && sig && sig === state.notifSig) return; // لا تغيير في الإعدادات — إعادة الجدولة تهدر البطارية دون فائدة
  const ids = state.notifIds || [];
  try {
    if (!state.notifEnabled && !(state.alarmsCustom || []).some((a) => a.enabled)) {
      if (ids.length) { try { await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) }); } catch (e) {} }
      state.notifIds = []; state.notifSig = sig; save();
      refreshNotifPermissionStatuses();
      return;
    }
    const perm = await LocalNotifications.requestPermissions();
    if (!perm || perm.display !== 'granted') {
      toast('إذن الإشعارات غير ممنوح — تظهر التنبيهات بعد منحه من زر «فتح إعدادات إشعارات التطبيق» في الإعدادات (الإعدادات مجدولة وستعمل فور المنح)');
    }
    if (ids.length) { try { await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) }); } catch (e) {} }
    await ensurePrayerChannels();
    const items = [];
    let id = 3000;
    const pc = currentCity();
    if (state.notifEnabled && pc.lat != null) {
      const now = new Date();
      for (let d = 0; d < 7; d++) {
        const date = PrayerService.todayInTz(pc.tz);
        date.setDate(date.getDate() + d);
        const { times } = PrayerService.getTimes(pc.lat, pc.lng, pc.tz, state.methodId, state.madhab, date);
        for (const k of PRAYER_REMINDER_KEYS) {
          const rem = state.prayerReminders[k];
          if (!rem || !rem.on || !times[k]) continue;
          const at = new Date(times[k].getTime() - (rem.mins || 0) * 60000);
          if (at <= now) continue;
          items.push({
            id: id++,
            title: rem.mins > 0 ? `تذكير: صلاة ${PrayerService.PRAYER_NAMES[k]} بعد ${rem.mins} دقيقة` : `حان الآن وقت صلاة ${PrayerService.PRAYER_NAMES[k]}`,
            body: `${PrayerService.PRAYER_NAMES[k]} • ${PrayerService.fmtTime(times[k], pc.tz)} — ${pc.name}`,
            channelId: notifChannelFor(state.prayerSound),
            ...(!rem.mins ? { fullScreenIntent: true, ongoing: true, autoCancel: false } : {}),
            ...(!rem.mins ? { extra: { eslamAlarm: true, kind: 'prayer', label: `صلاة ${PrayerService.PRAYER_NAMES[k]}`, sound: state.prayerSound } } : {}),
            schedule: { at, allowWhileIdle: true },
          });
        }
      }
    }
    for (const al of (state.alarmsCustom || [])) {
      if (!al.enabled) continue;
      const at = nextAlarmDate(al);
      if (!at) continue;
      items.push({
        id: 9000 + al.id,
        title: al.label || 'منبّه',
        body: 'حان وقت المنبّه',
        channelId: notifChannelFor(al.sound),
        fullScreenIntent: true,
        ongoing: true,
        autoCancel: false,
        extra: { eslamAlarm: true, kind: 'custom', label: al.label || 'منبّه', sound: al.sound },
        schedule: { at, allowWhileIdle: true },
      });
    }
    if (items.length) {
      try { await LocalNotifications.schedule({ notifications: items }); }
      catch (e) {
        items.forEach((i) => { i.schedule.allowWhileIdle = false; });
        await LocalNotifications.schedule({ notifications: items });
      }
    }
    state.notifIds = items.map((i) => i.id); state.notifSig = sig; save();
    refreshNotifPermissionStatuses();
  } catch (e) { console.warn('LocalNotifications:', e); }
}

/* فحص التذكيرات والمنبهات أثناء فتح التطبيق (صوت مخصص من الجهاز يعمل هنا) */
let lastRemindKey = '';
let lastAlarmKey = '';
function checkForegroundReminders() {
  const now = new Date();
  try {
    if (state.notifEnabled) {
      const c = currentCity();
      if (c.lat != null) {
        const { times } = PrayerService.getTimes(c.lat, c.lng, c.tz, state.methodId, state.madhab);
        for (const k of PRAYER_REMINDER_KEYS) {
          const rem = state.prayerReminders[k];
          if (!rem || !rem.on || !times[k]) continue;
          const at = new Date(times[k].getTime() - (rem.mins || 0) * 60000);
          const key = 'rem:' + k + '@' + at.getTime();
          if (now >= at && now.getTime() - at.getTime() < 60000 && lastRemindKey !== key) {
            lastRemindKey = key;
            if (rem.mins > 0) {
              playSoundByChoice(state.prayerSound);
              vibrate([120, 60, 120]);
              toast(`تذكير: صلاة ${PrayerService.PRAYER_NAMES[k]} بعد ${rem.mins} دقيقة`);
            } else {
              startForegroundRing(state.prayerSound, `حان الآن وقت صلاة ${PrayerService.PRAYER_NAMES[k]}`, 'الأذان');
            }
          }
        }
      }
    }
    const hh = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    for (const al of (state.alarmsCustom || [])) {
      if (!al.enabled || al.time !== hh) continue;
      const key = 'al:' + al.id + '@' + now.toDateString();
      if (lastAlarmKey !== key) {
        lastAlarmKey = key;
        startForegroundRing(al.sound, al.label || 'منبّه', 'منبّه');
      }
    }
  } catch (e) {}
}

function syncNotifToggles() {
  ['#notif-toggle'].forEach((sel) => { const el = $(sel); if (el) el.checked = !!state.notifEnabled; });
}

/* ================= التنقل بين الشاشات ================= */
const VIEWS = ['home', 'quran', 'prayer', 'alarms', 'adhkar', 'tasbeeh', 'zakat', 'qibla', 'names', 'hadith', 'settings'];

/* الدرج الجانبي المنزلق بسلاسة */
function openDrawer() {
  const d = $('#drawer'), o = $('#drawer-overlay');
  if (!d || !o) return;
  d.classList.add('open');
  o.hidden = false;
  requestAnimationFrame(() => o.classList.add('show'));
}
function closeDrawer() {
  const d = $('#drawer'), o = $('#drawer-overlay');
  if (!d || !o) return;
  d.classList.remove('open');
  o.classList.remove('show');
  setTimeout(() => { o.hidden = true; }, 380);
}
let quranReady = false;

function showView(name) {
  if (!VIEWS.includes(name)) name = 'home';
  VIEWS.forEach((v) => { const el = $('#view-' + v); if (el) el.classList.toggle('active', v === name); });
  $$('#drawer-nav button').forEach((b) => b.classList.toggle('active', b.dataset.nav === name));
  closeDrawer();
  window.scrollTo({ top: 0 });
  if (name === 'quran' && !quranReady) { quranReady = true; renderSurahList(); }
  if (name === 'qibla') initCompass();
  else stopCompassListener();
  if (name === 'adhkar') renderAdhkar();
  if (name === 'zakat') renderZakatControls();
  if (name === 'settings') renderSettingsDynamic();
  if (name === 'alarms') renderAlarmsDynamic();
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
  zakat: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/></svg>',
  duas: '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21v-8.5M8 12.5 6.2 9.8c-.7-1 .8-2 1.7-1.2L8 9.5V4.8a1.4 1.4 0 0 1 2.8 0V9V3.6a1.4 1.4 0 0 1 2.8 0V9V4.4a1.4 1.4 0 0 1 2.8 0V11c0 4.5-2.6 10-8.4 10z"/></svg>',
};
const TILES_HOME = [
  ['quran', 'القرآن الكريم'], ['prayer', 'الصلاة'], ['adhkar', 'الأذكار'], ['tasbeeh', 'السبحة'],
  ['zakat', 'حاسبة الزكاة'], ['qibla', 'القبلة'], ['names', 'أسماء الله'], ['hadith', 'أحاديث', 'hadith'], ['hadith', 'أدعية', 'duas'],
];
const TILES_MORE = [
  ['qibla', 'بوصلة القبلة'], ['names', 'أسماء الله الحسنى'], ['hadith', 'الأحاديث', 'hadith'], ['hadith', 'الأدعية المأثورة', 'duas'],
];

function renderTiles(el, tiles) {
  if (!el) return;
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
  const trans = state.showTranslation ? await Quran.loadTranslation() : null;
  const tb = $('#reader-translate-btn');
  if (tb) tb.classList.toggle('active-sel', !!state.showTranslation);
  disableSelectMode(true);
  $('#reader-text').innerHTML = s.ayas.map((a, i) => {
    if (i < start) return '';
    const n = i + 1;
    const cls = ['ayah', isBookmarked(s.id, n) ? 'bookmarked' : ''].join(' ');
    const arabic = `<span class="${cls}" data-ayah="${n}" data-surah="${s.id}">${esc(a)}<span class="ayah-num">${n}</span></span>`;
    if (trans && trans.surahs && trans.surahs[s.id - 1]) {
      return `<span class="ayah-block">${arabic}<span class="translation-en">${esc(Quran.translationAyah(s.id, n))}</span></span>`;
    }
    return arabic + ' ';
  }).join('');
  $('#reader-end').textContent = '﴿صدق الله العظيم﴾';
  $('#reader-prev').disabled = s.id <= 1;
  $('#reader-next').disabled = s.id >= 114;
  const rn2 = $('#reader-next-2'); if (rn2) rn2.style.display = s.id >= 114 ? 'none' : '';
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
  stopAudio();
  disableSelectMode(true);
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
  rollTasbeehDay();
  $('#tasbeeh-total').textContent = t.totalToday;
  $('#tasbeeh-rounds').textContent = t.rounds;
  const C = 2 * Math.PI * 88;
  const ring = $('#tasbeeh-ring-fg');
  ring.style.strokeDasharray = C;
  const frac = t.target > 0 ? t.count / t.target : (t.count % 100) / 100;
  ring.style.strokeDashoffset = C * (1 - Math.min(frac, 1));
}

function tasbeehTap() {
  const t = state.tasbeeh;
  rollTasbeehDay();
  t.count++; t.total++; t.totalToday++;
  beep(520, 0.05);
  if (t.target > 0 && t.count >= t.target) {
    t.rounds++; t.roundsToday++;
    vibrate([90, 60, 90]);
    adhanAlert();
    toast(`أتممت ${t.target} مرة من «${TASBEEH[t.dhikrIdx]}» — تقبل الله`);
    t.count = 0;
  }
  save(); renderTasbeeh();
}

/* ================= القبلة والبوصلة ================= */
let compassListening = false;
let compassGotHeading = false;
let currentBearing = null;

function onOrient(e) {
  if (!$('#view-qibla').classList.contains('active')) return;
  let heading = null;
  if (e.webkitCompassHeading != null) heading = e.webkitCompassHeading;
  else if (e.alpha != null) heading = (360 - e.alpha) % 360;
  if (heading == null) return;
  if (!compassGotHeading) {
    compassGotHeading = true;
    $('#compass-status').textContent = 'البوصلة تعمل — أدر الهاتف (وهو مستوٍ) حتى يقع مؤشر الكعبة الذهبي في أعلى المؤشر تماماً.';
  }
  const rotor = $('#compass-rotor');
  if (rotor) rotor.setAttribute('transform', `rotate(${-heading} 150 150)`);
}
function startCompassListener() {
  if (compassListening) return;
  compassListening = true;
  window.addEventListener('deviceorientationabsolute', onOrient, true);
  window.addEventListener('deviceorientation', onOrient, true);
}
function stopCompassListener() {
  if (!compassListening) return;
  compassListening = false;
  window.removeEventListener('deviceorientationabsolute', onOrient, true);
  window.removeEventListener('deviceorientation', onOrient, true);
}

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
  startCompassListener();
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
  stopSpeech();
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
function effectiveTheme() {
  if (state.themeMode === 'auto') {
    try { return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch (e) { return 'dark'; }
  }
  return state.themeMode === 'light' ? 'light' : 'dark';
}
function applyAppearance() {
  document.body.dataset.theme = effectiveTheme();
  document.body.dataset.palette = state.palette || 'emerald';
  document.body.dataset.pattern = state.pattern || 'stars';
  $$('#theme-mode-tabs .seg-tab').forEach((b) => b.classList.toggle('active', b.dataset.thememode === state.themeMode));
  $$('#pattern-tabs .seg-tab').forEach((b) => b.classList.toggle('active', b.dataset.patternVal === state.pattern));
  $$('#palette-grid .palette-btn').forEach((b) => b.classList.toggle('active', b.dataset.palette === state.palette));
  const rng = $('#font-range'); if (rng) rng.value = state.fontSize;
  const tt = $('#trans-toggle'); if (tt) tt.checked = !!state.showTranslation;
  const ecoEl = $('#eco-toggle'); if (ecoEl) ecoEl.checked = !!state.eco;
}
function setThemeMode(m) { state.themeMode = m; state.theme = effectiveTheme(); save(); applyAppearance(); }
function setTheme(t) { setThemeMode(t); }

/* ================= التلاوة الصوتية (AlQuranCloud CDN) ================= */
let audioEl = null;
let playMode = 'single';
let playState = { surah: 0, ayah: 0 };
let audioFallbackStage = 0;

function reciterById(id) { return RECITERS.find((r) => r.id === id) || RECITERS[0]; }
function ayahAudioUrl(reciter, surahId, ayahNum, bitrate) {
  const g = Quran.globalAyahNumber(surahId, ayahNum);
  return `https://cdn.islamic.network/quran/audio/${bitrate || reciter.bitrate}/${reciter.id}/${g}.mp3`;
}
function ensureAudio() {
  if (!audioEl) {
    audioEl = new Audio();
    audioEl.preload = 'auto';
    audioEl.addEventListener('ended', onAudioEnded);
    audioEl.addEventListener('error', onAudioError);
  }
  return audioEl;
}
function setPlayerToggleIcon(playing) {
  const b = $('#player-toggle');
  if (b) b.textContent = playing ? '⏸' : '▶';
}
function showPlayer(surahId, ayahNum, reciter) {
  const s = Quran.surah(surahId);
  const bar = $('#audio-player');
  if (!bar) return;
  bar.hidden = false;
  $('#player-title').textContent = `سورة ${s ? s.name : ''} — الآية ${ayahNum}`;
  $('#player-sub').textContent = reciter.name + (playMode === 'surah' ? ' • تشغيل متواصل للسورة' : '');
  setPlayerToggleIcon(true);
}
function hidePlayer() { const b = $('#audio-player'); if (b) b.hidden = true; }
function highlightPlayingAyah(surahId, ayahNum) {
  $$('#reader-text .ayah.playing').forEach((e) => e.classList.remove('playing'));
  if (!readerSurah || readerSurah.id !== surahId) return;
  const el = $(`#reader-text .ayah[data-ayah="${ayahNum}"]`);
  if (el) {
    el.classList.add('playing');
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
  }
}
/* التخزين المؤقت للتلاوات: تشغيل دون اتصال بعد أول مرة وتوفير بيانات */
const AUDIO_CACHE_NAME = 'eslam-audio-v1';
let playToken = 0;
let currentObjectUrl = '';
function effectiveBitrate(rec) { return state.eco ? Math.min(rec.bitrate || 128, 64) : (rec.bitrate || 128); }
function revokeCurrentObjectUrl() {
  if (currentObjectUrl) { try { URL.revokeObjectURL(currentObjectUrl); } catch (e) {} currentObjectUrl = ''; }
}
async function audioCacheResolve(url) {
  if (typeof caches === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) { const blob = await hit.blob(); return URL.createObjectURL(blob); }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, 9000) : null;
    let res;
    try { res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined); }
    finally { if (timer) clearTimeout(timer); }
    if (!res || !res.ok) return null;
    const clone = res.clone();
    const blob = await res.blob();
    try {
      await cache.put(url, clone);
      const keys = await cache.keys();
      if (keys.length > 80) {
        const old = keys.slice(0, keys.length - 60);
        for (const k of old) { try { await cache.delete(k); } catch (e) {} }
      }
    } catch (e) {}
    return URL.createObjectURL(blob);
  } catch (e) { return null; }
}
function prefetchNextAyah() {
  if (playMode !== 'surah' || !playState.surah) return;
  const s = Quran.surah(playState.surah);
  if (!s || playState.ayah >= s.ayasCount) return;
  const rec = reciterById(state.reciter);
  const url = ayahAudioUrl(rec, playState.surah, playState.ayah + 1, effectiveBitrate(rec));
  audioCacheResolve(url).then((u) => { if (u) { try { URL.revokeObjectURL(u); } catch (e) {} } }).catch(() => {});
}
async function playAyah(surahId, ayahNum, mode = 'single') {
  stopSpeech();
  playMode = mode;
  const token = ++playToken;
  const rec = reciterById(state.reciter);
  const bitrate = effectiveBitrate(rec);
  playState = { surah: surahId, ayah: ayahNum, bitrate };
  audioFallbackStage = 0;
  const a = ensureAudio();
  try { a.pause(); } catch (e) {}
  revokeCurrentObjectUrl();
  showPlayer(surahId, ayahNum, rec);
  highlightPlayingAyah(surahId, ayahNum);
  readerAyah = ayahNum;
  const url = ayahAudioUrl(rec, surahId, ayahNum, bitrate);
  try {
    const objectUrl = await audioCacheResolve(url);
    if (token !== playToken) { if (objectUrl) { try { URL.revokeObjectURL(objectUrl); } catch (e) {} } return; }
    if (objectUrl) { currentObjectUrl = objectUrl; a.src = objectUrl; }
    else a.src = url;
    const pr = a.play();
    if (pr) pr.catch(() => { if (token === playToken) { toast('تعذّر تشغيل التلاوة — تحقق من الاتصال بالإنترنت'); hidePlayer(); } });
    prefetchNextAyah();
  } catch (e) {
    if (token === playToken) {
      try { a.src = url; const pr2 = a.play(); if (pr2) pr2.catch(() => {}); } catch (e2) {}
    }
  }
}
function onAudioEnded() {
  if (playMode === 'surah') {
    const s = Quran.surah(playState.surah);
    if (s && playState.ayah < s.ayasCount) { playAyah(playState.surah, playState.ayah + 1, 'surah'); return; }
    toast('انتهت السورة — تقبل الله');
  }
  setPlayerToggleIcon(false);
}
function onAudioError() {
  if (!audioEl || !playState.surah) return;
  revokeCurrentObjectUrl();
  const rec = reciterById(state.reciter);
  if (audioFallbackStage === 0) {
    audioFallbackStage = 1;
    const alt = playState.bitrate === 64 ? 128 : 64;
    playState.bitrate = alt;
    audioEl.src = ayahAudioUrl(rec, playState.surah, playState.ayah, alt);
    const pr = audioEl.play(); if (pr) pr.catch(() => onAudioError());
    return;
  }
  if (audioFallbackStage === 1 && rec.id !== 'ar.alafasy') {
    audioFallbackStage = 2;
    playState.bitrate = state.eco ? 64 : 128;
    audioEl.src = ayahAudioUrl(RECITERS[0], playState.surah, playState.ayah, playState.bitrate);
    const pr = audioEl.play(); if (pr) pr.catch(() => onAudioError());
    return;
  }
  toast('تعذّر تحميل صوت هذه الآية من هذا القارئ');
  setPlayerToggleIcon(false);
}
function stopAudio() {
  playToken++;
  revokeCurrentObjectUrl();
  try { if (audioEl) { audioEl.pause(); audioEl.removeAttribute('src'); audioEl.load(); } } catch (e) {}
  playState = { surah: 0, ayah: 0 };
  $$('#reader-text .ayah.playing').forEach((e) => e.classList.remove('playing'));
  hidePlayer();
}

/* ================= التفسير والنطق الصوتي ================= */
const TAFSIR_CACHE_KEY = 'eslam-tafsir-cache-v1';
function tafsirCacheGet(k) { try { return (JSON.parse(localStorage.getItem(TAFSIR_CACHE_KEY) || '{}'))[k] || null; } catch (e) { return null; } }
function tafsirCacheSet(k, v) {
  try {
    const c = JSON.parse(localStorage.getItem(TAFSIR_CACHE_KEY) || '{}');
    c[k] = v;
    const keys = Object.keys(c);
    if (keys.length > 220) keys.slice(0, 60).forEach((x) => delete c[x]);
    localStorage.setItem(TAFSIR_CACHE_KEY, JSON.stringify(c));
  } catch (e) {}
}
async function fetchTafsirText(edition, surahId, ayahNum) {
  const g = Quran.globalAyahNumber(surahId, ayahNum);
  const key = edition + ':' + g;
  const hit = tafsirCacheGet(key);
  if (hit) return hit;
  const res = await fetch(`https://api.alquran.cloud/v1/ayah/${g}/${edition}`);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  const txt = (j && j.data && j.data.text) || '';
  if (txt) tafsirCacheSet(key, txt);
  return txt;
}
function speakText(text, lang) {
  try {
    if (!('speechSynthesis' in window)) { toast('النطق الصوتي غير متاح على هذا الجهاز'); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang; u.rate = 0.95; u.pitch = 1;
    const voices = speechSynthesis.getVoices();
    const v = voices.find((x) => x.lang && x.lang.toLowerCase().startsWith(lang.slice(0, 2)));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch (e) { toast('تعذّر النطق الصوتي على هذا الجهاز'); }
}
function stopSpeech() { try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) {} }

async function openTafsir(surahId, ayahNum) {
  const s = Quran.surah(surahId);
  const arabic = s ? (s.ayas[ayahNum - 1] || '') : '';
  await Quran.loadTranslation();
  const en = Quran.translationAyah(surahId, ayahNum);
  openSheet(`
    <h3 style="font-size:24px">تفسير سورة ${esc(s ? s.name : '')} — آية ${ayahNum}</h3>
    <p class="quote-text" style="text-align:center">${esc(arabic)}</p>
    <label class="field-label">مصدر التفسير العربي</label>
    <select id="tafsir-edition" class="select tafsir-edition">${TAFSIR_EDITIONS.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select>
    <div id="tafsir-ar-box" class="tafsir-box"><h5>التفسير</h5><p class="tafsir-loading">جارٍ جلب التفسير… (يحتاج اتصالاً بالإنترنت)</p></div>
    <div class="tafsir-box"><h5>English — M.H. Shakir translation</h5><p class="tafsir-en">${esc(en || '—')}</p></div>
    <div class="row-btns">
      <button class="btn btn-gold btn-sm" id="tafsir-speak-ar">استمع للتفسير عربياً</button>
      <button class="btn btn-ghost btn-sm" id="tafsir-speak-en">Listen in English</button>
      <button class="btn btn-ghost btn-sm" id="tafsir-copy">نسخ التفسير</button>
      <button class="btn btn-ghost btn-sm" id="tafsir-close">إغلاق</button>
    </div>`);
  let currentAr = '';
  const loadAr = async () => {
    const ed = $('#tafsir-edition').value;
    const box = $('#tafsir-ar-box');
    box.innerHTML = '<h5>التفسير</h5><p class="tafsir-loading">جارٍ جلب التفسير…</p>';
    try {
      currentAr = await fetchTafsirText(ed, surahId, ayahNum);
      box.innerHTML = `<h5>التفسير — ${esc(TAFSIR_EDITIONS.find((x) => x.id === ed).name)}</h5><p class="tafsir-ar">${esc(currentAr || 'لا يتوفر تفسير لهذه الآية في هذا المصدر.')}</p>`;
    } catch (e) {
      currentAr = '';
      box.innerHTML = '<h5>التفسير</h5><p class="tafsir-loading">تعذّر جلب التفسير الآن (تحقق من الاتصال بالإنترنت). الترجمة الإنجليزية بالأسفل متاحة دون اتصال.</p>';
    }
  };
  $('#tafsir-edition').addEventListener('change', loadAr);
  $('#tafsir-close').onclick = closeSheet;
  $('#tafsir-speak-ar').onclick = async () => { if (!currentAr) await loadAr(); if (currentAr) speakText(currentAr, 'ar-SA'); else toast('التفسير غير متاح حالياً'); };
  $('#tafsir-speak-en').onclick = () => { if (en) speakText(en, 'en-US'); else toast('الترجمة غير متاحة'); };
  $('#tafsir-copy').onclick = () => copyText(`${arabic}\n\nالتفسير: ${currentAr}\n\nEnglish: ${en}`, 'تم نسخ التفسير');
  loadAr();
}

async function openRangeTafsir(start, end) {
  const sid = readerSurah.id;
  const s = Quran.surah(sid);
  await Quran.loadTranslation();
  openSheet(`
    <h3 style="font-size:24px">تفسير الآيات ${start} – ${end}</h3>
    <p class="hint">سورة ${esc(s ? s.name : '')} • ${end - start + 1} آية — التفسير الميسّر عربياً مع الترجمة الإنجليزية</p>
    <div id="range-tafsir-list"><p class="tafsir-loading">جارٍ تجهيز التفسير…</p></div>
    <div class="row-btns"><button class="btn btn-ghost btn-sm" id="range-close">إغلاق</button></div>`);
  $('#range-close').onclick = closeSheet;
  let html = '';
  for (let a = start; a <= end; a++) {
    const arText = s ? (s.ayas[a - 1] || '') : '';
    const en = Quran.translationAyah(sid, a);
    let ar = '';
    try { ar = await fetchTafsirText('ar.muyassar', sid, a); } catch (e) {}
    html += `<div class="tafsir-box"><h5>الآية ${a}</h5><p class="tafsir-ar">${esc(arText)}</p>${ar ? `<p class="tafsir-ar" style="font-size:17px">${esc(ar)}</p>` : ''}${en ? `<p class="tafsir-en">${esc(en)}</p>` : ''}</div>`;
    const listEl = $('#range-tafsir-list');
    if (listEl) listEl.innerHTML = html;
    else break;
  }
}

/* ================= تحديد نطاق آيات للتفسير ================= */
let selectMode = false;
let selStart = null, selEnd = null;
function paintSelection() {
  $$('#reader-text .selected-range').forEach((e) => e.classList.remove('selected-range'));
  if (selStart == null || !readerSurah) return;
  const end = selEnd == null ? selStart : selEnd;
  $$('#reader-text .ayah').forEach((el) => {
    const n = +el.dataset.ayah;
    if (n >= selStart && n <= end) {
      el.classList.add('selected-range');
      const blk = el.closest('.ayah-block');
      if (blk) blk.classList.add('selected-range');
    }
  });
  const bar = $('#selection-bar');
  bar.hidden = false;
  $('#selection-label').textContent = selEnd == null
    ? `الآية ${selStart} — اضغط آخر آية لتحديد النطاق`
    : `الآيات ${selStart} – ${selEnd} (${selEnd - selStart + 1} آية)`;
}
function disableSelectMode(silent) {
  selectMode = false; selStart = null; selEnd = null;
  $$('#reader-text .selected-range').forEach((e) => e.classList.remove('selected-range'));
  const bar = $('#selection-bar'); if (bar) bar.hidden = true;
  const b = $('#reader-select-btn'); if (b) b.classList.remove('active-sel');
  if (!silent) toast('أُلغي وضع التحديد');
}
function handleSelectTap(ayahNum) {
  if (selStart == null || selEnd != null) { selStart = ayahNum; selEnd = null; }
  else if (ayahNum >= selStart) selEnd = ayahNum;
  else { selEnd = selStart; selStart = ayahNum; }
  paintSelection();
  vibrate(20);
}

/* ================= العد التنازلي لرمضان (بطاقة الرئيسية) ================= */
function renderRamadanChip() {
  const chip = $('#ramadan-chip');
  if (!chip) return;
  const r = PrayerService.daysUntilRamadan();
  if (!r) { chip.hidden = true; return; }
  const dateStr = r.date.toLocaleDateString('ar', { day: 'numeric', month: 'long', year: 'numeric' });
  let txt;
  if (r.days === 0) txt = 'اليوم أول أيام رمضان! تقبل الله منكم';
  else if (r.days === 1) txt = `غداً أول أيام رمضان (${dateStr}) — اللهم بلّغنا رمضان`;
  else txt = `باقي ${r.days} يوماً على رمضان (${dateStr})`;
  $('#ramadan-text').textContent = txt;
  chip.hidden = false;
}

/* ================= حاسبة الزكاة ================= */
let zakatInitDone = false;
function fmtMoney(v, code) {
  try { return new Intl.NumberFormat('ar', { style: 'currency', currency: code, maximumFractionDigits: 0 }).format(v); }
  catch (e) { return v.toLocaleString('ar') + ' ' + ((CURRENCIES.find((c) => c.code === code) || {}).symbol || code); }
}
function zNum(key) { const v = parseFloat(state.zakat[key]); return isNaN(v) || v < 0 ? 0 : v; }

function sheepDue(n) {
  if (n < 40) return 'لا شيء (أقل من النصاب)';
  if (n <= 120) return '1 شاة';
  if (n <= 200) return '2 شاتان';
  if (n <= 300) return '3 شياه';
  return `${Math.floor(n / 100)} شياه (واحدة عن كل مئة)`;
}
function cattleDue(n) {
  if (n < 30) return 'لا شيء (أقل من النصاب)';
  const TAB = [[120, '3 مسنّات'], [110, '2 مسنّتان + 1 تبيع'], [100, '1 مسنّة + 2 تبيع'], [90, '3 أتبعة'], [80, '2 مسنّتان'], [70, '1 مسنّة + 1 تبيع'], [60, '2 تبيعان'], [40, '1 مسنّة'], [30, '1 تبيع (أو تبيعة)']];
  for (const [min, txt] of TAB) if (n >= min) return txt;
  let mus = Math.floor(n / 40), rem = n - mus * 40, tab = Math.floor(rem / 30);
  if (rem - tab * 30 >= 20 && mus > 0) { mus--; rem += 40; tab = Math.floor(rem / 30); }
  return `${tab} تبيع + ${mus} مسنّة تقريباً`;
}
function camelsDue(n) {
  if (n < 5) return 'لا شيء (أقل من النصاب)';
  if (n < 10) return '1 شاة';
  if (n < 15) return '2 شاتان';
  if (n < 20) return '3 شياه';
  if (n < 25) return '4 شياه';
  if (n < 30) return 'بنت مخاض';
  if (n < 36) return 'بنت لبون';
  if (n < 46) return 'حقّة';
  if (n < 61) return 'جذعة';
  if (n < 76) return 'بنت لبون';
  if (n < 91) return 'حقّتان';
  if (n < 121) return 'جذعتان';
  let hiqqa = Math.floor(n / 50), rem = n - hiqqa * 50, bint = Math.floor(rem / 40);
  if (rem - bint * 40 >= 30 && hiqqa > 0) { hiqqa--; rem += 50; bint = Math.floor(rem / 40); }
  return `${bint} بنت لبون + ${hiqqa} حقّة تقريباً (ما زاد عن 120)`;
}

function calcZakat() {
  const z = state.zakat;
  const code = z.currency;
  const goldPrice = zNum('goldPrice'), silverPrice = zNum('silverPrice');
  const nisab = z.nisab === 'silver' ? (silverPrice > 0 ? 595 * silverPrice : null) : (goldPrice > 0 ? 85 * goldPrice : null);
  const nisabEl = $('#z-nisab-value');
  if (nisabEl) nisabEl.textContent = nisab != null
    ? fmtMoney(nisab, code) + (z.nisab === 'silver' ? ' (595 غرام فضة)' : ' (85 غرام ذهب)')
    : 'أدخل سعر الغرام أولاً لحساب النصاب';
  const goldVal = (zNum('goldGrams') > 0 && goldPrice > 0) ? zNum('goldGrams') * goldPrice : zNum('goldValue');
  const silverVal = (zNum('silverGrams') > 0 && silverPrice > 0) ? zNum('silverGrams') * silverPrice : zNum('silverValue');
  const assets = zNum('cash') + zNum('stocks') + goldVal + silverVal + zNum('trade') + zNum('receivables') + zNum('estate');
  const zakatable = Math.max(0, assets - zNum('debts'));
  const due = (nisab != null && z.hawl && zakatable >= nisab) ? zakatable * 0.025 : 0;
  const set = (sel, v) => { const el = $(sel); if (el) el.textContent = v; };
  set('#z-total-assets', fmtMoney(assets, code));
  set('#z-zakatable', fmtMoney(zakatable, code));
  set('#z-due', due > 0 ? fmtMoney(due, code) : '0');
  let status;
  if (!z.hawl) status = 'الزكاة إنما تجب بعد مرور حول كامل على النصاب — أتمم الحول ثم أعد الحساب.';
  else if (nisab == null) status = 'أدخل سعر غرام الذهب أو الفضة (حسب نوع النصاب) لمعرفة هل بلغ مالك النصاب.';
  else if (zakatable < nisab) status = `لم يبلغ مالك الزكوي النصاب بعد (${fmtMoney(zakatable, code)} < ${fmtMoney(nisab, code)}) — لا زكاة عليك.`;
  else status = 'بلغ مالك النصاب وحال عليه الحول — أخرج 2.5% من الوعاء الزكوي.';
  set('#z-status', status);

  // الزروع
  const w = zNum('agWeight'), pr = zNum('agPrice'), rate = parseFloat(z.agRate) || 10;
  const agValue = w * pr;
  const agDue = w >= 653 ? agValue * rate / 100 : 0;
  set('#ag-result', w >= 653 ? `${fmtMoney(agDue, code)} (أو ${(w * rate / 100).toLocaleString('ar')} كغ من المحصول عيناً)` : fmtMoney(0, code));
  set('#ag-status', w >= 653
    ? `بلغ محصولك النصاب (653 كغ) — النسبة ${rate}% حسب طريقة الريّ.`
    : 'النصاب الشرعي للمحصول: 653 كيلوغراماً تقريباً (5 أوسق) — لم يبلغه محصولك بعد.');

  // الماشية
  const sh = Math.floor(zNum('lvSheep')), ca = Math.floor(zNum('lvCattle')), cm = Math.floor(zNum('lvCamels'));
  const lvEl = $('#lv-result');
  if (lvEl) {
    lvEl.textContent = (sh || ca || cm)
      ? [`الغنم (${sh}): ${sheepDue(sh)}`, `البقر (${ca}): ${cattleDue(ca)}`, `الإبل (${cm}): ${camelsDue(cm)}`].join('\n')
      : 'أدخل أعداد الماشية السائمة لحساب الواجب.';
  }
}

function renderZakatControls() {
  const z = state.zakat;
  const cur = $('#z-currency');
  if (cur && !cur.options.length) {
    cur.innerHTML = CURRENCIES.map((c) => `<option value="${c.code}">${esc(c.name)} (${c.code})</option>`).join('');
  }
  if (cur) cur.value = z.currency;
  const fieldMap = { 'z-gold-price': 'goldPrice', 'z-silver-price': 'silverPrice', 'z-cash': 'cash', 'z-stocks': 'stocks', 'z-gold-grams': 'goldGrams', 'z-gold-value': 'goldValue', 'z-silver-grams': 'silverGrams', 'z-silver-value': 'silverValue', 'z-trade': 'trade', 'z-receivables': 'receivables', 'z-estate': 'estate', 'z-debts': 'debts', 'ag-weight': 'agWeight', 'ag-price': 'agPrice', 'lv-sheep': 'lvSheep', 'lv-cattle': 'lvCattle', 'lv-camels': 'lvCamels' };
  for (const [id, key] of Object.entries(fieldMap)) { const el = document.getElementById(id); if (el) el.value = z[key] ?? ''; }
  const hawl = $('#z-hawl'); if (hawl) hawl.checked = !!z.hawl;
  $$('#z-nisab-tabs .seg-tab').forEach((b) => b.classList.toggle('active', b.dataset.nisab === z.nisab));
  $$('#ag-irrigation-tabs .seg-tab').forEach((b) => b.classList.toggle('active', b.dataset.agRate === z.agRate));
  calcZakat();
  zakatInitDone = true;
}

/* ================= الإعدادات: عرض ديناميكي ================= */
function renderPaletteGrid() {
  const grads = { emerald: 'linear-gradient(135deg,#0e5a43,#0b3d2e)', navy: 'linear-gradient(135deg,#1d4e7a,#12294d)', teal: 'linear-gradient(135deg,#14706a,#0d4f4a)', desert: 'linear-gradient(135deg,#8a6420,#6b4a15)', plum: 'linear-gradient(135deg,#5e2f78,#421f57)' };
  const el = $('#palette-grid');
  if (!el) return;
  el.innerHTML = PALETTES.map((p) => `<button class="palette-btn ${state.palette === p.id ? 'active' : ''}" data-palette="${p.id}"><span class="swatch" style="background:${grads[p.id]}"></span>${esc(p.name)}</button>`).join('');
}
function renderReciterSelect() {
  const el = $('#reciter-select');
  if (!el) return;
  if (!el.options.length) el.innerHTML = RECITERS.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
  el.value = state.reciter;
}
function renderReminderRows() {
  const el = $('#reminder-rows');
  if (!el) return;
  el.innerHTML = PRAYER_REMINDER_KEYS.map((k) => {
    const r = state.prayerReminders[k] || { on: true, mins: 10 };
    return `<div class="reminder-row ${r.on ? '' : 'disabled'}" data-remind-row="${k}">
      <b>${PrayerService.PRAYER_NAMES[k]}</b>
      <label class="switch"><input type="checkbox" data-remind-on="${k}" ${r.on ? 'checked' : ''} /><span></span></label>
      <select data-remind-mins="${k}" aria-label="مدة التذكير قبل ${PrayerService.PRAYER_NAMES[k]}">${[0, 5, 10, 15, 20, 30].map((m) => `<option value="${m}" ${m === r.mins ? 'selected' : ''}>${m === 0 ? 'عند الأذان' : `قبلها بـ ${m} دقيقة`}</option>`).join('')}</select>
    </div>`;
  }).join('');
}
function renderAlarms() {
  const el = $('#alarms-list');
  if (!el) return;
  if (!state.alarmsCustom.length) { el.innerHTML = '<p class="hint">لا منبّهات بعد — أضف منبّهك الأول بالأعلى.</p>'; return; }
  el.innerHTML = state.alarmsCustom.map((al) => `<div class="alarm-item">
    <span class="a-time">${esc(al.time)}</span>
    <span class="a-label">${esc(al.label || 'منبّه')}</span>
    <label class="switch"><input type="checkbox" data-alarm-on="${al.id}" ${al.enabled ? 'checked' : ''} /><span></span></label>
    <button class="a-del" data-alarm-del="${al.id}" aria-label="حذف المنبّه">✕</button>
  </div>`).join('');
}
const SOUND_LABELS = { default: 'صوت النظام', built: 'نغمة الأذان المدمجة', custom: 'الصوت المخصص من جهازي' };
function renderReminderSummary() {
  const el = $('#prayer-reminder-summary');
  if (!el) return;
  if (!state.notifEnabled) { el.textContent = 'تنبيهات الصلاة متوقفة حالياً — فعّلها واضبط المدد والأصوات لكل صلاة من الإعدادات.'; return; }
  const on = PRAYER_REMINDER_KEYS.filter((k) => state.prayerReminders[k] && state.prayerReminders[k].on);
  el.textContent = on.length
    ? `مفعّلة لـ: ${on.map((k) => PrayerService.PRAYER_NAMES[k]).join('، ')} — الصوت: ${SOUND_LABELS[state.prayerSound] || ''}.`
    : 'لا صلاة مفعّلة للتنبيه — اختر الصلوات ومدد التذكير من الإعدادات.';
}
function renderCustomSoundStatus() {
  const st = $('#custom-sound-status'), clr = $('#custom-sound-clear');
  if (!st) return;
  const url = getCustomSound();
  if (url) {
    st.textContent = `الصوت المخصص: ${getCustomSoundName() || 'ملف صوتي'} — سيُشغَّل عند حلول الموعد أثناء فتح التطبيق، وتستخدم الإشعارات مع الشاشة المغلقة النغمة المدمجة.`;
    if (clr) clr.hidden = false;
  } else {
    st.textContent = 'لم تختر صوتاً مخصصاً بعد. (الإشعارات والشاشة مغلقة تستخدم النغمة المدمجة أو صوت النظام حسب اختيارك)';
    if (clr) clr.hidden = true;
  }
}
function tzName(id) {
  const z = (TIMEZONES || []).find((x) => x.id === id);
  return z ? z.name : (id || '');
}
function renderTzSelect() {
  const el = $('#tz-select');
  if (el && !el.options.length) {
    el.innerHTML = TIMEZONES.map((z) => `<option value="${z.id}">${esc(z.name)}</option>`).join('');
  }
  if (el) el.value = state.tzOverride || '';
  const cur = $('#tz-current');
  if (cur) {
    const city = currentCity();
    cur.textContent = state.tzOverride
      ? `المعروضة الآن: ${tzName(state.tzOverride)} (تجاوز يدوي) — مواقيت ${city.name} تظهر وتُجدول تنبيهاتها على هذا التوقيت.`
      : `تلقائي: ${tzName(city.tz)} حسب المدينة المختارة (${city.name}).`;
  }
}
function applyAccordionState() {
  $$('#view-settings .settings-group').forEach((g) => {
    const key = g.dataset.group;
    const stored = state.settingsOpen ? state.settingsOpen[key] : undefined;
    const isOpen = stored !== undefined ? !!stored : key === 'appearance';
    g.classList.toggle('open', isOpen);
  });
}
function renderSettingsDynamic() {
  renderPaletteGrid();
  renderReciterSelect();
  renderTzSelect();
  applyAccordionState();
  applyAppearance();
}
function renderAlarmsDynamic() {
  const ss = $('#prayer-sound-select'); if (ss) ss.value = state.prayerSound;
  renderReminderRows();
  renderAlarms();
  renderCustomSoundStatus();
  renderReminderSummary();
  refreshNotifPermissionStatuses();
}

/* ================= شاشة البداية (5 ثوانٍ + لحن الأذان) ================= */
let splashHidden = false;
function hideSplash() {
  if (splashHidden) return;
  splashHidden = true;
  stopTone();
  stopSplashAdhan();
  const sp = $('#splash');
  if (sp) { sp.classList.add('done'); setTimeout(() => { sp.hidden = true; }, 700); }
  if (Capacitor.isNativePlatform()) { try { SplashScreen.hide().catch(() => {}); } catch (e) {} }
}
function startSplash() {
  const sp = $('#splash');
  if (Capacitor.isNativePlatform()) { try { SplashScreen.hide().catch(() => {}); } catch (e) {} }
  if (!sp) return;
  initAudio();
  playSplashAdhan();
  sp.addEventListener('click', hideSplash);
  setTimeout(hideSplash, 5000);
}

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


  $('#btn-theme').addEventListener('click', () => setThemeMode(effectiveTheme() === 'dark' ? 'light' : 'dark'));
  // الدرج الجانبي
  $('#btn-menu').addEventListener('click', openDrawer);
  $('#drawer-close').addEventListener('click', closeDrawer);
  $('#drawer-overlay').addEventListener('click', closeDrawer);

  // الإعدادات: المظهر والألوان والخطوط
  $('#theme-mode-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-thememode]'); if (b) setThemeMode(b.dataset.thememode); });
  $('#palette-grid').addEventListener('click', (e) => { const b = e.target.closest('[data-palette]'); if (!b) return; state.palette = b.dataset.palette; save(); applyAppearance(); toast('تم تطبيق لوحة الألوان'); });
  $('#pattern-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-pattern-val]'); if (!b) return; state.pattern = b.dataset.patternVal; save(); applyAppearance(); });
  $('#font-range').addEventListener('input', (e) => { state.fontSize = +e.target.value; save(); applyFontSize(); });
  $('#reciter-select').addEventListener('change', (e) => { state.reciter = e.target.value; save(); toast('القارئ الافتراضي: ' + reciterById(state.reciter).name); });
  $('#trans-toggle').addEventListener('change', async (e) => {
    state.showTranslation = e.target.checked; save(); applyAppearance();
    if (readerSurah && !$('#reader').hidden) { const st = $('#reader-body').scrollTop; await openReader(readerSurah.id, readerAyah); $('#reader-body').scrollTop = st; }
  });
  $$('#view-settings .settings-group-head').forEach((headEl) => {
    headEl.addEventListener('click', () => {
      const g = headEl.closest('.settings-group');
      if (!g) return;
      const open = !g.classList.contains('open');
      g.classList.toggle('open', open);
      state.settingsOpen = state.settingsOpen || {};
      state.settingsOpen[g.dataset.group] = open;
      save();
    });
  });
  const tzSel = $('#tz-select');
  if (tzSel) tzSel.addEventListener('change', async (e) => {
    state.tzOverride = e.target.value || null;
    save();
    renderTzSelect();
    refreshPrayer(true);
    await syncNotifications(true);
    toast(state.tzOverride ? 'تم تغيير المنطقة الزمنية وأعيدت جدولة التنبيهات' : 'عادت المنطقة الزمنية تلقائية حسب المدينة');
  });
  const ecoToggleEl = $('#eco-toggle');
  if (ecoToggleEl) ecoToggleEl.addEventListener('change', (e) => {
    state.eco = e.target.checked; save();
    toast(state.eco ? 'وضع التوفير مفعّل: صوت أخف وتخزين مؤقت للتلاوة' : 'أُلغي وضع التوفير: جودة صوت أعلى');
  });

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
  const rn2 = $('#reader-next-2'); if (rn2) rn2.addEventListener('click', () => readerSurah && readerSurah.id < 114 && openReader(readerSurah.id + 1, 1));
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
  const mushafEl = $('#reader-text');
  let lpTimer = null;
  let lpFiredAt = 0;
  mushafEl.addEventListener('contextmenu', (e) => e.preventDefault());
  mushafEl.addEventListener('pointerdown', (e) => {
    const ay = e.target.closest('.ayah');
    if (!ay) return;
    clearTimeout(lpTimer);
    lpTimer = setTimeout(() => {
      lpFiredAt = Date.now();
      const sId = +ay.dataset.surah, aNum = +ay.dataset.ayah;
      selectAyah(sId, aNum);
      vibrate(60);
      openTafsir(sId, aNum);
    }, 550);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => mushafEl.addEventListener(ev, () => clearTimeout(lpTimer)));
  mushafEl.addEventListener('click', (e) => {
    if (Date.now() - lpFiredAt < 450) return;
    const ay = e.target.closest('.ayah');
    if (!ay) return;
    const sId = +ay.dataset.surah, aNum = +ay.dataset.ayah;
    if (selectMode) { handleSelectTap(aNum); return; }
    selectAyah(sId, aNum);
  });
  $('#reader-play').addEventListener('click', () => { if (readerSurah) playAyah(readerSurah.id, readerAyah || 1, 'surah'); });
  $('#ayah-play').addEventListener('click', () => { if (readerSurah) playAyah(readerSurah.id, readerAyah, 'single'); });
  $('#ayah-tafsir').addEventListener('click', () => { if (readerSurah) openTafsir(readerSurah.id, readerAyah); });
  $('#reader-translate-btn').addEventListener('click', async () => {
    state.showTranslation = !state.showTranslation; save(); applyAppearance();
    if (readerSurah) { const st = $('#reader-body').scrollTop; await openReader(readerSurah.id, readerAyah); $('#reader-body').scrollTop = st; }
  });
  $('#reader-select-btn').addEventListener('click', () => {
    if (selectMode) { disableSelectMode(false); return; }
    selectMode = true; selStart = null; selEnd = null;
    $$('#reader-text .selected-range').forEach((e) => e.classList.remove('selected-range'));
    $('#reader-select-btn').classList.add('active-sel');
    const bar = $('#selection-bar');
    bar.hidden = false;
    $('#selection-label').textContent = 'وضع التحديد: اضغط أول آية ثم آخر آية في النطاق';
    toast('وضع التحديد: اضغط أول آية ثم آخر آية في النطاق');
  });
  $('#selection-cancel').addEventListener('click', () => disableSelectMode(false));
  $('#selection-tafsir').addEventListener('click', () => { if (selStart != null) openRangeTafsir(selStart, selEnd == null ? selStart : selEnd); });
  $('#player-toggle').addEventListener('click', () => {
    const a = ensureAudio();
    if (a.paused) { const pr = a.play(); if (pr) pr.catch(() => toast('تعذّر التشغيل — تحقق من الاتصال')); setPlayerToggleIcon(true); }
    else { a.pause(); setPlayerToggleIcon(false); }
  });
  $('#player-next').addEventListener('click', () => { const s = Quran.surah(playState.surah); if (s && playState.ayah < s.ayasCount) playAyah(playState.surah, playState.ayah + 1, playMode); });
  $('#player-prev').addEventListener('click', () => { if (playState.ayah > 1) playAyah(playState.surah, playState.ayah - 1, playMode); });
  $('#player-stop').addEventListener('click', stopAudio);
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
    save(); syncNotifToggles(); renderReminderSummary();
    if (state.notifEnabled) {
      initAudio();
      if (!Capacitor.isNativePlatform()) {
        toast('الإشعارات عند فتح التطبيق في المتصفح — ثبّت التطبيق (APK) لتصلك التنبيهات وهاتفك مغلق الشاشة');
      } else {
        toast('سيتم تنبيهك عند دخول وقت كل صلاة بإذن الله — حتى والتطبيق مغلق');
      }
    }
    if (state.notifEnabled && Capacitor.isNativePlatform()) {
      const exactOk = await ensureExactAlarmPermission();
      if (!exactOk) toast('تنبيه: بدون «المنبهات الدقيقة» قد يتأخر التنبيه عند إغلاق التطبيق — يمكنك تفعيلها لاحقاً من الزر في قسم المنبهات');
      await ensureFullScreenPermission();
    }
    await syncNotifications(true);
    refreshNotifPermissionStatuses();
  };
  const nt1 = $('#notif-toggle'); if (nt1) nt1.addEventListener('change', onNotif);
  const btnExact = $('#btn-exact-settings');
  if (btnExact) btnExact.addEventListener('click', async () => {
    if (!Capacitor.isNativePlatform()) { toast('إعداد إذن المنبهات الدقيقة متاح داخل تطبيق أندرويد'); return; }
    const ok = await ensureExactAlarmPermission();
    await syncNotifications(true);
    refreshNotifPermissionStatuses();
    toast(ok ? 'المنبهات الدقيقة مفعّلة — التنبيهات ستعمل حتى والتطبيق مغلق' : 'لم يُفعَّل إذن المنبهات الدقيقة بعد');
  });
  const btnNotifSettings = $('#btn-notif-settings');
  if (btnNotifSettings) btnNotifSettings.addEventListener('click', async () => {
    if (!Capacitor.isNativePlatform()) { toast('إعدادات إشعارات التطبيق متاحة داخل تطبيق أندرويد'); return; }
    try {
      if (!DeviceSettings) throw new Error('no plugin');
      await DeviceSettings.openNotificationSettings();
    } catch (e) { toast('تعذّر فتح إعدادات الإشعارات — افتحها يدوياً: إعدادات النظام ← التطبيقات ← إسلام ← الإشعارات'); }
  });
  const btnFs = $('#btn-fs-settings');
  if (btnFs) btnFs.addEventListener('click', async () => {
    if (!Capacitor.isNativePlatform()) { toast('إعداد ملء الشاشة متاح داخل تطبيق أندرويد'); return; }
    try {
      if (!DeviceSettings) throw new Error('no plugin');
      await DeviceSettings.openFullScreenIntentSettings();
    } catch (e) { toast('تعذّر فتح إعدادات ملء الشاشة — افتحها يدوياً: إعدادات النظام ← التطبيقات ← إسلام ← ملء الشاشة'); }
  });
  const ringStop = $('#alarm-ring-stop');
  if (ringStop) ringStop.addEventListener('click', () => stopForegroundRing());
  const btnTestAlarm = $('#btn-test-alarm');
  if (btnTestAlarm) btnTestAlarm.addEventListener('click', scheduleTestNotification);
  const btnBattery = $('#btn-battery-settings');
  if (btnBattery) btnBattery.addEventListener('click', async () => {
    if (!Capacitor.isNativePlatform()) { toast('إعدادات بطارية التطبيق متاحة داخل تطبيق أندرويد'); return; }
    try {
      if (!DeviceSettings) throw new Error('no plugin');
      await DeviceSettings.openBatteryOptimizationSettings();
    } catch (e) { toast('تعذّر فتح إعدادات البطارية تلقائياً — افتحها يدوياً: إعدادات النظام ← التطبيقات ← إسلام ← البطارية ← دون قيود'); }
  });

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
    bumpTasbeehTotal(); // يُحتسب في مجموع السبحة اليومي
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

  // الإعدادات: أصوات التنبيه والتذكير قبل الصلاة والمنبّه الشخصي
  $('#prayer-sound-select').addEventListener('change', async (e) => {
    state.prayerSound = e.target.value; save(); renderReminderSummary();
    await syncNotifications();
    toast('صوت التنبيه: ' + (SOUND_LABELS[state.prayerSound] || ''));
  });
  $('#custom-sound-input').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    if (f.size > 3000000) { toast('الملف كبير جداً — اختر ملفاً أقل من 3 ميغابايت'); return; }
    const rd = new FileReader();
    rd.onload = () => {
      if (saveCustomSound(String(rd.result), f.name)) { renderCustomSoundStatus(); toast('تم حفظ الصوت المخصص بنجاح'); }
      else toast('تعذّر حفظ الصوت — مساحة التخزين ممتلئة');
    };
    rd.readAsDataURL(f);
    e.target.value = '';
  });
  $('#custom-sound-clear').addEventListener('click', () => { saveCustomSound(''); renderCustomSoundStatus(); toast('أُزيل الصوت المخصص'); });
  $('#reminder-rows').addEventListener('change', (e) => {
    const onEl = e.target.closest('[data-remind-on]');
    const mnEl = e.target.closest('[data-remind-mins]');
    if (onEl) state.prayerReminders[onEl.dataset.remindOn].on = onEl.checked;
    if (mnEl) state.prayerReminders[mnEl.dataset.remindMins].mins = +mnEl.value;
    if (onEl || mnEl) { save(); renderReminderRows(); renderReminderSummary(); syncNotifications(); }
  });
  $('#alarm-add').addEventListener('click', async () => {
    const time = $('#alarm-time').value;
    if (!time) { toast('اختر وقت المنبّه أولاً'); return; }
    state.alarmsCustom.push({ id: state.alarmSeq++, time, label: $('#alarm-label').value.trim(), sound: $('#alarm-sound').value, enabled: true });
    save(); renderAlarms(); await syncNotifications();
    await ensureFullScreenPermission();
    toast('تمت إضافة المنبّه بنجاح — سيرن ملء الشاشة كالمنبه عند حلول وقته');
  });
  $('#alarms-list').addEventListener('change', (e) => {
    const t = e.target.closest('[data-alarm-on]'); if (!t) return;
    const al = state.alarmsCustom.find((a) => a.id === +t.dataset.alarmOn);
    if (al) { al.enabled = t.checked; save(); syncNotifications(); }
  });
  $('#alarms-list').addEventListener('click', (e) => {
    const d = e.target.closest('[data-alarm-del]'); if (!d) return;
    state.alarmsCustom = state.alarmsCustom.filter((a) => a.id !== +d.dataset.alarmDel);
    save(); renderAlarms(); syncNotifications(); toast('حُذف المنبّه');
  });

  // حاسبة الزكاة
  $('#zakat-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-zakat-tab]'); if (!b) return;
    $$('#zakat-tabs .seg-tab').forEach((x) => x.classList.toggle('active', x === b));
    ['money', 'agri', 'livestock'].forEach((tn) => { const p = $('#zakat-panel-' + tn); if (p) p.hidden = tn !== b.dataset.zakatTab; });
  });
  $('#z-nisab-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-nisab]'); if (!b) return; state.zakat.nisab = b.dataset.nisab; save(); renderZakatControls(); });
  $('#ag-irrigation-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-ag-rate]'); if (!b) return; state.zakat.agRate = b.dataset.agRate; save(); renderZakatControls(); });
  $('#z-currency').addEventListener('change', (e) => { state.zakat.currency = e.target.value; save(); calcZakat(); });
  $('#z-hawl').addEventListener('change', (e) => { state.zakat.hawl = e.target.checked; save(); calcZakat(); });
  $('#view-zakat').addEventListener('input', (e) => {
    const map = { 'z-gold-price': 'goldPrice', 'z-silver-price': 'silverPrice', 'z-cash': 'cash', 'z-stocks': 'stocks', 'z-gold-grams': 'goldGrams', 'z-gold-value': 'goldValue', 'z-silver-grams': 'silverGrams', 'z-silver-value': 'silverValue', 'z-trade': 'trade', 'z-receivables': 'receivables', 'z-estate': 'estate', 'z-debts': 'debts', 'ag-weight': 'agWeight', 'ag-price': 'agPrice', 'lv-sheep': 'lvSheep', 'lv-cattle': 'lvCattle', 'lv-camels': 'lvCamels' };
    const key = map[e.target.id];
    if (!key) return;
    state.zakat[key] = e.target.value; save(); calcZakat();
  });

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
      applyAppearance(); populateSelects(); syncNotifToggles();
      renderAdhkar(); renderTasbeehChips(); renderTasbeeh(); refreshPrayer(true);
      toast('تم حذف البيانات');
    };
  });
}

function updateTasbeehStatsOnly() {
  rollTasbeehDay();
  const el = $('#tasbeeh-total');
  if (el) el.textContent = state.tasbeeh.totalToday;
}

/* ================= التشغيل ================= */
async function init() {
  startSplash();
  bindPersistenceFlush();
  try {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onMq = () => { if (state.themeMode === 'auto') applyAppearance(); };
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  } catch (e) {}
  applyAppearance();
  populateSelects();
  rollTasbeehDay();

  renderTiles($('#quick-grid'), TILES_HOME);
  renderRamadanChip();
  renderSettingsDynamic();
  renderAlarmsDynamic();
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
  startTicker();
  tick();
  // إطفاء تنبيهات الأذان/المنبهات المعلقة عند فتح التطبيق (كالمنبه الحقيقي: الفتح يُسكته)
  if (Capacitor.isNativePlatform()) {
    LocalNotifications.getDeliveredNotifications()
      .then(async (d) => {
        const list = (d && d.notifications) || [];
        const ids = list.map((n) => n.id);
        if (ids.length) await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
        const fresh = list.find((n) => n.extra && n.extra.eslamAlarm);
        if (fresh) startForegroundRing(fresh.extra.sound || 'built', fresh.extra.label || fresh.title || '', fresh.extra.kind === 'prayer' ? 'الأذان' : 'منبّه');
      })
      .catch(() => {});
    try {
      LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
        const n = e && e.notification;
        const ex = n && n.extra;
        if (ex && ex.eslamAlarm) startForegroundRing(ex.sound || 'built', ex.label || n.title || '', ex.kind === 'prayer' ? 'الأذان' : 'منبّه');
      });
    } catch (err) {}
  }
  // إعادة جدولة مؤكدة عند كل تشغيل — تستعيد أي جدولة فُقدت بإعادة تشغيل الجهاز أو تحديث التطبيق
  if (state.notifEnabled || (state.alarmsCustom || []).some((a) => a.enabled)) syncNotifications(true);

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
