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
