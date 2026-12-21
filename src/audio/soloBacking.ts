import { midiToFrequency } from '../theory/notes';
import type { Chord } from '../theory/chords';
import { chordIndexAt } from '../lib/timing';
import { backingBeat, type ChordWindow, type Drum, type Groove } from './groove';
import { makeGrooveKit, makeKit } from './kit';
import type { PresetId } from './synth';

interface Arrangement {
  tempo: number;
  beatsPerChord: number;
  chordBeats?: readonly number[];
  groove: Groove;
  backingPreset: PresetId;
  bass: boolean;
  drums: boolean;
}

/** Wrap the chart independently of the continuous four-bar drum phrase. */
export function chordAtBeat(beat: number, count: number, beatsPerChord: number, lengths?: readonly number[]): {
  index: number;
  window?: ChordWindow;
} {
  if (!lengths?.length || lengths.length !== count || lengths.some((n) => !Number.isInteger(n) || n < 1)) {
    return { index: chordIndexAt(beat, beatsPerChord, count) };
  }
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let into = beat % total;
  let index = 0;
  while (into >= lengths[index]) {
    into -= lengths[index];
    index++;
  }
  const chordBeats = lengths[index];
  return { index, window: { beatsIntoChord: into, beatsLeft: chordBeats - into, chordBeats } };
}

type Kit = ReturnType<typeof makeKit>;
const grooveKits = new WeakMap<BaseAudioContext, Partial<Record<'jazzHop' | 'disco', Kit>>>();
const impulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const kitCache = new WeakMap<BaseAudioContext, Kit>();
const wavesCache = new WeakMap<BaseAudioContext, ReturnType<typeof instruments>>();

// A dark stereo room. Keep the dry signal up front and the low end out of
// the reverb. The finite impulse also bounds the tail after a loop stops.
function room(ctx: BaseAudioContext, out: AudioNode) {
  let impulse = impulseCache.get(ctx);
  if (!impulse) {
    const rate = ctx.sampleRate;
    impulse = ctx.createBuffer(2, Math.ceil(rate * 1.5), rate);
    for (let channel = 0; channel < 2; channel++) {
      const samples = impulse.getChannelData(channel);
      let reflection = 0;
      for (let i = Math.floor(rate * 0.023); i < samples.length; i++) {
        reflection += (Math.random() * 2 - 1 - reflection) * 0.32;
        samples[i] = reflection * Math.exp(-4.7 * i / rate);
      }
    }
    impulseCache.set(ctx, impulse);
  }
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse;
  const send = ctx.createBiquadFilter();
  send.type = 'highpass';
  send.frequency.value = 240;
  const wet = ctx.createGain();
  wet.gain.value = 0.78;
  send.connect(reverb).connect(wet).connect(out);
  return send;
}

function instruments(ctx: BaseAudioContext) {
  const wave = (...partials: number[]) => ctx.createPeriodicWave(
    new Float32Array(partials.length + 1), new Float32Array([0, ...partials]),
  );
  return {
    ep: wave(1, 0.26, 0.105, 0.043, 0.023),
    tine: wave(1, 0.21, 0.23, 0.11, 0.05),
    pad: wave(1, 0.42, 0.22, 0.12, 0.065, 0.04, 0.02),
    organ: wave(1, 0.65, 0.28, 0.17, 0.02, 0.07),
    bass: wave(1, 0.37, 0.18, 0.06),
    pluck: wave(1, 0.46, 0.28, 0.18, 0.11, 0.07),
  };
}

// Use the written length and velocity before tempo, chord roll and voice-count gain.
export function epArticulation(groove: Groove, length: number, velocity: number) {
  // The longest disco chop hangs just past the sixteenth.
  const chop = groove === 'disco' && length <= 0.26;
  const tineRatio = groove === 'jazzHop' ? 0.14 + 0.42 * velocity ** 2 : groove === 'disco' ? 0.51 : 0.4;
  return { reedDecay: chop ? 0.42 : 1.55, tineDecay: chop ? 0.14 : 0.23, tineRatio };
}

/** One independent mix per run. Fade the whole band on Stop, including
 * notes queued ahead of the playhead and the room tail. */
export class SoloBacking {
  private ctx: BaseAudioContext;
  private output: GainNode;
  private band: GainNode;
  private bass: GainNode;
  private keys: GainNode;
  private parts?: { groove: Groove; preset: PresetId; withBass: boolean; keys: GainNode; bass: GainNode };
  private ambience: AudioNode;
  private chorus: OscillatorNode;
  private kit: Kit;
  private waves: ReturnType<typeof instruments>;

  constructor(master: AudioNode, volume: number) {
    const ctx = master.context;
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.output.gain.value = volume;
    this.output.connect(master);
    this.band = ctx.createGain();
    this.band.connect(this.output);
    this.bass = ctx.createGain();
    this.bass.connect(this.band);
    this.keys = ctx.createGain();
    this.keys.connect(this.band);
    this.ambience = room(ctx, this.band);
    this.keys.connect(this.ambience);
    // A slow pitch drift on a quiet parallel copy gives the keys movement.
    const delay = ctx.createDelay(0.05);
    delay.delayTime.value = 0.018;
    const depth = ctx.createGain();
    depth.gain.value = 0.0016;
    this.chorus = ctx.createOscillator();
    this.chorus.frequency.value = 0.34;
    this.chorus.connect(depth).connect(delay.delayTime);
    this.chorus.start();
    const blend = ctx.createGain();
    blend.gain.value = 0.27;
    this.keys.connect(delay).connect(blend).connect(this.band);
    let kit = kitCache.get(ctx);
    if (!kit) {
      kit = makeKit(ctx);
      kitCache.set(ctx, kit);
    }
    this.kit = kit;
    let waves = wavesCache.get(ctx);
    if (!waves) {
      waves = instruments(ctx);
      wavesCache.set(ctx, waves);
    }
    this.waves = waves;
  }

  setMix(volume: number, bass: boolean) {
    this.output.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.02);
    this.bass.gain.setTargetAtTime(bass ? 1 : 0, this.ctx.currentTime, 0.02);
  }

  stop() {
    const now = this.ctx.currentTime;
    this.output.gain.setTargetAtTime(0, now, 0.012);
    try {
      this.chorus.stop(now + 0.1);
    } catch {
      /* already stopped */
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        this.output.disconnect();
      }, 150);
    }
  }

  countIn(time: number, accent: boolean) {
    this.drum('rim', time, accent ? 1.27 : 1.1, accent ? 1.24 : 1, this.output);
  }

  play(beat: number, time: number, chords: Chord[], voicings: number[][], settings: Arrangement) {
    const { tempo, beatsPerChord, groove, backingPreset } = settings;
    const seconds = 60 / tempo;
    const { index: i, window: chordWindow } = chordAtBeat(beat, chords.length, beatsPerChord, settings.chordBeats);
    // Retire held notes on the audio clock. Keep the kit, room and transport
    // running so a switch doesn't retrigger the count-in or cut off the reverb.
    const previous = this.parts;
    const changed = previous && (previous.groove !== groove || previous.preset !== backingPreset || previous.withBass !== settings.bass);
    if (changed) {
      previous.keys.gain.setTargetAtTime(0, time, 0.028);
      previous.bass.gain.setTargetAtTime(0, time, 0.028);
      if (typeof window !== 'undefined') {
        const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000) + 250;
        window.setTimeout(() => {
          previous.keys.disconnect();
          previous.bass.disconnect();
        }, delayMs);
      }
    }
    if (!this.parts || changed) {
      const keys = this.ctx.createGain();
      const bass = this.ctx.createGain();
      if (groove === 'jazzHop') {
        keys.connect(this.lowpass(3000)).connect(this.keys);
        bass.connect(this.lowpass(900)).connect(this.bass);
      } else if (groove === 'disco') {
        const sparkle = this.ctx.createBiquadFilter();
        sparkle.type = 'highshelf';
        sparkle.frequency.value = 1850;
        sparkle.gain.value = 3;
        keys.connect(sparkle).connect(this.keys);
        bass.connect(this.bass);
      } else {
        keys.connect(this.keys);
        bass.connect(this.bass);
      }
      this.parts = { groove, preset: backingPreset, withBass: settings.bass, keys, bass };
    }
    const { keys, bass } = this.parts;
    const pattern = backingBeat(beat, beatsPerChord, groove, chords[i], chords[(i + 1) % chords.length], changed, chordWindow);
    if (beat === 0) {
      this.band.gain.setValueAtTime(0.35, time);
      this.band.gain.linearRampToValueAtTime(1, time + Math.min(0.42, seconds));
    }

    if (settings.drums) {
      const kit = groove === 'dreamPop' ? this.kit : this.grooveKit(groove);
      for (const [offset, level, drum] of pattern.drums) {
        const rate = drum === 'kick' ? 1 : groove === 'dreamPop' ? 0.78 : 0.94 + level * 0.09;
        const choke = groove === 'disco' && drum === 'open' ? 0.25 * seconds : undefined;
        this.drum(drum, time + offset * seconds, level, rate, this.band, kit, choke);
      }
    }
    if (settings.bass) {
      for (const [offset, level, length, midi] of pattern.bass) {
        const start = time + offset * seconds;
        const f = midiToFrequency(midi);
        const gate = length * seconds;
        if (groove === 'disco') {
          const pop = offset >= 0.5;
          this.tone(bass, this.waves.bass, f, start, gate, 0.108 * level, 0.006, 0.68, 0.085);
          this.tone(bass, this.waves.pluck, f * 2.003, start, gate, (pop ? 0.074 : 0.052) * level, 0.003, 0.065, 0.06);
        } else {
          this.tone(bass, this.waves.bass, f, start, gate, 0.096 * level, 0.028, 1.4, 0.21);
          this.tone(bass, this.waves.pluck, f * 2.003, start, gate, 0.04 * level, 0.016, 0.105, 0.12);
        }
      }
    }

    const notes = voicings[i];
    for (const [offset, level, length] of pattern.keys) {
      const duration = length * seconds;
      const rollTime = groove === 'dreamPop' ? 0.085 : groove === 'disco' ? 0.014 : offset < 0.05 ? 0.042 : 0.019;
      const roll = Math.min(duration * 0.22, rollTime);
      const gain = 0.056 * level * Math.sqrt(4 / notes.length);
      const articulation = epArticulation(groove, length, level);
      notes.forEach((midi, j) => {
        const pos = j / (notes.length - 1);
        const lag = roll * (offset > 0.5 ? 1 - pos : pos);
        const start = time + offset * seconds + lag;
        this.key(keys, backingPreset, midi, start, duration - lag, gain, pos - 0.5, groove, articulation);
      });
    }
    for (const [offset, level, length, voice] of pattern.picks) {
      const f = midiToFrequency(notes[notes.length - 1 - voice] + 12);
      const start = time + offset * seconds;
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = voice % 2 ? -0.44 : 0.46;
      pan.connect(keys);
      if (groove === 'disco') {
        this.tone(pan, this.waves.pluck, f, start, length * seconds, 0.056 * level, 0.003, 0.09, 0.08);
      } else if (groove === 'jazzHop') {
        this.tone(pan, this.waves.tine, f, start, length * seconds, 0.049 * level, 0.012, 0.38, 0.58);
        this.tone(pan, this.waves.ep, f * 2.006, start, length * seconds, 0.013 * level, 0.008, 0.14, 0.28);
      } else {
        pan.connect(this.ambience);
        this.tone(pan, this.waves.pluck, f, start, length * seconds, 0.046 * level, 0.016, 0.27, 0.48);
        this.tone(pan, this.waves.ep, f * 1.004, start, length * seconds, 0.018 * level, 0.048, 0.68, 0.81);
      }
    }
  }

  private lowpass(hz: number) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = hz;
    filter.Q.value = -3;
    return filter;
  }

  private grooveKit(groove: 'jazzHop' | 'disco') {
    let kits = grooveKits.get(this.ctx);
    if (!kits) {
      kits = {};
      grooveKits.set(this.ctx, kits);
    }
    return kits[groove] ??= makeGrooveKit(this.ctx, groove, this.kit.rim);
  }

  private drum(id: Drum, time: number, level: number, rate: number, out: AudioNode, kit = this.kit, choke?: number) {
    const source = this.ctx.createBufferSource();
    source.buffer = kit[id];
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = level;
    if (choke) {
      gain.gain.setValueAtTime(level, time + choke - 0.006);
      gain.gain.linearRampToValueAtTime(0, time + choke);
    }
    source.connect(gain).connect(out);
    if (id === 'snare') gain.connect(this.ambience);
    source.start(time);
  }

  private key(out: AudioNode, preset: PresetId, midi: number, time: number, gate: number, level: number,
    pan: number, groove: Groove, articulation: ReturnType<typeof epArticulation>) {
    const f = midiToFrequency(midi);
    const stereo = this.ctx.createStereoPanner();
    stereo.pan.value = pan * 0.78;
    stereo.connect(out);
    const funk = groove === 'disco';
    const release = groove === 'dreamPop' ? 1.14 : funk ? 0.18 : Math.min(0.78, gate * 1.8);
    const { ep, tine, pad, organ } = this.waves;
    if (preset === 'ep') {
      // A mellow reed with a slightly stretched tine that dies away first.
      const { reedDecay, tineDecay, tineRatio } = articulation;
      this.tone(stereo, ep, f, time, gate, level, funk ? 0.005 : 0.023, reedDecay, release);
      this.tone(stereo, tine, f * 2.006, time, gate, level * tineRatio, funk ? 0.003 : 0.016, tineDecay, 0.18);
    } else if (preset === 'pad') {
      const swell = groove === 'dreamPop' ? 0.32 : funk ? 0.029 : 0.14;
      this.tone(stereo, pad, f * 0.997, time, gate, level * 0.82, swell, 5, release);
      this.tone(stereo, pad, f * 1.003, time, gate, level * 0.67, swell * 1.4, 5, release);
    } else {
      this.tone(stereo, organ, f, time, gate, level, funk ? 0.008 : 0.052, 6, release);
      this.tone(stereo, ep, f * 1.994, time, gate, level * 0.31, funk ? 0.012 : 0.078, 4, release);
    }
  }

  private tone(out: AudioNode, wave: PeriodicWave, frequency: number, start: number, gate: number,
    peak: number, attack: number, decay: number, release: number) {
    const osc = this.ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.value = frequency;
    const amp = this.ctx.createGain();
    const rise = Math.min(attack, gate * 0.57);
    const sustain = peak * Math.exp(-(gate - rise) / decay);
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(peak, start + rise);
    amp.gain.exponentialRampToValueAtTime(sustain, start + gate);
    amp.gain.exponentialRampToValueAtTime(sustain * 0.001, start + gate + release);
    osc.connect(amp).connect(out);
    osc.start(start);
    osc.stop(start + gate + release);
  }
}
