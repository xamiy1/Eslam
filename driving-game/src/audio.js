// ============================================================================
//  محرّك الأصوات — Web Audio API (بدون أي ملفات صوتية، خفيف جداً على الرام)
//  • محرك: موجات sawtooth + square عبر مُرشّح + نغمة RPM متغيّرة + اهتزاز
//  • إطار: ضجيج أبيض عبر bandpass يتغيّر تردّده مع السرعة
//  • صافرة انزلاق (drift) عند فقدان التماسك
//  • صوت تصادم قصير
//  • محيط: رياح/مدينة خفيفة (ضجيج منخفض التردّد)
// ============================================================================
export class CarAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.enabled = true;
    this.muted = false;
    this.nodes = {};
  }

  start() {
    if (this.ready) { this.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      // ---- سلسلة الماستر ----
      const master = ctx.createGain();
      master.gain.value = 0.0;              // يبدأ من الصفر ثم يرتفع تدريجياً
      master.connect(ctx.destination);
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 6; comp.attack.value = 0.01;
      comp.connect(master);
      this.nodes.master = master; this.nodes.comp = comp;

      // ---- المحرك: 3 مذبذبات (نبضات إشعال) + مرشّحان ----
      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;
      engGain.connect(comp);
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 640;
      engFilter.Q.value = 3.5;
      engFilter.connect(engGain);
      const oscA = ctx.createOscillator(); oscA.type = 'sawtooth'; oscA.frequency.value = 55;
      const oscB = ctx.createOscillator(); oscB.type = 'square'; oscB.frequency.value = 27.5;
      const oscC = ctx.createOscillator(); oscC.type = 'triangle'; oscC.frequency.value = 110;
      const gA = ctx.createGain(); gA.gain.value = 0.55;
      const gB = ctx.createGain(); gB.gain.value = 0.3;
      const gC = ctx.createGain(); gC.gain.value = 0.18;
      oscA.connect(gA); oscB.connect(gB); oscC.connect(gC);
      gA.connect(engFilter); gB.connect(engFilter); gC.connect(engFilter);
      oscA.start(); oscB.start(); oscC.start();
      this.nodes.eng = { gain: engGain, filter: engFilter, a: oscA, b: oscB, c: oscC };

      // ---- ضجيج أبيض مشترك (buffer واحد) ----
      const len = ctx.sampleRate * 1.5;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;

      // الإطارات
      const tyreSrc = ctx.createBufferSource(); tyreSrc.buffer = buf; tyreSrc.loop = true;
      const tyreFilter = ctx.createBiquadFilter(); tyreFilter.type = 'bandpass';
      tyreFilter.frequency.value = 520; tyreFilter.Q.value = 0.7;
      const tyreGain = ctx.createGain(); tyreGain.gain.value = 0;
      tyreSrc.connect(tyreFilter); tyreFilter.connect(tyreGain); tyreGain.connect(comp);
      tyreSrc.start();
      this.nodes.tyre = { filter: tyreFilter, gain: tyreGain };

      // رياح (ضوضاء منخفضة التردد)
      const windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter(); windFilter.type = 'lowpass';
      windFilter.frequency.value = 420;
      const windGain = ctx.createGain(); windGain.gain.value = 0;
      windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(comp);
      windSrc.start();
      this.nodes.wind = { filter: windFilter, gain: windGain };

      // صافرة الانزلاق
      const slipSrc = ctx.createBufferSource(); slipSrc.buffer = buf; slipSrc.loop = true;
      const slipFilter = ctx.createBiquadFilter(); slipFilter.type = 'highpass';
      slipFilter.frequency.value = 1800; slipFilter.Q.value = 2.2;
      const slipGain = ctx.createGain(); slipGain.gain.value = 0;
      slipSrc.connect(slipFilter); slipFilter.connect(slipGain); slipGain.connect(comp);
      slipSrc.start();
      this.nodes.slip = { filter: slipFilter, gain: slipGain };

      this.ready = true;
      master.gain.setTargetAtTime(0.85, ctx.currentTime, 0.35);
    } catch (e) { this.ready = false; }
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); }

  mute(on) {
    this.muted = !!on;
    if (this.nodes.master && this.ctx) {
      this.nodes.master.gain.setTargetAtTime(on ? 0 : 0.85, this.ctx.currentTime, 0.08);
    }
  }

  setEngineOff(off) {
    if (this.nodes.master && this.ctx && !this.muted) {
      this.nodes.master.gain.setTargetAtTime(off ? 0 : 0.85, this.ctx.currentTime, 0.25);
    }
  }

  /** صوت تصادم قصير */
  crash(intensity = 0.5) {
    if (!this.ready || this.muted) return;
    try {
      const ctx = this.ctx, t = ctx.currentTime;
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass';
      f.frequency.value = 220 + Math.random() * 180; f.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.min(0.7, 0.25 + intensity * 0.5), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      src.connect(f); f.connect(g); g.connect(this.nodes.comp);
      src.start(t, Math.random()); src.stop(t + 0.3);
    } catch (e) { /* ignore */ }
  }

  /**
   * تحديث الأصوات كل إطار
   * @param {number} rpm 0..1
   * @param {number} speedKmh
   * @param {number} throttle 0..1
   * @param {boolean} offroad
   * @param {boolean} braking
   * @param {number} slip 0..1
   * @param {number} gear 0..5
   */
  update(dt, rpm, speedKmh, throttle, offroad, braking, slip = 0, gear = 1) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, n = this.nodes, t = ctx.currentTime;
    if (ctx.state === 'suspended') return;
    // نغمة المحرك: ترددات أعلى مع RPM + قفزة قصيرة عند تغيير السرعة
    const base = 40 + rpm * 190 + gear * 3;
    n.eng.a.frequency.setTargetAtTime(base, t, 0.04);
    n.eng.b.frequency.setTargetAtTime(base * 0.5, t, 0.04);
    n.eng.c.frequency.setTargetAtTime(base * 2.02, t, 0.05);
    n.eng.filter.frequency.setTargetAtTime(420 + rpm * 1900 + throttle * 900, t, 0.05);
    n.eng.gain.gain.setTargetAtTime(0.05 + rpm * 0.12 + throttle * 0.07, t, 0.07);

    // الإطارات: تردد أعلى مع السرعة
    const sp = Math.min(1, speedKmh / 190);
    n.tyre.filter.frequency.setTargetAtTime(380 + sp * 1500, t, 0.1);
    n.tyre.gain.gain.setTargetAtTime(sp * 0.075 + (offroad ? 0.06 : 0) + (braking ? 0.025 : 0), t, 0.12);

    // الرياح
    n.wind.filter.frequency.setTargetAtTime(260 + sp * 700, t, 0.15);
    n.wind.gain.gain.setTargetAtTime(sp * 0.05 + sp * sp * 0.05, t, 0.2);

    // صافرة الانزلاق
    n.slip.gain.gain.setTargetAtTime(slip > 0.35 ? Math.min(0.12, (slip - 0.3) * 0.2) : 0, t, 0.08);
    n.slip.filter.frequency.setTargetAtTime(1500 + slip * 1400, t, 0.15);
  }
}
