import { describe, expect, it } from 'vitest';
import {
  beatAt, chordIndexAt, chordIndexAtDurations, chordSpanAt, chordStarts, isStrongBeat, loopIndexAt,
  loopIndexAtDurations, normalizeChordBeats, noteRole, rootOrder, summarizeLoop, timeOfBeat, totalLoopBeats,
} from './timing';

describe('timing', () => {
  it('converts between time and beats', () => {
    expect(beatAt(11, 10, 120)).toBe(2);
    expect(timeOfBeat(4, 10, 120)).toBe(12);
  });

  it('finds the chord and loop for a beat', () => {
    expect(chordIndexAt(0, 4, 4)).toBe(0);
    expect(chordIndexAt(3.9, 4, 4)).toBe(0);
    expect(chordIndexAt(4, 4, 4)).toBe(1);
    expect(chordIndexAt(17, 4, 4)).toBe(0);
    expect(loopIndexAt(15.9, 4, 4)).toBe(0);
    expect(loopIndexAt(16, 4, 4)).toBe(1);
  });

  it('detects strong beats (1 and 3) with tolerance', () => {
    expect(isStrongBeat(0)).toBe(true);
    expect(isStrongBeat(2.1)).toBe(true);
    expect(isStrongBeat(3.9)).toBe(true); // anticipating the next downbeat
    expect(isStrongBeat(1)).toBe(false);
    expect(isStrongBeat(0.5)).toBe(false);
    expect(isStrongBeat(6)).toBe(true);
  });

  it('classifies notes against chord and scale', () => {
    const chord = [2, 5, 9, 0];
    const scale = [2, 4, 5, 7, 9, 11, 0];
    expect(noteRole(5, chord, scale)).toBe('chord');
    expect(noteRole(11, chord, scale)).toBe('scale');
    expect(noteRole(1, chord, scale)).toBe('outside');
    expect(noteRole(-10, chord, scale)).toBe('chord');
  });

  it('summarises a loop', () => {
    const s = summarizeLoop([
      { beat: 0, role: 'chord', strong: true },
      { beat: 1, role: 'scale', strong: false },
      { beat: 2, role: 'outside', strong: true },
      { beat: 4, role: 'chord', strong: true },
    ]);
    expect(s.strongNotes).toBe(3);
    expect(s.strongChordTonePct).toBe(67);
    expect(s.outside).toBe(1);
    expect(summarizeLoop([]).strongChordTonePct).toBeNull();
  });

  it('orders roots for drills', () => {
    expect(rootOrder('chromatic')).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(rootOrder('fifths').slice(0, 4)).toEqual([0, 7, 2, 9]);
    expect(rootOrder('fourths').slice(0, 4)).toEqual([0, 5, 10, 3]);
    const r = rootOrder('random', 0, () => 0.3);
    expect([...r].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

describe('variable chord lengths', () => {
  it('pads, trims and clamps integer lengths, falling back for malformed entries', () => {
    expect(normalizeChordBeats(undefined, 3, 8)).toEqual([8, 8, 8]);
    expect(normalizeChordBeats([-3, 0, 1, 16, 20, 2.5, NaN, Infinity], 9, 2)).toEqual([1, 1, 1, 16, 16, 2, 2, 2, 2]);
    expect(normalizeChordBeats([6, 8], 1, 2)).toEqual([6]);
    expect(normalizeChordBeats([], 1, 99)).toEqual([16]);
    expect(normalizeChordBeats([], 1, -2)).toEqual([1]);
    expect(normalizeChordBeats([], 1, NaN)).toEqual([4]);
  });

  it('has a safe empty chart and holds on beat zero during the count-in', () => {
    expect(normalizeChordBeats([2], 0, 4)).toEqual([]);
    expect(totalLoopBeats([])).toBe(0);
    expect(chordStarts([])).toEqual([]);
    expect(chordIndexAtDurations(17, [])).toBe(0);
    expect(loopIndexAtDurations(17, [])).toBe(0);
    expect(chordSpanAt(17, [])).toMatchObject({ index: 0, loop: 0, beatInLoop: 0, beatsLeft: 1 });
    expect(chordSpanAt(-1, [2, 4])).toEqual(chordSpanAt(0, [2, 4]));
  });

  it.each([1, 2, 4, 8, 16])('matches uniform timing at %i beats per chord', (length) => {
    const durations = [length, length, length];
    for (let b = 0; b < length * 9; b += 0.25) {
      expect(chordIndexAtDurations(b, durations)).toBe(chordIndexAt(b, length, 3));
      expect(loopIndexAtDurations(b, durations)).toBe(loopIndexAt(b, length, 3));
    }
  });

  it.each([
    { lengths: [2, 2, 4], starts: [0, 2, 4], total: 8 },
    { lengths: [3, 1, 6, 2], starts: [0, 3, 4, 10], total: 12 },
    { lengths: [1, 7], starts: [0, 1], total: 8 },
    { lengths: [6, 6], starts: [0, 6], total: 12 },
  ])('tracks every beat and wrap in $lengths', ({ lengths, starts, total }) => {
    expect(chordStarts(lengths)).toEqual(starts);
    expect(totalLoopBeats(lengths)).toBe(total);
    for (const loop of [0, 1, 5]) {
      lengths.forEach((length, index) => {
        const startBeat = starts[index];
        for (let offset = 0; offset < length; offset += 0.25) {
          const beatInLoop = startBeat + offset;
          const beat = loop * total + beatInLoop;
          expect(chordSpanAt(beat, lengths)).toEqual({
            index, loop, startBeat, length, beatInLoop, beatInChord: offset, beatsLeft: length - offset,
          });
          expect(chordIndexAtDurations(beat, lengths)).toBe(index);
          expect(loopIndexAtDurations(beat, lengths)).toBe(loop);
        }
      });
    }
  });

  it('rounds anticipations only for grading, including the next pass', () => {
    const lengths = [2, 6, 4];
    expect(chordIndexAtDurations(1.9, lengths)).toBe(0);
    expect(chordIndexAtDurations(Math.round(1.9), lengths)).toBe(1);
    expect(chordIndexAtDurations(Math.round(11.9), lengths)).toBe(0);
    expect(loopIndexAtDurations(11.9, lengths)).toBe(0);
    expect(loopIndexAtDurations(Math.round(11.9), lengths)).toBe(1);
  });
});
