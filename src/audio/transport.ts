/**
 * Lookahead scheduler on the audio clock. Calls `onBeat(beat, time)` slightly
 * ahead of each beat so sounds can be scheduled sample-accurately; the UI
 * reads the position from `beatNow()` on animation frames.
 */
import { synth } from './synth';
import { beatAt, timeOfBeat } from '../lib/timing';

const LOOKAHEAD_S = 0.12;
const TICK_MS = 25;

export class Transport {
  private timer: number | null = null;
  private nextBeat = 0;
  startTime = 0;
  bpm = 100;
  private onBeat: (beat: number, time: number) => void = () => {};

  get running(): boolean {
    return this.timer !== null;
  }

  /** Returns false when Web Audio is unavailable. */
  start(bpm: number, onBeat: (beat: number, time: number) => void, countInSeconds = 0.15): boolean {
    this.stop();
    const ctx = synth.ensure();
    if (!ctx) return false;
    this.bpm = bpm;
    this.onBeat = onBeat;
    this.startTime = ctx.currentTime + countInSeconds;
    this.nextBeat = 0;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    return true;
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }

  /** Current audible position in beats (negative during the count-in). */
  beatNow(): number {
    return beatAt(synth.outputTime(), this.startTime, this.bpm);
  }

  beatOfTime(audioTime: number): number {
    return beatAt(audioTime, this.startTime, this.bpm);
  }

  private tick(): void {
    const horizon = synth.now() + LOOKAHEAD_S;
    while (timeOfBeat(this.nextBeat, this.startTime, this.bpm) < horizon) {
      this.onBeat(this.nextBeat, timeOfBeat(this.nextBeat, this.startTime, this.bpm));
      this.nextBeat++;
    }
  }
}
