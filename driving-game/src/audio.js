// مولّد أصوات بسيط عبر Web Audio (بدون ملفات صوتية)
export class CarAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.enabled = false;
    this.osc = null;
    this.gain = null;
    this.noise = null;
    this.noiseGain = null;
  }

  /** يُستدعى عند أول لمسة/زر (سياسة المتصفحات للملفات الصوتية) */
  start() {
    if (this.ready) { this.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.0;
      this.master.connect(this.ctx.destination);

      // صوت المحرك: موجتا منشار ومربع مضبوطتان بالتردد
      this.osc = this.ctx.createOscillator();
      this.osc.type = 'sawtooth';
      this.osc.frequency.value = 60;
      const osc2 = this.ctx.createOscillator();
      osc2.type = 'square';
      osc2.frequency.value = 30;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 900;
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0.18;
      this.osc.connect(lp); osc2.connect(lp);
      lp.connect(this.gain); this.gain.connect(this.master);
      this.osc.start(); osc2.start();
      this.osc2 = osc2;

      // ضجيج الإطارات: مصدر ضجيج أبيض عبر مرشّح
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noise = this.ctx.createBufferSource();
      this.noise.buffer = buf; this.noise.loop = true;
      const nf = this.ctx.createBiquadFilter();
      nf.type = 'bandpass'; nf.frequency.value = 480; nf.Q.value = 0.6;
      this.noiseGain = this.ctx.createGain();
      this.noiseGain.gain.value = 0.0;
      this.noise.connect(nf); nf.connect(this.noiseGain); this.noiseGain.connect(this.master);
      this.noise.start();
      this.ready = true;
      this.enabled = true;
    } catch (e) { /* الصوت غير متاح */ }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  mute(on) {
    this.enabled = !on;
    if (this.master) this.master.gain.value = on ? 0 : 0.5;
  }

  /** تحديث نغمة المحرك حسب RPM والسرعة */
  update(dt, rpm, speedKmh, throttle, offroad, braking) {
    if (!this.ready || !this.enabled) return;
    if (this.ctx.state === 'suspended') return;
    if (this.master.gain.value < 0.01) this.master.gain.value = 0.5;
    const f = 42 + rpm * 155 + Math.min(60, speedKmh) * 0.35;
    this.osc.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.05);
    this.osc2.frequency.setTargetAtTime(f * 0.5, this.ctx.currentTime, 0.05);
    this.gain.gain.setTargetAtTime(0.06 + rpm * 0.12 + throttle * 0.06, this.ctx.currentTime, 0.08);
    const nTarget = Math.min(0.11, speedKmh / 1300 + (offroad ? 0.05 : 0) + (braking ? 0.03 : 0));
    this.noiseGain.gain.setTargetAtTime(nTarget, this.ctx.currentTime, 0.1);
  }
}
