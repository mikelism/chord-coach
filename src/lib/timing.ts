/**
 * Pure timing helpers for loops, metronome and solo analysis. Beats are
 * quarter notes counted from the start of the loop (beat 0 = bar 1, beat 1).
 */
import { mod } from '../theory/notes';

export function beatAt(time: number, startTime: number, bpm: number): number {
  return ((time - startTime) * bpm) / 60;
}

export function timeOfBeat(beat: number, startTime: number, bpm: number): number {
  return startTime + (beat * 60) / bpm;
}

/** Which chord of a looping progression is active on a beat. */
export function chordIndexAt(beat: number, beatsPerChord: number, chordCount: number): number {
  if (chordCount <= 0) return 0;
  return mod(Math.floor(beat / beatsPerChord), chordCount);
}

/** Number of completed passes through the loop. */
export function loopIndexAt(beat: number, beatsPerChord: number, chordCount: number): number {
  return Math.floor(beat / (beatsPerChord * Math.max(1, chordCount)));
}

export const BEATS_PER_BAR = 4;
export const MIN_CHORD_BEATS = 1;
export const MAX_CHORD_BEATS = 16;

export function normalizeChordBeats(
  durations: readonly number[] | undefined, chordCount: number, fallback: number,
): number[] {
  const clamp = (n: number) => Math.min(MAX_CHORD_BEATS, Math.max(MIN_CHORD_BEATS, n));
  const uniform = Number.isInteger(fallback) ? clamp(fallback) : BEATS_PER_BAR;
  return Array.from({ length: chordCount }, (_, i) => {
    const beats = durations?.[i];
    return beats !== undefined && Number.isInteger(beats) ? clamp(beats) : uniform;
  });
}

export function totalLoopBeats(durations: readonly number[]): number {
  return durations.reduce((sum, length) => sum + length, 0);
}

export function chordStarts(durations: readonly number[]): number[] {
  const starts: number[] = [];
  let beat = 0;
  for (const length of durations) {
    starts.push(beat);
    beat += length;
  }
  return starts;
}

export interface ChordSpan {
  index: number;
  loop: number;
  beatInLoop: number;
  beatInChord: number;
  beatsLeft: number;
  /** Offset from the start of this loop, in quarter notes. */
  startBeat: number;
  length: number;
}

/** Resolve a continuous transport position against normalized chord lengths. */
export function chordSpanAt(beat: number, durations: readonly number[]): ChordSpan {
  const total = totalLoopBeats(durations);
  if (!total) return { index: 0, loop: 0, beatInLoop: 0, beatInChord: 0, beatsLeft: 1, startBeat: 0, length: 1 };
  const position = Math.max(0, beat);
  const loop = Math.floor(position / total);
  const beatInLoop = position % total;
  let index = 0;
  let startBeat = 0;
  while (index < durations.length - 1 && startBeat + durations[index] <= beatInLoop) {
    startBeat += durations[index++];
  }
  const length = durations[index];
  const beatInChord = beatInLoop - startBeat;
  return { index, loop, beatInLoop, beatInChord, beatsLeft: length - beatInChord, startBeat, length };
}

export function chordIndexAtDurations(beat: number, durations: readonly number[]): number {
  return chordSpanAt(beat, durations).index;
}

export function loopIndexAtDurations(beat: number, durations: readonly number[]): number {
  const total = totalLoopBeats(durations);
  return total ? Math.floor(Math.max(0, beat) / total) : 0;
}

/**
 * Strong beats in 4/4 are beats 1 and 3. A note counts as on a strong beat
 * when it is within `tolerance` beats (default an eighth-note window: a
 * sixteenth either side) of one.
 */
export function isStrongBeat(beat: number, tolerance = 0.25, beatsPerBar = 4): boolean {
  const inBar = mod(beat, beatsPerBar);
  const nearest = Math.round(inBar);
  if (Math.abs(inBar - nearest) > tolerance) return false;
  return mod(nearest, 2) === 0;
}

export type NoteRole = 'chord' | 'scale' | 'outside';

export function noteRole(pc: number, chordPcs: readonly number[], scalePcs: readonly number[]): NoteRole {
  const p = mod(pc, 12);
  if (chordPcs.includes(p)) return 'chord';
  if (scalePcs.includes(p)) return 'scale';
  return 'outside';
}

export interface SoloNote {
  beat: number;
  role: NoteRole;
  strong: boolean;
}

export interface LoopSummary {
  notes: number;
  strongNotes: number;
  strongChordTones: number;
  /** 0..100, or null when no note fell on a strong beat */
  strongChordTonePct: number | null;
  chordTones: number;
  scaleTones: number;
  outside: number;
}

export function summarizeLoop(notes: readonly SoloNote[]): LoopSummary {
  const strong = notes.filter((x) => x.strong);
  const strongChord = strong.filter((x) => x.role === 'chord').length;
  return {
    notes: notes.length,
    strongNotes: strong.length,
    strongChordTones: strongChord,
    strongChordTonePct: strong.length ? Math.round((strongChord / strong.length) * 100) : null,
    chordTones: notes.filter((x) => x.role === 'chord').length,
    scaleTones: notes.filter((x) => x.role === 'scale').length,
    outside: notes.filter((x) => x.role === 'outside').length,
  };
}

/** Order of the 12 roots for drills. */
export type KeyOrder = 'chromatic' | 'fifths' | 'fourths' | 'random';

export function rootOrder(order: KeyOrder, startPc = 0, random: () => number = Math.random): number[] {
  const step = order === 'fifths' ? 7 : order === 'fourths' ? 5 : 1;
  const seq = Array.from({ length: 12 }, (_, i) => mod(startPc + i * step, 12));
  if (order !== 'random') return seq;
  for (let i = seq.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [seq[i], seq[j]] = [seq[j], seq[i]];
  }
  return seq;
}
