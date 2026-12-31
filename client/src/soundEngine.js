// Pure Web Audio API sound engine — zero external MP3 files needed!
const MUTE_KEY = "hokm_muted";

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = this._readMuted();
    this.noiseBuffer = null;
  }

  _readMuted() {
    try {
      return localStorage.getItem(MUTE_KEY) === "true";
    } catch {
      return false;
    }
  }

  isMuted() {
    return this.muted;
  }

  setMuted(value) {
    this.muted = Boolean(value);
    try {
      localStorage.setItem(MUTE_KEY, String(this.muted));
    } catch {
      // Ignore storage restrictions
    }
    return this.muted;
  }

  toggleMute() {
    const next = this.setMuted(!this.muted);
    if (!next) {
      this.unlock();
      this.playClick();
    }
    return next;
  }

  _getCtx() {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  unlock() {
    try {
      const ctx = this._getCtx();
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    } catch {
      // Safe fallback
    }
  }

  _readyCtx() {
    if (this.muted) return null;
    const ctx = this._getCtx();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  _getNoiseBuffer(ctx) {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, sampleRate * 0.5, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  _noise(ctx, { delay = 0, duration = 0.08, freq = 1800, q = 1.2, gain = 0.14, type = "bandpass" }) {
    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(ctx.destination);

    src.start(now);
    src.stop(now + duration + 0.02);
  }

  _tone(ctx, { delay = 0, duration = 0.22, freq = 440, endFreq = null, type = "triangle", gain = 0.1, attack = 0.01 }) {
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  playClick() {
    const ctx = this._readyCtx();
    if (!ctx) return;
    this._tone(ctx, { freq: 620, endFreq: 380, duration: 0.055, type: "sine", gain: 0.07, attack: 0.004 });
  }

  playShuffle() {
    const ctx = this._readyCtx();
    if (!ctx) return;
    // Ultra-crisp rapid riffle cascade like a real casino deck
    const flaps = 14;
    for (let i = 0; i < flaps; i++) {
      this._noise(ctx, {
        delay: i * 0.028,
        duration: 0.026,
        freq: 2600 + (i % 3) * 650 + i * 90,
        q: 2.6,
        gain: 0.16,
      });
    }
    // Tight bridge snap at the end
    this._noise(ctx, { delay: 0.42, duration: 0.045, freq: 1800, q: 1.4, gain: 0.2 });
    this._tone(ctx, { delay: 0.42, freq: 190, endFreq: 75, duration: 0.06, type: "sine", gain: 0.12, attack: 0.003 });
  }

  playDeal() {
    const ctx = this._readyCtx();
    if (!ctx) return;
    // Sharp individual card flick
    this._noise(ctx, { duration: 0.042, freq: 3400, q: 1.8, gain: 0.15, type: "highpass" });
    this._tone(ctx, { freq: 240, endFreq: 95, duration: 0.035, type: "sine", gain: 0.06, attack: 0.002 });
  }

  playCardPlace() {
    const ctx = this._readyCtx();
    if (!ctx) return;
    // Crisp card-shuffle slide onto the rug + soft padded thud
    this._noise(ctx, { delay: 0, duration: 0.032, freq: 3200, q: 2.2, gain: 0.14 });
    this._noise(ctx, { delay: 0.028, duration: 0.042, freq: 2100, q: 1.5, gain: 0.12 });
    this._tone(ctx, { delay: 0.012, freq: 150, endFreq: 52, duration: 0.08, type: "sine", gain: 0.2, attack: 0.003 });
  }

  playTrumpDeclared() {
    const ctx = this._readyCtx();
    if (!ctx) return;
    // Royal major chord swell
    const chord = [293.66, 369.99, 440, 587.33]; // D4, F#4, A4, D5
    chord.forEach((f, idx) => {
      this._tone(ctx, {
        delay: idx * 0.045,
        duration: 0.95,
        freq: f,
        type: idx === 3 ? "sine" : "triangle",
        gain: 0.065,
        attack: 0.06,
      });
    });
  }

  playBoresh() {
    const ctx = this._readyCtx();
    if (!ctx) return;
    // Heavy dramatic cut sound when a trump/color card cuts another card!
    this._noise(ctx, { delay: 0, duration: 0.05, freq: 3800, q: 2.0, gain: 0.24, type: "highpass" }); // sharp whip snap
    this._tone(ctx, { delay: 0, freq: 220, endFreq: 48, duration: 0.24, type: "triangle", gain: 0.28, attack: 0.004 }); // deep table slam
    this._tone(ctx, { delay: 0.04, freq: 587.33, duration: 0.32, type: "triangle", gain: 0.14, attack: 0.008 }); // D5 hit
    this._tone(ctx, { delay: 0.1, freq: 880, duration: 0.38, type: "triangle", gain: 0.12, attack: 0.008 }); // A5 ring
    this._tone(ctx, { delay: 0.16, freq: 1174.66, duration: 0.48, type: "sine", gain: 0.11, attack: 0.01 }); // D6 royal chime
  }

  playTrickWin(isMyTeam) {
    const ctx = this._readyCtx();
    if (!ctx) return;
    if (isMyTeam) {
      this._tone(ctx, { delay: 0, freq: 523.25, duration: 0.18, type: "triangle", gain: 0.09 });
      this._tone(ctx, { delay: 0.09, freq: 659.25, duration: 0.22, type: "triangle", gain: 0.09 });
      this._tone(ctx, { delay: 0.18, freq: 783.99, duration: 0.3, type: "sine", gain: 0.095 });
    } else {
      this._tone(ctx, { delay: 0, freq: 392, duration: 0.16, type: "sine", gain: 0.06 });
      this._tone(ctx, { delay: 0.11, freq: 329.63, duration: 0.24, type: "sine", gain: 0.055 });
    }
  }

  playHandWin(isMyTeam) {
    const ctx = this._readyCtx();
    if (!ctx) return;
    const notes = isMyTeam ? [392, 523.25, 659.25, 783.99] : [349.23, 329.63, 293.66];
    notes.forEach((f, idx) => {
      this._tone(ctx, {
        delay: idx * 0.11,
        duration: idx === notes.length - 1 ? 0.6 : 0.22,
        freq: f,
        type: "triangle",
        gain: isMyTeam ? 0.095 : 0.065,
      });
    });
  }

  playGameVictory(isMyTeam) {
    const ctx = this._readyCtx();
    if (!ctx) return;
    if (isMyTeam) {
      const fanfare = [523.25, 659.25, 783.99, 987.77, 1046.5];
      fanfare.forEach((f, idx) => {
        this._tone(ctx, {
          delay: idx * 0.12,
          duration: idx === fanfare.length - 1 ? 1.15 : 0.32,
          freq: f,
          type: idx % 2 === 0 ? "triangle" : "sine",
          gain: 0.1,
          attack: 0.015,
        });
      });
    } else {
      [392, 349.23, 329.63, 261.63].forEach((f, idx) => {
        this._tone(ctx, {
          delay: idx * 0.14,
          duration: 0.45,
          freq: f,
          type: "sine",
          gain: 0.065,
        });
      });
    }
  }
}

export const soundEngine = new SoundEngine();