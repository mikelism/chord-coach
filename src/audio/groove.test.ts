import { describe, expect, it } from 'vitest';
import { type Chord, chordPcs, conventionalRoot, parseChordSymbol, QUALITY_IDS } from '../theory/chords';
import { suggestScale } from '../theory/diatonic';
import { midiPc, n, pcOf } from '../theory/notes';
import { backingBeat, GROOVES, soloVoicings } from './groove';

const chart = ['Dm7', 'G7', 'Cmaj7'].map((name) => parseChordSymbol(name)!);
const scales = (chords: Chord[]) => chords.map((chord) => suggestScale(chord, n('C')));

describe('solo harmony', () => {
  it('connects a ii-V-I with small movements and adds 9ths and a 13th over the bass', () => {
    expect(soloVoicings(chart, scales(chart), true)).toEqual([
      [53, 57, 60, 64], // F A C E
      [53, 57, 59, 64], // F A B E
      [52, 55, 59, 62], // E G B D
    ]);
  });

  it('keeps all chord qualities compact, uses scale-safe colors and restores roots without bass', () => {
    const chords = QUALITY_IDS.flatMap((quality) =>
      Array.from({ length: 12 }, (_, pc) => ({ quality, root: conventionalRoot(pc, quality) })),
    );
    const suggestions = scales(chords);
    for (const bass of [false, true]) {
      soloVoicings(chords, suggestions, bass).forEach((notes, i) => {
        const tones = chordPcs(chords[i]);
        const allowed = [...tones, ...suggestions[i].notes.map(pcOf)];
        expect(notes.length).toBeGreaterThanOrEqual(3);
        expect(notes[notes.length - 1] - notes[0]).toBeLessThan(12);
        expect(notes.every((m) => allowed.includes(midiPc(m)))).toBe(true);
        if (!bass) expect(notes.map(midiPc)).toContain(tones[0]);
      });
    }
  });
});

describe.each(GROOVES)('%s backing', (groove) => {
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
