/**
 * Small WebAudio poly synth: a two-operator FM electric piano, a soft pad, an
 * organ, a bass for backing loops and a metronome click. The AudioContext is
 * created lazily on the first user gesture (browser autoplay rules).
 */
import { midiToFrequency } from '../theory/notes';
import { SoloBacking } from './soloBacking';

export type PresetId = 'ep' | 'pad' | 'organ';
export const PRESETS: PresetId[] = ['ep', 'pad', 'organ'];

interface Voice {
  release(when: number): void;
}

function holdParam(param: AudioParam, when: number): void {
  const p = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
  if (typeof p.cancelAndHoldAtTime === 'function') {
    p.cancelAndHoldAtTime(when);
  } else {
    const v = param.value;
    param.cancelScheduledValues(when);
    param.setValueAtTime(v, when);
  }
}

function velocityGain(velocity: number): number {
  const v = Math.max(1, Math.min(127, velocity)) / 127;
  return 0.25 + 0.75 * v * v;
}

function createEp(ctx: AudioContext, out: AudioNode, midi: number, velocity: number, t: number): Voice {
  const f = midiToFrequency(midi);
  const v = velocityGain(velocity);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  const peak = 0.22 * v;
  amp.gain.linearRampToValueAtTime(peak, t + 0.004);
  const decay = Math.max(0.8, 4.2 - (midi - 36) * 0.05);
  amp.gain.exponentialRampToValueAtTime(peak * 0.25, t + decay * 0.35);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  amp.connect(out);

  const carrier = ctx.createOscillator();
  carrier.type = 'sine';
  carrier.frequency.setValueAtTime(f, t);
  const mod = ctx.createOscillator();
  mod.type = 'sine';
  mod.frequency.setValueAtTime(f, t);
  const modGain = ctx.createGain();
  modGain.gain.setValueAtTime(f * (0.9 + 1.6 * v), t);
  modGain.gain.exponentialRampToValueAtTime(f * 0.12 + 1, t + 0.9);
  mod.connect(modGain).connect(carrier.frequency);
  carrier.connect(amp);

  // Tine "bark": a short high partial on the attack.
  const tine = ctx.createOscillator();
  tine.type = 'sine';
  tine.frequency.setValueAtTime(f * 7.02, t);
  const tineGain = ctx.createGain();
  tineGain.gain.setValueAtTime(0.06 * v, t);
  tineGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  tine.connect(tineGain).connect(amp);

  const oscs = [carrier, mod, tine];
  oscs.forEach((o) => o.start(t));
  const end = t + decay + 0.05;
  oscs.forEach((o) => o.stop(end));
  return {
    release(when) {
      holdParam(amp.gain, when);
      amp.gain.setTargetAtTime(0, when, 0.07);
      oscs.forEach((o) => {
        try {
          o.stop(Math.min(end, when + 0.6));
        } catch {
          /* already stopped */
        }
      });
    },
  };
}

function createPad(ctx: AudioContext, out: AudioNode, midi: number, velocity: number, t: number): Voice {
  const f = midiToFrequency(midi);
  const v = velocityGain(velocity);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(0.09 * v, t + 0.25);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(400, t);
  filter.frequency.linearRampToValueAtTime(1600 + 800 * v, t + 0.6);
  filter.Q.value = 0.7;
  filter.connect(amp).connect(out);
  const oscs = [-6, 6].map((cents) => {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f, t);
    o.detune.setValueAtTime(cents, t);
    o.connect(filter);
    o.start(t);
    return o;
  });
  const sub = ctx.createOscillator();
  sub.type = 'triangle';
  sub.frequency.setValueAtTime(f / 2, t);
  const subGain = ctx.createGain();
  subGain.gain.value = 0.4;
  sub.connect(subGain).connect(filter);
  sub.start(t);
  oscs.push(sub);
  return {
    release(when) {
      holdParam(amp.gain, when);
      amp.gain.setTargetAtTime(0, when, 0.35);
      oscs.forEach((o) => o.stop(when + 2));
    },
  };
}

function createOrgan(ctx: AudioContext, out: AudioNode, midi: number, velocity: number, t: number): Voice {
  const f = midiToFrequency(midi);
  const v = 0.6 + 0.4 * (velocity / 127);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(0.1 * v, t + 0.01);
  amp.connect(out);
  const partials: [number, number][] = [
    [0.5, 0.5],
    [1, 1],
    [2, 0.55],
    [3, 0.25],
    [4, 0.2],
  ];
  const oscs = partials.map(([ratio, gain]) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * ratio, t);
    const g = ctx.createGain();
    g.gain.value = gain * 0.45;
    o.connect(g).connect(amp);
    o.start(t);
    return o;
  });
  return {
    release(when) {
      holdParam(amp.gain, when);
      amp.gain.setTargetAtTime(0, when, 0.03);
      oscs.forEach((o) => o.stop(when + 0.3));
    },
  };
}

const CREATORS: Record<PresetId, typeof createEp> = { ep: createEp, pad: createPad, organ: createOrgan };

export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private monitorBus: GainNode | null = null;
  private backingBus: GainNode | null = null;
  private voices = new Map<number, Voice>();
  preset: PresetId = 'ep';
  private volume = 0.8;

  /** Create or resume the audio context. Call from a user gesture. Returns null without Web Audio. */
  ensure(): AudioContext | null {
    if (!this.ctx) {
      if (typeof window === 'undefined') return null;
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor({ latencyHint: 'interactive' });
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      const master = ctx.createGain();
      master.gain.value = this.volume;
      master.connect(comp).connect(ctx.destination);
      const monitorBus = ctx.createGain();
      monitorBus.connect(master);
      const backingBus = ctx.createGain();
      backingBus.gain.value = 0.8;
      backingBus.connect(master);
      this.ctx = ctx;
      this.master = master;
      this.monitorBus = monitorBus;
      this.backingBus = backingBus;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  get started(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Audio clock in seconds (0 before the context exists). */
  now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** Live note for monitoring the player. */
  noteOn(midi: number, velocity: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.noteOff(midi);
    const voice = CREATORS[this.preset](ctx, this.monitorBus!, midi, velocity, ctx.currentTime);
    this.voices.set(midi, voice);
  }

  noteOff(midi: number): void {
    const v = this.voices.get(midi);
    if (!v || !this.ctx) return;
    v.release(this.ctx.currentTime);
    this.voices.delete(midi);
  }

  allNotesOff(): void {
    for (const midi of [...this.voices.keys()]) this.noteOff(midi);
  }

  createSoloBacking(volume: number): SoloBacking | null {
    return this.ensure() && this.master ? new SoloBacking(this.master, volume) : null;
  }

  /** Scheduled chord (for demos and backing). */
  playChord(notes: number[], when: number, duration: number, velocity = 80, preset: PresetId = this.preset): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = Math.max(when, ctx.currentTime);
    for (const midi of notes) {
      const voice = CREATORS[preset](ctx, this.backingBus!, midi, velocity, t);
      voice.release(t + duration);
    }
  }

  playBass(midi: number, when: number, duration: number, velocity = 90): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = Math.max(when, ctx.currentTime);
    const f = midiToFrequency(midi);
    const amp = ctx.createGain();
    const peak = 0.32 * velocityGain(velocity);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + 0.006);
    amp.gain.exponentialRampToValueAtTime(peak * 0.55, t + 0.25);
    amp.gain.setTargetAtTime(0, t + duration, 0.05);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(300, t + 0.3);
    filter.connect(amp).connect(this.backingBus!);
    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f;
    o1.connect(filter);
    o2.connect(filter);
    [o1, o2].forEach((o) => {
      o.start(t);
      o.stop(t + duration + 0.4);
    });
  }

  click(when: number, accent: boolean): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = Math.max(when, ctx.currentTime);
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = accent ? 1800 : 1200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(accent ? 0.12 : 0.07, t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 600;
    o.connect(hp).connect(g).connect(this.backingBus!);
    o.start(t);
    o.stop(t + 0.05);
  }
}

export const synth = new Synth();
