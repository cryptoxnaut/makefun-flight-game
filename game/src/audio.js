// Lantern Runway sound: every noise is synthesised with WebAudio, no files.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.windGain = null;
  }

  ensureStarted() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // Propeller engine: two detuned saws through a low-pass filter.
    const oscA = ctx.createOscillator(), oscB = ctx.createOscillator();
    oscA.type = "sawtooth"; oscB.type = "square";
    oscA.frequency.value = 72; oscB.frequency.value = 36;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass"; engineFilter.frequency.value = 520;
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    oscA.connect(engineFilter); oscB.connect(engineFilter);
    engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
    oscA.start(); oscB.start();
    this.engine = { oscA, oscB, engineFilter };

    // Wind: looped filtered noise whose level follows airspeed.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = last * 0.82 + (Math.random() * 2 - 1) * 0.18; data[i] = last * 2.4; }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass"; windFilter.frequency.value = 640; windFilter.Q.value = 0.55;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    noise.connect(windFilter); windFilter.connect(this.windGain); this.windGain.connect(this.master);
    noise.start();
  }

  update(throttle, speedKnots, flying) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 0.35 + throttle * 0.85 : 0;
    this.engine.oscA.frequency.setTargetAtTime(58 + rpm * 118, t, 0.08);
    this.engine.oscB.frequency.setTargetAtTime(29 + rpm * 59, t, 0.08);
    this.engine.engineFilter.frequency.setTargetAtTime(380 + rpm * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.028 + throttle * 0.05 : 0, t, 0.12);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.09, speedKnots / 2600) : 0, t, 0.15);
  }

  tone(freq, when, dur, type = "sine", gain = 0.12) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(0, ctx.currentTime + when);
    g.gain.linearRampToValueAtTime(gain, ctx.currentTime + when + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + when + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(ctx.currentTime + when);
    osc.stop(ctx.currentTime + when + dur + 0.05);
  }

  ringChime(centreBonus) {
    const base = centreBonus > 250 ? 880 : 660;
    this.tone(base, 0, 0.34, "sine", 0.14);
    this.tone(base * 1.25, 0.09, 0.36, "sine", 0.12);
    this.tone(base * 1.5, 0.18, 0.5, "triangle", 0.12);
  }

  warning() { this.tone(196, 0, 0.16, "square", 0.045); }
  gearClunk() { this.tone(92, 0, 0.18, "triangle", 0.16); this.tone(64, 0.07, 0.22, "sine", 0.14); }

  fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, i * 0.14, 0.55, "triangle", 0.13));
  }

  crashThud() {
    if (!this.ctx) return;
    this.tone(48, 0, 0.8, "sine", 0.3);
    this.tone(31, 0.05, 1.0, "triangle", 0.26);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.55;
  }
}
