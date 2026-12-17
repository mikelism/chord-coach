import { describe, expect, it } from 'vitest';
import { beatAt, chordIndexAt, isStrongBeat, loopIndexAt, noteRole, rootOrder, summarizeLoop, timeOfBeat } from './timing';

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
