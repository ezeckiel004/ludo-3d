'use client';

export type SfxName = 'dice' | 'step' | 'capture' | 'finish' | 'victory' | 'click' | 'error' | 'bonus' | 'coin' | 'chest';

class SoundManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private sfxEnabled = true;
  private musicEnabled = false;
  private unlocked = false;

  setSfxEnabled(value: boolean): void {
    this.sfxEnabled = value;
  }

  setMusicEnabled(value: boolean): void {
    this.musicEnabled = value;
    if (value) this.startMusic();
    else this.stopMusic();
  }

  unlock(): void {
    this.unlocked = true;
    this.ensureContext();
    if (this.musicEnabled) this.startMusic();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.7;
        this.master.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended' && this.unlocked) {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    when: number,
    duration: number,
    options: { type?: OscillatorType; gain?: number; slideTo?: number; destination?: AudioNode } = {},
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type ?? 'sine';
    const start = ctx.currentTime + when;
    osc.frequency.setValueAtTime(freq, start);
    if (options.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, options.slideTo), start + duration);
    const level = options.gain ?? 0.12;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + Math.min(0.02, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(options.destination ?? this.master);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  private noise(when: number, duration: number, gainValue = 0.16, filterFreq = 1200): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.master) return;
    const frames = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.value = gainValue;
    source.connect(filter).connect(gain).connect(this.master);
    source.start(ctx.currentTime + when);
  }

  play(name: SfxName): void {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    switch (name) {
      case 'dice':
        for (let i = 0; i < 5; i += 1) {
          this.noise(i * 0.09, 0.07, 0.16, 1800 + i * 160);
          this.tone(190 + i * 22, i * 0.09, 0.07, { type: 'triangle', gain: 0.07 });
        }
        this.tone(140, 0.52, 0.16, { type: 'sine', gain: 0.1, slideTo: 90 });
        break;
      case 'step':
        this.tone(520, 0, 0.07, { type: 'sine', gain: 0.075, slideTo: 380 });
        break;
      case 'capture':
        this.noise(0, 0.28, 0.26, 420);
        this.tone(190, 0, 0.32, { type: 'sawtooth', gain: 0.15, slideTo: 55 });
        this.tone(90, 0.02, 0.28, { type: 'sine', gain: 0.22, slideTo: 45 });
        break;
      case 'finish':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, i * 0.075, 0.28, { type: 'triangle', gain: 0.12 }));
        break;
      case 'bonus':
        this.tone(740, 0, 0.12, { type: 'sine', gain: 0.09 });
        this.tone(988, 0.1, 0.18, { type: 'sine', gain: 0.09 });
        break;
      case 'victory':
        [523.25, 659.25, 783.99, 1046.5, 1318.5, 1046.5, 1318.5, 1568].forEach((f, i) =>
          this.tone(f, i * 0.14, 0.42, { type: 'triangle', gain: 0.14 }),
        );
        [261.63, 329.63, 392].forEach((f, i) => this.tone(f, 1.15 + i * 0.02, 1.2, { type: 'sine', gain: 0.1 }));
        break;
      case 'coin':
        this.tone(1318.5, 0, 0.1, { type: 'square', gain: 0.045 });
        this.tone(1760, 0.07, 0.18, { type: 'square', gain: 0.04 });
        break;
      case 'chest':
        this.tone(220, 0, 0.25, { type: 'sawtooth', gain: 0.035, slideTo: 330 });
        [659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.tone(f, 0.2 + i * 0.08, 0.4, { type: 'triangle', gain: 0.1 }));
        break;
      case 'click':
        this.tone(620, 0, 0.045, { type: 'sine', gain: 0.06, slideTo: 460 });
        break;
      case 'error':
        this.tone(190, 0, 0.16, { type: 'sawtooth', gain: 0.07, slideTo: 130 });
        break;
    }
  }

  startMusic(): void {
    if (!this.musicEnabled || !this.unlocked) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.master || this.musicTimer) return;
    if (!this.musicGain) {
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0.2;
      this.musicGain.connect(this.master);
    }
    const chords: number[][] = [
      [130.81, 164.81, 196.0, 246.94],
      [110.0, 130.81, 164.81, 196.0],
      [87.31, 130.81, 164.81, 220.0],
      [98.0, 146.83, 196.0, 246.94],
    ];
    const melody = [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 880.0, 783.99];
    let phrase = 0;
    const playPhrase = () => {
      if (!this.musicGain || !this.musicEnabled) return;
      const chord = chords[phrase % chords.length]!;
      const dest = this.musicGain;
      chord.forEach((f, i) =>
        this.tone(f, i * 0.03, 5.6, { type: 'sine', gain: 0.035, destination: dest }),
      );
      melody.forEach((f, i) =>
        this.tone(f, 0.5 + i * 0.62, 0.55, {
          type: 'triangle',
          gain: 0.025,
          destination: dest,
        }),
      );
      phrase += 1;
    };
    playPhrase();
    this.musicTimer = setInterval(playPhrase, 5400);
  }

  stopMusic(): void {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.musicGain) {
      try {
        this.musicGain.gain.value = 0;
      } catch {
        /* ignore */
      }
      this.musicGain = null;
    }
  }
}

export const sound = new SoundManager();
