/* مواقيت الصلاة والقبلة والتاريخ الهجري — يعتمد على مكتبة Adhan (MIT) */
import * as adhan from 'adhan';

export const PrayerService = (() => {
  const MAKKAH = { lat: 21.4225241, lng: 39.8261818 };

  const PRAYER_KEYS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
  const PRAYER_NAMES = {
    fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر',
    asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء',
  };

  function deviceTz() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris'; }
    catch (e) { return 'Europe/Paris'; }
  }

  /* تاريخ اليوم حسب المنطقة الزمنية للموقع المطلوب */
  function todayInTz(tz) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(new Date());
      const get = (t) => +(parts.find((p) => p.type === t).value);
      return new Date(get('year'), get('month') - 1, get('day'));
    } catch (e) { return new Date(); }
  }

  function buildParams(methodId, madhabId, coords) {
    const A = adhan;
    const fn = A.CalculationMethod[methodId];
    const params = (typeof fn === 'function') ? fn() : A.CalculationMethod.MuslimWorldLeague();
    params.madhab = (madhabId === 'Hanafi') ? A.Madhab.Hanafi : A.Madhab.Shafi;
    // قاعدة خطوط العرض العالية الموصى بها حسب الموقع (مهمة لشمال فرنسا صيفاً)
    try {
      if (coords) params.highLatitudeRule = A.HighLatitudeRule.recommended(coords);
      params.polarCircleResolution = A.PolarCircleResolution.AqrabYaum;
    } catch (e) {}
    return params;
  }

  function getTimes(lat, lng, tz, methodId, madhabId, date) {
    const A = adhan;
    const coords = new A.Coordinates(lat, lng);
    const params = buildParams(methodId, madhabId, coords);
    const d = date || todayInTz(tz);
    const pt = new A.PrayerTimes(coords, d, params);
    const times = {};
    PRAYER_KEYS.forEach((k) => { times[k] = pt[k] instanceof Date ? pt[k] : null; });
    // الصلاة الحالية والقادمة (لحظات مطلقة UTC من المكتبة)
    let current = null, next = null;
    try {
      const cur = pt.currentPrayer();
      const nxt = pt.nextPrayer();
      if (cur && cur !== 'none') current = cur;
      next = nxt;
    } catch (e) {}
    return { times, current, next, prayerTimes: pt, coords };
  }

  /* مواقيت غد أيضاً — لاحتياج العد التنازلي بعد العشاء */
  function getNextPrayerInfo(lat, lng, tz, methodId, madhabId) {
    const today = getTimes(lat, lng, tz, methodId, madhabId);
    const now = new Date();
    const list = [];
    PRAYER_KEYS.forEach((k) => {
      if (today.times[k]) list.push({ key: k, name: PRAYER_NAMES[k], date: today.times[k] });
    });
    let next = list.find((p) => p.date > now);
    if (!next) {
      const tomorrow = todayInTz(tz);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const t2 = getTimes(lat, lng, tz, methodId, madhabId, tomorrow);
      const fajr = t2.times.fajr;
      if (fajr) next = { key: 'fajr', name: PRAYER_NAMES.fajr, date: fajr, tomorrow: true };
    }
    let current = null;
    for (let i = list.length - 1; i >= 0; i--) { if (list[i].date <= now) { current = list[i]; break; } }
    return { today, list, next, current };
  }

  function fmtTime(date, tz) {
    if (!date) return '--:--';
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
        hour: '2-digit', minute: '2-digit', hour12: true, timeZone: tz,
      }).format(date);
    } catch (e) { return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
  }

  function qiblaBearing(lat, lng) {
    try { return adhan.Qibla(new adhan.Coordinates(lat, lng)); }
    catch (e) { return calcQibla(lat, lng); }
  }

  /* حساب بديل لاتجاه القبلة (اتجاه عظيم الدائرة من الموقع إلى الكعبة) */
  function calcQibla(lat, lng) {
    const rad = Math.PI / 180;
    const phi1 = lat * rad, phi2 = MAKKAH.lat * rad;
    const dl = (MAKKAH.lng - lng) * rad;
    const y = Math.sin(dl);
    const x = Math.cos(phi1) * Math.tan(phi2) - Math.sin(phi1) * Math.cos(dl);
    let brg = Math.atan2(y, x) / rad;
    return (brg + 360) % 360;
  }

  function hijriDate(date) {
    try {
      return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
        day: 'numeric', month: 'long', year: 'numeric',
      }).format(date || new Date());
    } catch (e) {
      try {
        return new Intl.DateTimeFormat('ar', {
          day: 'numeric', month: 'long', year: 'numeric', calendar: 'islamic',
        }).format(date || new Date());
      } catch (e2) { return ''; }
    }
  }

  function gregorianDate(tz) {
    try {
      return new Intl.DateTimeFormat('ar', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: tz,
      }).format(new Date());
    } catch (e) { return ''; }
  }

  function countdownText(target) {
    const diff = target - new Date();
    if (diff <= 0) return 'الآن';
    const s = Math.floor(diff / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const p = (n) => String(n).padStart(2, '0');
    return `${p(h)}:${p(m)}:${p(sec)}`;
  }

  /* الأيام المتبقية على أول رمضان قادم (بحث خطي بتقويم أم القرى عبر Intl) */
  let ramadanCache = null;
  function daysUntilRamadan(fromDate) {
    const start = fromDate ? new Date(fromDate) : new Date();
    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const cacheKey = startDay.getTime();
    if (ramadanCache && ramadanCache.key === cacheKey) return ramadanCache.value;
    let result = null;
    try {
      const fmt = new Intl.DateTimeFormat('en-u-ca-islamic', { day: 'numeric', month: 'numeric', year: 'numeric' });
      const cur = new Date(startDay);
      for (let i = 0; i < 380; i++) {
        const parts = fmt.formatToParts(cur);
        const get = (type) => +(parts.find((x) => x.type === type)?.value);
        if (get('month') === 9 && get('day') === 1) { result = { days: i, date: new Date(cur), hijriYear: get('year') }; break; }
        cur.setDate(cur.getDate() + 1);
      }
    } catch (e) { result = null; }
    ramadanCache = { key: cacheKey, value: result };
    return result;
  }

  return { MAKKAH, PRAYER_KEYS, PRAYER_NAMES, deviceTz, todayInTz, getTimes, getNextPrayerInfo, fmtTime, qiblaBearing, calcQibla, hijriDate, gregorianDate, countdownText, daysUntilRamadan };
})();
