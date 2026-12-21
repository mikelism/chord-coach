import { describe, expect, it } from 'vitest';
import {
  type Chord, chordPcs, chordPcsWithBass, chordSymbol, conventionalRoot, degreePc,
  essentialDegrees, parseChordSymbol, QUALITY_IDS,
} from '../theory/chords';
import { suggestScale } from '../theory/diatonic';
import { midiPc, n, pcOf } from '../theory/notes';
import { BORROWED_PRESETS, DEGREE_PRESETS, parseSoloProgression, progressionChords } from '../theory/progressions';
import { parseProgression } from '../theory/roman';
import { chordAtBeat, epArticulation } from './soloBacking';
import { backingBeat, type ChordWindow, type Groove, GROOVES, soloVoicings } from './groove';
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

describe('chord windows', () => {
  const lengths = [1, 2, 3, 5, 6, 7, 8, 16] as const;
  const chords = ['D/C', 'Bø7', 'C7alt', 'Gm7/Bb', 'Cmaj9', 'D/F#', 'Dm7', 'G7'].map((name) => parseChordSymbol(name)!);

  it('loops uneven lengths independently of the bar and falls back to uniform timing', () => {
    expect(chordAtBeat(5, 2, 4, [3])).toEqual({ index: 1 });
    expect(chordAtBeat(5, 2, 4, [0, 0])).toEqual({ index: 1 });
    let beat = 0;
    for (let loop = 0; loop < 2; loop++) {
      lengths.forEach((chordBeats, index) => {
        for (let into = 0; into < chordBeats; into++, beat++) {
          expect(chordAtBeat(beat, chords.length, 4, lengths)).toEqual({
            index, window: { beatsIntoChord: into, beatsLeft: chordBeats - into, chordBeats },
          });
          expect(chordAtBeat(beat, chords.length, 4)).toEqual({ index: Math.floor(beat / 4) % chords.length });
        }
      });
    }
  });

  it.each(GROOVES)('%s follows uneven changes on every beat of the phrase, including live entry', (groove) => {
    for (let start = 0; start < 16; start++) {
      let beat = start;
      lengths.forEach((chordBeats, index) => {
        const chord = chords[index];
        const allowed = chordPcsWithBass(chord);
        for (let into = 0; into < chordBeats; into++, beat++) {
          const left = chordBeats - into;
          for (const entering of [false, true]) {
            const { keys, bass, picks } = backingBeat(beat, 4, groove, chord, chords[(index + 1) % chords.length], entering,
              { beatsIntoChord: into, beatsLeft: left, chordBeats });
            if (into === 0) {
              expect(keys[0][0]).toBeLessThan(0.05);
              expect(bass[0][0]).toBeLessThan(0.05);
              expect(midiPc(bass[0][3])).toBe(pcOf(chord.bass ?? chord.root));
            }
            for (const [offset, , gate] of [...keys, ...bass, ...picks]) {
              expect(offset >= 0 && offset < 1).toBe(true);
              expect(gate).toBeGreaterThan(0);
              expect(offset + gate).toBeLessThanOrEqual(left);
            }
            for (const [, , , midi] of bass) expect(allowed).toContain(midiPc(midi));
          }
        }
      });
    }
  });

  it('uses the window length for dreamPop fifths and defaults it to beatsPerChord', () => {
    const end = { beatsIntoChord: 1, beatsLeft: 1 };
    const play = (window: ChordWindow) => backingBeat(3, 4, 'dreamPop', chart[0], chart[1], false, window);
    expect(play({ ...end, chordBeats: 2 }).bass).toEqual([]);
    expect(play(end).bass).toHaveLength(1);
  });

  it('treats a zero remaining count as the last beat', () => {
    const args = [6, 4, 'dreamPop', chart[0], chart[1], false] as const;
    expect(backingBeat(...args, { beatsIntoChord: 0, beatsLeft: 0 }))
      .toEqual(backingBeat(...args, { beatsIntoChord: 0, beatsLeft: 1 }));
  });

  it('keeps explicit uniform dreamPop windows identical to positional calls', () => {
    for (let bpc = 1; bpc <= 16; bpc++) {
      for (let beat = 0; beat < 32; beat++) {
        const window = { beatsIntoChord: beat % bpc, beatsLeft: bpc - beat % bpc, chordBeats: bpc };
        for (const entering of [false, true]) {
          const args = [beat, bpc, 'dreamPop', chart[0], chart[1], entering] as const;
          expect(backingBeat(...args, window)).toEqual(backingBeat(...args));
        }
      }
    }
  });
});

describe('four-bar comping', () => {
  // Hold pitch and harmony constant so a transposition can't count as variation.
  const phrase = (groove: Groove) => Array.from({ length: 16 }, (_, beat) =>
    backingBeat(beat, 16, groove, chart[0], chart[0]));

  it.each(['jazzHop', 'disco'] as const)('%s varies the keys and bass rhythms across all four bars', (groove) => {
    const rhythm = (style: Groove, part: 'keys' | 'bass') => {
      const beats = phrase(style);
      return [0, 4, 8, 12].map((start) => beats.slice(start, start + 4)
        .flatMap((beat, q) => beat[part].map(([offset]) => q * 4 + Math.round(offset * 4))));
    };
    for (const part of ['keys', 'bass'] as const) {
      const bars = rhythm(groove, part);
      const dreamPop = rhythm('dreamPop', part);
      expect(new Set(bars.map((bar) => bar.join(','))).size).toBe(4);
      for (const bar of bars) expect(dreamPop).not.toContainEqual(bar);
    }
  });

  it.each(['jazzHop', 'disco'] as const)('%s uses thirds and sevenths and approaches the next written bass', (groove) => {
    const pcs = phrase(groove).flatMap(({ bass }) => bass.map(([, , , midi]) => midiPc(midi)));
    expect(pcs).toEqual(expect.arrayContaining([pcOf(n('F')), pcOf(n('C'))])); // Dm7
    const next = parseChordSymbol('D/F#')!;
    const { bass } = backingBeat(3, 4, groove, chart[0], next);
    expect(bass.at(-1)![3]).toBe(41); // F2 leads up to F#2
  });

  it('swings the hats, lays the snare back and leaves space in the third jazzHop bar', () => {
    const beats = phrase('jazzHop');
    beats.forEach(({ drums }, i) => {
      expect(drums.some(([t, , d]) => (d === 'hat' || d === 'open') && t > 0.55 && t < 0.6)).toBe(true);
      if (i % 2) expect(drums.some(([t, , d]) => d === 'snare' && t >= 0.03 && t <= 0.038)).toBe(true);
    });
    expect(beats[5].picks.length).toBeGreaterThan(0);
    expect(beats[8].keys).toEqual([]);
    expect(beats[9].drums.some(([, , d]) => d === 'rim')).toBe(true);
    expect(beats[15].drums.some(([t, level, d]) => d === 'snare' && t > 0.75 && level < 0.4)).toBe(true);
  });

  it('answers held jazzHop chords on beat two without doubling a written hit', () => {
    const play = (beat: number, window?: ChordWindow) =>
      backingBeat(beat, 8, 'jazzHop', chart[0], chart[1], false, window);
    expect(play(4).keys).toEqual([]);
    const answer = play(5).keys;
    expect(answer).toHaveLength(1);
    const [[offset, level, gate]] = answer;
    expect(offset).toBeGreaterThan(0);
    expect(offset + gate).toBeLessThan(play(5).picks[0][0]);
    expect(level).toBeGreaterThanOrEqual(0.5);
    expect(level).toBeLessThanOrEqual(0.56);
    expect(play(13).keys).toEqual(answer);
    const { window } = chordAtBeat(9, 4, 4, [3, 1, 6, 2]);
    expect(play(9, window).keys).toEqual(answer);
    expect(play(5, { beatsIntoChord: 1, beatsLeft: 3 }).keys).toEqual([]);
    expect(play(5, { beatsIntoChord: 0, beatsLeft: 2 }).keys).toHaveLength(1);
    expect(play(17, { beatsIntoChord: 3, beatsLeft: 3 }).keys).toEqual([[0.58, 0.57, 0.44]]);
  });

  it('lets the top voice answer softly on the last jazzHop 4& before the loop', () => {
    const { picks } = phrase('jazzHop')[15];
    expect(picks).toHaveLength(1);
    const [[offset, level, gate, voice]] = picks;
    expect(voice).toBe(0);
    expect(offset).toBeGreaterThan(0.55);
    expect(offset).toBeLessThan(0.6);
    expect(level).toBeLessThan(0.5);
    expect(offset + gate).toBeLessThan(1);
  });

  it('locks disco sixteenths to the kick and lifts into the turnaround', () => {
    const beats = phrase('disco');
    const openBeats = [1, 3, 4, 6, 9, 11, 13, 14];
    beats.forEach(({ drums }, i) => {
      expect(drums.some(([t, , d]) => d === 'kick' && t === 0)).toBe(true);
      if (i % 2) expect(drums.some(([t, , d]) => d === 'snare' && t < 0.03)).toBe(true);
      expect(drums.filter(([, , d]) => d === 'hat' || d === 'open').map(([t, , d]) => [t, d]))
        .toEqual([[0, 'hat'], [0.25, 'hat'], [0.5, openBeats.includes(i) ? 'open' : 'hat'], [0.75, 'hat']]);
    });
    expect(beats[14].drums.filter(([, , d]) => d === 'kick')).toHaveLength(2);
    expect(beats[0].bass[1][3] - beats[0].bass[0][3]).toBe(12);
    expect(beats.flatMap(({ keys }) => keys.map(([t]) => t))).toEqual(expect.arrayContaining([0.25, 0.5, 0.75]));
  });
});

describe('electric piano articulation', () => {
  it('shortens the disco chops while keeping the full downbeat envelope', () => {
    for (let beat = 0; beat < 16; beat++) {
      const { keys } = backingBeat(beat, 4, 'disco', chart[0], chart[1]);
      for (const [offset, velocity, length] of keys) {
        const anchor = offset < 0.05;
        expect(epArticulation('disco', length, velocity)).toEqual({
          reedDecay: anchor ? 1.55 : 0.42, tineDecay: anchor ? 0.23 : 0.14, tineRatio: 0.51,
        });
      }
    }
  });

  it('brightens the jazzHop tine with velocity without shortening the reed', () => {
    const soft = epArticulation('jazzHop', 0.2, 0.53);
    const medium = epArticulation('jazzHop', 0.2, 0.7);
    const accent = epArticulation('jazzHop', 0.2, 0.91);
    expect(soft.reedDecay).toBe(1.55);
    expect(soft.tineDecay).toBe(0.23);
    expect(soft.tineRatio).toBeLessThan(medium.tineRatio);
    expect(medium.tineRatio).toBeLessThan(accent.tineRatio);
    expect(soft.tineRatio).toBeLessThan(0.4);
    expect(accent.tineRatio).toBeGreaterThan(0.4);
  });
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
