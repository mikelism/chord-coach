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

const LIMITER_THRESHOLD = 0.72;
const LIMITER_SAMPLES = 2049;
const LIMITER_HEADROOM_SCALE = 2;

/**
 * Zero-latency soft-knee limiter mapped over input [-2, 2] (with 0.5x master pre-gain):
 * exact unity gain up to +/-0.72, C1-smooth tanh ceiling up to +/-1.0 across +6 dB of overload.
 */
function makeSoftLimiterCurve(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(LIMITER_SAMPLES * 4));
  const mid = (LIMITER_SAMPLES - 1) / 2;
  const headroom = 1 - LIMITER_THRESHOLD;
  for (let i = 0; i < LIMITER_SAMPLES; i++) {
    const x = ((i - mid) / mid) * LIMITER_HEADROOM_SCALE;
    const ax = Math.abs(x);
    if (ax <= LIMITER_THRESHOLD) {
      curve[i] = x;
    } else {
      curve[i] = Math.sign(x) * (LIMITER_THRESHOLD + headroom * Math.tanh((ax - LIMITER_THRESHOLD) / headroom));
    }
  }
  return curve;
}

const SOFT_LIMITER_CURVE = makeSoftLimiterCurve();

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
  amp.gain.value = 0;
  amp.gain.setValueAtTime(0, t);
  const peak = 0.22 * v;
  amp.gain.linearRampToValueAtTime(peak, t + 0.002);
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
  let stopped = false;
  const stopOscs = (when: number) => {
    if (stopped) return;
    stopped = true;
    oscs.forEach((o) => {
      try {
        o.stop(when);
      } catch {
        /* already stopped */
      }
    });
  };
  carrier.onended = () => {
    amp.disconnect();
  };
  const autoStop =
    typeof window !== 'undefined'
      ? window.setTimeout(() => stopOscs(Math.max(end, ctx.currentTime)), Math.max(0, (end - ctx.currentTime) * 1000) + 50)
      : null;

  return {
    release(when) {
      if (autoStop !== null) window.clearTimeout(autoStop);
      if (stopped) return;
      holdParam(amp.gain, when);
      amp.gain.setTargetAtTime(0, when, 0.06);
      stopOscs(Math.min(end, when + 0.45));
    },
  };
}

function createPad(ctx: AudioContext, out: AudioNode, midi: number, velocity: number, t: number, live = false): Voice {
  const f = midiToFrequency(midi);
  const v = velocityGain(velocity);
  const peak = 0.09 * v;
  const amp = ctx.createGain();
  amp.gain.value = 0;
  amp.gain.setValueAtTime(0, t);
  if (live) {
    // Soft but immediate onset when monitoring live MIDI, then swell to full level.
    amp.gain.linearRampToValueAtTime(peak * 0.45, t + 0.018);
    amp.gain.linearRampToValueAtTime(peak, t + 0.16);
  } else {
    amp.gain.linearRampToValueAtTime(peak, t + 0.22);
  }
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(live ? 750 : 400, t);
  filter.frequency.linearRampToValueAtTime(1600 + 800 * v, t + (live ? 0.35 : 0.6));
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
  oscs[0].onended = () => {
    amp.disconnect();
  };
  let released = false;
  return {
    release(when) {
      if (released) return;
      released = true;
      holdParam(amp.gain, when);
      amp.gain.setTargetAtTime(0, when, 0.35);
      oscs.forEach((o) => {
        try {
          o.stop(when + 2);
        } catch {
          /* already stopped */
        }
      });
    },
  };
}

function createOrgan(ctx: AudioContext, out: AudioNode, midi: number, velocity: number, t: number): Voice {
  const f = midiToFrequency(midi);
  const v = 0.6 + 0.4 * (velocity / 127);
  const amp = ctx.createGain();
  amp.gain.value = 0;
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(0.1 * v, t + 0.003);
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
  oscs[0].onended = () => {
    amp.disconnect();
  };
  let released = false;
  return {
    release(when) {
      if (released) return;
      released = true;
      holdParam(amp.gain, when);
      amp.gain.setTargetAtTime(0, when, 0.03);
      oscs.forEach((o) => {
        try {
          o.stop(when + 0.3);
        } catch {
          /* already stopped */
        }
      });
    },
  };
}

type VoiceCreator = (ctx: AudioContext, out: AudioNode, midi: number, velocity: number, t: number, live?: boolean) => Voice;
const CREATORS: Record<PresetId, VoiceCreator> = { ep: createEp, pad: createPad, organ: createOrgan };

function createAudioContext(Ctor: typeof AudioContext): AudioContext {
  // Request the smallest hardware audio buffer the OS/driver supports; fall back to 'interactive'.
  try {
    return new Ctor({ latencyHint: 0 });
  } catch {
    return new Ctor({ latencyHint: 'interactive' });
  }
}

export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private monitorBus: GainNode | null = null;
  private backingBus: GainNode | null = null;
  private masterScale = 1;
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
      const ctx = createAudioContext(Ctor);
      const master = ctx.createGain();
      // Soft-knee waveshaper protects against clipping with 0 ms lookahead (unlike DynamicsCompressorNode).
      if (typeof ctx.createWaveShaper === 'function') {
        this.masterScale = 1 / LIMITER_HEADROOM_SCALE;
        master.gain.value = this.volume * this.masterScale;
        const limiter = ctx.createWaveShaper();
        limiter.curve = SOFT_LIMITER_CURVE;
        limiter.oversample = 'none';
        master.connect(limiter).connect(ctx.destination);
      } else {
        this.masterScale = 1;
        master.gain.value = this.volume;
        master.connect(ctx.destination);
      }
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
    const state = this.ctx.state as string;
    if (state !== 'running' && state !== 'closed') void this.ctx.resume();
    return this.ctx;
  }

  get started(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Audio clock in seconds (0 before the context exists). */
  now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /**
   * Audio clock time corresponding to what is currently being heard at the output
   * device (or at `eventPerformanceTime`, e.g. a MIDIMessageEvent.timeStamp).
   * Compensates for baseLatency + outputLatency when available.
   */
  outputTime(eventPerformanceTime?: number): number {
    const ctx = this.ctx;
    if (!ctx) return this.now();
    const perfNow = performance.now();
    const validEventTime =
      eventPerformanceTime !== undefined &&
      eventPerformanceTime > 0 &&
      Math.abs(perfNow - eventPerformanceTime) < 1000;
    const ref = validEventTime ? eventPerformanceTime : perfNow;
    const renderNow = this.now();
    if (typeof ctx.getOutputTimestamp === 'function') {
      const ts = ctx.getOutputTimestamp();
      if (ts.contextTime && ts.contextTime > 0 && ts.performanceTime && ts.performanceTime > 0) {
        const estimated = ts.contextTime + (ref - ts.performanceTime) / 1000;
        return Math.min(renderNow, Math.max(0, estimated));
      }
    }
    const base = typeof ctx.baseLatency === 'number' && Number.isFinite(ctx.baseLatency) ? ctx.baseLatency : 0;
    const out = typeof ctx.outputLatency === 'number' && Number.isFinite(ctx.outputLatency) ? ctx.outputLatency : 0;
    const lag = validEventTime ? Math.max(0, (perfNow - eventPerformanceTime) / 1000) : 0;
    return Math.max(0, renderNow - base - out - lag);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v * this.masterScale, this.ctx.currentTime, 0.02);
    }
  }

  /** Live note for monitoring the player. */
  noteOn(midi: number, velocity: number): void {
    const ctx = this.ensure();
    if (!ctx) return;
    this.noteOff(midi);
    const voice = CREATORS[this.preset](ctx, this.monitorBus!, midi, velocity, ctx.currentTime, true);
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
