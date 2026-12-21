import { describe, expect, it } from 'vitest';
import {
  type Chord, chordPcs, chordPcsWithBass, chordSymbol, conventionalRoot, degreePc,
  essentialDegrees, parseChordSymbol, QUALITY_IDS,
} from '../theory/chords';
import { suggestScale } from '../theory/diatonic';
import { midiPc, n, pcOf } from '../theory/notes';
import { BORROWED_PRESETS, DEGREE_PRESETS, parseSoloProgression, progressionChords } from '../theory/progressions';
import { parseProgression } from '../theory/roman';
import { backingBeat, GROOVES, soloVoicings } from './groove';
import dreamPopGolden from './dreamPop.golden.json';

const chart = ['Dm7', 'G7', 'Cmaj7'].map((name) => parseChordSymbol(name)!);
const scales = (chords: Chord[]) => chords.map((chord) => suggestScale(chord, n('C')));
const allChords = QUALITY_IDS.flatMap((quality) =>
  Array.from({ length: 12 }, (_, pc) => ({ quality, root: conventionalRoot(pc, quality) })),
);

describe('solo harmony', () => {
  it('connects a ii-V-I with small movements and adds 9ths and a 13th over the bass', () => {
    expect(soloVoicings(chart, scales(chart), true)).toEqual([
      [53, 57, 60, 64], // F A C E
      [53, 57, 59, 64], // F A B E
      [52, 55, 59, 62], // E G B D
    ]);
  });

  it('preserves every preset in all keys with sevenths on or off', () => {
    for (const { numerals } of [...DEGREE_PRESETS, ...BORROWED_PRESETS]) {
      const original = parseProgression(numerals);
      for (let pc = 0; pc < 12; pc++) {
        const key = conventionalRoot(pc, 'maj');
        for (const sevenths of [false, true]) {
          const parsed = parseSoloProgression(numerals, key, sevenths);
          expect(parsed.errors).toEqual([]);
          expect(parsed.chords).toEqual(progressionChords(original.chords, key, sevenths));
        }
      }
    }
  });

  it('keeps named chords fixed while Roman numerals follow the key and seventh setting', () => {
    const chart = parseSoloProgression('D/F# | ii V7/V V7alt Bbmaj9 C6/9', n('Eb'), true);
    expect(chart.errors).toEqual([]);
    expect(chart.chords.map(chordSymbol)).toEqual(['D/F#', 'Fm7', 'F7', 'Bb7alt', 'Bbmaj9', 'C6/9']);
  });

  it('preserves every named quality, its essential notes and scale-safe colors, with or without bass', () => {
    const { chords, errors } = parseSoloProgression(allChords.map(chordSymbol).join(' '), n('C'), true);
    expect(errors).toEqual([]);
    expect(chords).toEqual(allChords);
    const suggestions = scales(chords);
    for (const bass of [false, true]) {
      soloVoicings(chords, suggestions, bass).forEach((notes, i) => {
        const tones = chordPcs(chords[i]);
        const allowed = [...tones, ...suggestions[i].notes.map(pcOf)];
        expect(notes.length).toBeGreaterThanOrEqual(3);
        expect(notes[notes.length - 1] - notes[0]).toBeLessThan(12);
        expect(notes.every((m) => allowed.includes(midiPc(m)))).toBe(true);
        const essential = essentialDegrees(chords[i].quality).map((d) => degreePc(chords[i], d));
        expect(notes.map(midiPc)).toEqual(expect.arrayContaining(essential));
        if (!bass) expect(notes.map(midiPc)).toContain(tones[0]);
      });
    }
  });
});

describe.each(GROOVES)('%s backing', (groove) => {
  it('plays the written slash bass and keeps the chord root in the keys', () => {
    const { chords } = parseSoloProgression('C/E D/C Gm7/Bb', n('C'), false);
    const keys = soloVoicings(chords, scales(chords), true);
    const alone = soloVoicings(chords, scales(chords), false);
    chords.forEach((chord, i) => {
      const { bass } = backingBeat(i * 2, 2, groove, chord, chords[(i + 1) % chords.length]);
      expect(midiPc(bass[0][3])).toBe(pcOf(chord.bass!));
      expect(midiPc(alone[i][0])).toBe(pcOf(chord.bass!));
      expect(keys[i].map(midiPc)).toContain(pcOf(chord.root));
      expect(alone[i].map(midiPc)).toEqual(expect.arrayContaining(chordPcsWithBass(chord)));
    });
  });

  it('can enter on any beat without losing the harmony or running past a change', () => {
    for (const bpc of [2, 4, 8]) {
      for (let beat = 0; beat < 16; beat++) {
        const { keys, bass } = backingBeat(beat, bpc, groove, chart[0], chart[1], true);
        expect(keys[0][0]).toBeLessThan(0.5);
        expect(bass[0][0]).toBeLessThan(0.5);
        for (const [offset, , gate] of [...keys, ...bass]) {
          expect(gate).toBeGreaterThan(0);
          expect(offset + gate).toBeLessThanOrEqual(bpc - beat % bpc);
        }
      }
    }
  });

  it('uses only reachable picking voices and valid bass tones across all roots and qualities', () => {
    const suggestions = scales(allChords);
    const off = soloVoicings(allChords, suggestions, false);
    const on = soloVoicings(allChords, suggestions, true);
    allChords.forEach((chord, i) => {
      const tones = chordPcs(chord);
      for (let beat = 0; beat < 16; beat++) {
        const { bass, picks } = backingBeat(beat, 4, groove, chord, allChords[(i + 1) % allChords.length]);
        for (const [, , , midi] of bass) expect(tones).toContain(midiPc(midi));
        for (const [, , , voice] of picks) {
          expect(voice).toBeLessThan(Math.min(on[i].length, off[i].length));
        }
      }
    });
  });

  it.each([2, 4, 8])('outlines every change with %i beats per chord and keeps hits inside the chart', (bpc) => {
    const chords = [...chart, parseChordSymbol('Bø7')!, parseChordSymbol('C7alt')!];
    for (let beat = 0; beat < bpc * chords.length * 2; beat++) {
      const i = Math.floor(beat / bpc) % chords.length;
      const chord = chords[i];
      const { keys, picks, bass, drums } = backingBeat(beat, bpc, groove, chord, chords[(i + 1) % chords.length]);
      if (beat % bpc === 0) {
        expect(keys[0][0]).toBeLessThan(0.05);
        expect(midiPc(bass[0][3])).toBe(pcOf(chord.root));
      }
      for (const [offset, level] of [...drums, ...keys, ...bass, ...picks]) {
        expect(offset >= 0 && offset < 1).toBe(true);
        expect(level > 0 && level <= 1).toBe(true);
      }
      for (const [offset, , gate] of [...keys, ...bass, ...picks]) {
        expect(gate).toBeGreaterThan(0);
        expect(offset + gate).toBeLessThanOrEqual(bpc - beat % bpc);
      }
      for (const [, , , midi] of bass) expect(chordPcs(chord)).toContain(midiPc(midi));
    }
  });
});

it('uses the supplied change and gate on a one-beat chord between barlines', () => {
  const window = { beatsIntoChord: 0, beatsLeft: 1, chordBeats: 1 };
  const regular = backingBeat(1, 4, 'dreamPop', chart[0], chart[1]);
  const change = backingBeat(1, 4, 'dreamPop', chart[0], chart[1], false, window);
  expect(regular.keys).toEqual([]);
  expect(change.drums).toEqual(regular.drums);
  expect(change.keys[0][2]).toBeCloseTo(0.88);
  expect(change.bass[0][2]).toBeCloseTo(0.84);
});

describe('dreamPop golden lock (MUST NOT CHANGE)', () => {
  const goldenChords = dreamPopGolden.chords.map((name) => parseChordSymbol(name)!);
  const goldenScales = scales(goldenChords);

  it('preserves exact soloVoicings for dreamPop with and without bass', () => {
    expect(soloVoicings(goldenChords, goldenScales, true)).toEqual(dreamPopGolden.voicingsWithBass);
    expect(soloVoicings(goldenChords, goldenScales, false)).toEqual(dreamPopGolden.voicingsWithoutBass);
  });

  it.each([
    [2, false, 'bpc2_steady'],
    [2, true, 'bpc2_enter'],
    [4, false, 'bpc4_steady'],
    [4, true, 'bpc4_enter'],
    [8, false, 'bpc8_steady'],
    [8, true, 'bpc8_enter'],
  ] as const)('matches exact dreamPop beat output for bpc=%i entering=%s', (bpc, entering, key) => {
    const actual = Array.from({ length: 32 }, (_, beat) => {
      const i = Math.floor(beat / bpc) % goldenChords.length;
      const next = goldenChords[(i + 1) % goldenChords.length];
      return backingBeat(beat, bpc, 'dreamPop', goldenChords[i], next, entering);
    });
    expect(actual).toEqual(dreamPopGolden.beats[key]);
  });
});
