import type { Drum } from './groove';

const TAU = 2 * Math.PI;

/** Render the short one-shots once, at the device's sample rate. */
export function makeKit(ctx: BaseAudioContext): Record<Drum, AudioBuffer> {
  const rate = ctx.sampleRate;
  const coefficient = (hz: number) => 1 - Math.exp(-TAU * hz / rate);
  function sample(length: number, sound: (t: number, noise: number) => number) {
    const buffer = ctx.createBuffer(1, Math.ceil(length * rate), rate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = sound(i / rate, Math.random() * 2 - 1);
    }
    return buffer;
  }

  const kick = sample(0.48, (t, noise) => {
    // Integrate a falling pitch so the beater settles into a round low note.
    const phase = TAU * (51 * t + 1.65 * (1 - Math.exp(-55 * t)));
    const body = Math.sin(phase) + 0.17 * Math.sin(2 * phase) * Math.exp(-25 * t);
    return (1 - Math.exp(-300 * t)) * (0.146 * body * Math.exp(-12 * t) + 0.008 * noise * Math.exp(-90 * t));
  });

  let low = 0;
  let high = 0;
  const lowCut = coefficient(850);
  const highCut = coefficient(3900);
  const snare = sample(0.38, (t, noise) => {
    // A skin, a quieter second mode and two staggered bursts of wire noise.
    low += (noise - low) * lowCut;
    high += (noise - high) * highCut;
    const skin = Math.sin(TAU * (184 * t + 0.6 * (1 - Math.exp(-58 * t)))) + 0.47 * Math.sin(TAU * 314 * t);
    const wires = Math.exp(-19 * t) + 0.65 * Math.exp(-130 * Math.abs(t - 0.017));
    return (1 - Math.exp(-310 * t)) * (0.049 * skin * Math.exp(-27 * t) + 0.097 * (high - low) * wires);
  });

  const rim = sample(0.24, (t, noise) => {
    const wood = Math.sin(TAU * 435 * t) + 0.48 * Math.sin(TAU * 862 * t) + 0.19 * noise;
    return 0.056 * (1 - Math.exp(-230 * t)) * Math.exp(-31 * t) * wood;
  });

  function hat(decay: number) {
    let dark = 0;
    let bright = 0;
    const darkCut = coefficient(4100);
    const brightCut = coefficient(9500);
    return sample(7 / decay, (t, noise) => {
      dark += (noise - dark) * darkCut;
      bright += (noise - bright) * brightCut;
      const metal = Math.sin(TAU * 6217 * t) + Math.sin(TAU * 8333 * t);
      return 0.061 * (bright - dark + 0.026 * metal) * (1 - Math.exp(-390 * t)) * Math.exp(-decay * t);
    });
  }
  return { kick, snare, rim, hat: hat(58), open: hat(19) };
}

/** Only render the selected rhythm section. The count-in and rim stay on
 * the original kit, and dreamPop never needs these buffers. */
export function makeGrooveKit(ctx: BaseAudioContext, groove: 'jazzHop' | 'disco', rim: AudioBuffer): Record<Drum, AudioBuffer> {
  const jazz = groove === 'jazzHop';
  const rate = ctx.sampleRate;

  // Band-limit the noise independently for the beater, wires and metal.
  function sample(length: number, lo: number, hi: number, sound: (t: number, noise: number) => number) {
    const buffer = ctx.createBuffer(1, Math.ceil(length * rate), rate);
    const data = buffer.getChannelData(0);
    const slow = 1 - Math.exp(-TAU * lo / rate);
    const fast = 1 - Math.exp(-TAU * hi / rate);
    let low = 0;
    let high = 0;
    for (let i = 0; i < data.length; i++) {
      const noise = Math.random() * 2 - 1;
      low += slow * (noise - low);
      high += fast * (noise - high);
      data[i] = sound(i / rate, high - low);
    }
    return buffer;
  }

  const kick = jazz ? sample(0.55, 350, 1900, (t, noise) => {
    const phase = TAU * (46 * t + 1.24 * (1 - Math.exp(-48 * t)));
    const body = Math.sin(phase) + 0.13 * Math.sin(2 * phase);
    return (1 - Math.exp(-230 * t)) * (0.155 * body * Math.exp(-11 * t) + 0.012 * noise * Math.exp(-75 * t));
  }) : sample(0.36, 1400, 7800, (t, noise) => {
    const phase = TAU * (57 * t + 1.84 * (1 - Math.exp(-76 * t)));
    const body = Math.sin(phase) + 0.26 * Math.sin(2 * phase) * Math.exp(-22 * t);
    return (1 - Math.exp(-780 * t)) * (0.17 * body * Math.exp(-17 * t) + 0.047 * noise * Math.exp(-155 * t));
  });

  const snare = jazz ? sample(0.4, 540, 3250, (t, noise) => {
    const wood = Math.sin(TAU * 168 * t) + 0.39 * Math.sin(TAU * 287 * t);
    const brush = Math.exp(-18 * t) + 0.41 * Math.exp(-87 * Math.abs(t - 0.024));
    return (1 - Math.exp(-300 * t)) * (0.056 * wood * Math.exp(-24 * t) + 0.093 * noise * brush);
  }) : sample(0.32, 1100, 8300, (t, noise) => {
    const skin = Math.sin(TAU * (202 * t + 0.53 * (1 - Math.exp(-100 * t))));
    // Slightly staggered palms over the initial crack.
    const clap = Math.exp(-220 * Math.abs(t - 0.011)) + 0.74 * Math.exp(-170 * Math.abs(t - 0.025));
    const burst = 0.127 * Math.exp(-27 * t) + 0.069 * clap;
    return (1 - Math.exp(-820 * t)) * (0.064 * skin * Math.exp(-33 * t) + noise * burst);
  });

  function cymbal(decay: number) {
    const pitch = jazz ? 5250 : 7210;
    return sample(7 / decay, jazz ? 3100 : 5200, jazz ? 6900 : 12500, (t, noise) => {
      const metal = Math.sin(TAU * pitch * t) + Math.sin(TAU * pitch * 1.37 * t);
      const envelope = (1 - Math.exp(-(jazz ? 440 : 1050) * t)) * Math.exp(-decay * t);
      return (jazz ? 0.058 : 0.071) * (noise + 0.022 * metal) * envelope;
    });
  }
  return { kick, snare, rim, hat: cymbal(jazz ? 52 : 86), open: cymbal(jazz ? 16 : 24) };
}
