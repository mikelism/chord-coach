import { describe, expect, it } from 'vitest';
import {
  n,
  noteName,
  parseNote,
  pcOf,
  transpose,
  iv,
  intervalBetween,
  midiName,
  prettify,
  pcSet,
  spellPc,
} from './notes';
import { chordToneNames, chordSymbol, parseChordSymbol, chordPcs, essentialDegrees, conventionalRoot, type Chord } from './chords';
import {
  scaleNotes,
  keySignature,
  keySignatureNotes,
  relativeKey,
  moveOnCircle,
  spellInKey,
  identifyScale,
  keyName,
  type Key,
} from './scales';
import { diatonicChords, borrowedSources, suggestScale, diatonicChord } from './diatonic';
import { parseRoman, romanToChord, parseProgression, withSeventh, formatRoman, chordToRoman } from './roman';
import {
  checkVoicing,
  generateVoicing,
  voicingNotes,
  voiceLeadingDistance,
  smoothestVoicing,
  isVoicingAvailable,
  checkChordTones,
  dropTwo,
  voiceLeadProgression,
  voicingCandidates,
  closestCandidate,
} from './voicings';
import { recognizeChords, recognizeSymbol } from './recognize';
import { mixInBorrowed, progressionChords, DEGREE_PRESETS, BORROWED_PRESETS } from './progressions';
import { noteNames } from './testUtils';

const C: Key = { tonic: n('C'), mode: 'major' };
const chord = (s: string): Chord => {
  const c = parseChordSymbol(s);
  if (!c) throw new Error(`bad chord ${s}`);
  return c;
};
// MIDI helpers: C4 = 60
const M = { C3: 48, D3: 50, C4: 60, D4: 62, E4: 64, F4: 65, G4: 67, A4: 69, B4: 71, C5: 72, D5: 74, E5: 76 };

describe('notes', () => {
  it('parses and names notes with accidentals', () => {
    expect(noteName(n('Bb'))).toBe('Bb');
    expect(noteName(n('f#'))).toBe('F#');
    expect(noteName(n('E\u266D'))).toBe('Eb');
    expect(parseNote('H')).toBeNull();
    expect(parseNote('Cbb')).toEqual({ letter: 0, acc: -2 });
    expect(pcOf(n('Cb'))).toBe(11);
    expect(pcOf(n('B#'))).toBe(0);
  });

  it('transposes with correct letter names', () => {
    expect(noteName(transpose(n('C'), iv('b3')))).toBe('Eb');
    expect(noteName(transpose(n('A'), iv('b3')))).toBe('C');
    expect(noteName(transpose(n('F#'), iv('3')))).toBe('A#');
    expect(noteName(transpose(n('Gb'), iv('b7')))).toBe('Fb');
    expect(noteName(transpose(n('C'), iv('bb7')))).toBe('Bbb');
    expect(noteName(transpose(n('D'), iv('9')))).toBe('E');
    expect(noteName(transpose(n('G'), iv('#9')))).toBe('A#');
    expect(noteName(transpose(n('G'), iv('b13')))).toBe('Eb');
  });

  it('parses interval names', () => {
    expect(iv('1')).toEqual({ steps: 0, semis: 0 });
    expect(iv('b3')).toEqual({ steps: 2, semis: 3 });
    expect(iv('#11')).toEqual({ steps: 10, semis: 18 });
    expect(iv('13')).toEqual({ steps: 12, semis: 21 });
    expect(() => iv('x')).toThrow();
  });

  it('measures intervals between spelled notes', () => {
    expect(intervalBetween(n('C'), n('Eb'))).toEqual({ steps: 2, semis: 3 });
    expect(intervalBetween(n('C'), n('D#'))).toEqual({ steps: 1, semis: 3 });
    expect(intervalBetween(n('B'), n('D'))).toEqual({ steps: 2, semis: 3 });
  });

  it('names MIDI notes and pitch-class sets', () => {
    expect(midiName(60)).toBe('C4');
    expect(midiName(61, 'flats')).toBe('Db4');
    expect(midiName(61, 'sharps')).toBe('C#4');
    expect(pcSet([60, 64, 72, 67])).toEqual([0, 4, 7]);
    expect(noteName(spellPc(10))).toBe('Bb');
  });

  it('prettifies accidentals for display', () => {
    expect(prettify('Bbmaj7')).toBe('B\u266Dmaj7');
    expect(prettify('F#m7b5')).toBe('F\u266Fm7\u266D5');
    expect(prettify('bVII')).toBe('\u266DVII');
  });
});

describe('chords', () => {
  it('spells chords with correct enharmonics', () => {
    expect(chordToneNames(chord('Dm7'))).toEqual(['D', 'F', 'A', 'C']);
    expect(chordToneNames(chord('Bbmaj7'))).toEqual(['Bb', 'D', 'F', 'A']);
    expect(chordToneNames(chord('F#m7b5'))).toEqual(['F#', 'A', 'C', 'E']);
    expect(chordToneNames(chord('Bdim7'))).toEqual(['B', 'D', 'F', 'Ab']);
    expect(chordToneNames(chord('Db7'))).toEqual(['Db', 'F', 'Ab', 'Cb']);
    expect(chordToneNames(chord('C6/9'))).toEqual(['C', 'E', 'G', 'A', 'D']);
    expect(chordToneNames(chord('G7alt'))).toEqual(['G', 'B', 'F', 'A#', 'Eb']);
    expect(chordToneNames(chord('Ebm6'))).toEqual(['Eb', 'Gb', 'Bb', 'C']);
  });

  it('parses chord symbol aliases and slash chords', () => {
    expect(parseChordSymbol('C\u03947')?.quality).toBe('maj7');
    expect(parseChordSymbol('D-7')?.quality).toBe('m7');
    expect(parseChordSymbol('B\u00F87')?.quality).toBe('m7b5');
    expect(parseChordSymbol('C\u00B07')?.quality).toBe('dim7');
    expect(parseChordSymbol('C69')?.quality).toBe('69');
    const slash = parseChordSymbol('C/E');
    expect(slash && chordSymbol(slash)).toBe('C/E');
    expect(parseChordSymbol('Xm7')).toBeNull();
    expect(parseChordSymbol('Cblah')).toBeNull();
  });

  it('formats symbols', () => {
    expect(chordSymbol(chord('Ebmaj7'))).toBe('Ebmaj7');
    expect(chordSymbol(chord('C6/9'))).toBe('C6/9');
    expect(chordSymbol(chord('Am'))).toBe('Am');
  });

  it('spells drill roots conventionally', () => {
    expect(noteName(conventionalRoot(1, '7'))).toBe('Db');
    expect(noteName(conventionalRoot(1, 'm7'))).toBe('C#');
    expect(noteName(conventionalRoot(6, 'maj7'))).toBe('Gb');
    expect(noteName(conventionalRoot(6, 'm7b5'))).toBe('F#');
    expect(noteName(conventionalRoot(10, 'm7'))).toBe('Bb');
  });

  it('knows essential degrees', () => {
    expect(essentialDegrees('maj')).toEqual(['1', '3', '5']);
    expect(essentialDegrees('m7')).toEqual(['b3', 'b7']);
    expect(essentialDegrees('m7b5')).toEqual(['b3', 'b5', 'b7']);
    expect(chordPcs(chord('C7'))).toEqual([0, 4, 7, 10]);
  });
});

describe('scales and keys', () => {
  it('builds modes with correct spelling', () => {
    expect(noteNames(scaleNotes(n('D'), 'dorian'))).toEqual(['D', 'E', 'F', 'G', 'A', 'B', 'C']);
    expect(noteNames(scaleNotes(n('F#'), 'ionian'))).toEqual(['F#', 'G#', 'A#', 'B', 'C#', 'D#', 'E#']);
    expect(noteNames(scaleNotes(n('Gb'), 'ionian'))).toEqual(['Gb', 'Ab', 'Bb', 'Cb', 'Db', 'Eb', 'F']);
    expect(noteNames(scaleNotes(n('G'), 'altered'))).toEqual(['G', 'Ab', 'A#', 'B', 'C#', 'Eb', 'F']);
    expect(scaleNotes(n('C'), 'dimHalfWhole')).toHaveLength(8);
  });

  it('computes key signatures', () => {
    expect(keySignature(C)).toBe(0);
    expect(keySignature({ tonic: n('Eb'), mode: 'major' })).toBe(-3);
    expect(keySignature({ tonic: n('E'), mode: 'minor' })).toBe(1);
    expect(keySignature({ tonic: n('C#'), mode: 'major' })).toBe(7);
    expect(keySignatureNotes({ tonic: n('A'), mode: 'major' })).toEqual(['F#', 'C#', 'G#']);
    expect(keySignatureNotes({ tonic: n('G'), mode: 'minor' })).toEqual(['Bb', 'Eb']);
  });

  it('finds relative keys and walks the circle', () => {
    expect(keyName(relativeKey(C))).toBe('Am');
    expect(keyName(relativeKey({ tonic: n('C'), mode: 'minor' }))).toBe('Eb');
    expect(keyName(moveOnCircle(C, -1))).toBe('F');
    expect(keyName(moveOnCircle(C, -2))).toBe('Bb');
    expect(keyName(moveOnCircle(C, 1))).toBe('G');
    expect(keyName(moveOnCircle({ tonic: n('F'), mode: 'major' }, 1))).toBe('C');
  });

  it('spells chromatic notes according to the key', () => {
    expect(noteName(spellInKey(10, { tonic: n('F'), mode: 'major' }))).toBe('Bb');
    expect(noteName(spellInKey(6, { tonic: n('D'), mode: 'major' }))).toBe('F#');
    expect(noteName(spellInKey(1, { tonic: n('Ab'), mode: 'major' }))).toBe('Db');
    expect(noteName(spellInKey(1, { tonic: n('A'), mode: 'major' }))).toBe('C#');
    expect(noteName(spellInKey(3, { tonic: n('E'), mode: 'major' }))).toBe('D#');
    expect(noteName(spellInKey(3, { tonic: n('Bb'), mode: 'major' }))).toBe('Eb');
  });

  it('identifies scales by pattern', () => {
    expect(identifyScale([0, 2, 3, 5, 7, 9, 10])).toBe('dorian');
    expect(identifyScale([0, 2, 4, 6, 7, 9, 10])).toBe('lydianDominant');
    expect(identifyScale([0, 1, 2])).toBeNull();
  });
});

describe('diatonic harmony', () => {
  it('builds diatonic triads and sevenths', () => {
    expect(diatonicChords(C, false).map(chordSymbol)).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']);
    expect(diatonicChords(C, true).map(chordSymbol)).toEqual(['Cmaj7', 'Dm7', 'Em7', 'Fmaj7', 'G7', 'Am7', 'Bm7b5']);
    expect(diatonicChords({ tonic: n('Bb'), mode: 'major' }, true).map(chordSymbol)).toEqual([
      'Bbmaj7', 'Cm7', 'Dm7', 'Ebmaj7', 'F7', 'Gm7', 'Am7b5',
    ]);
    expect(diatonicChords({ tonic: n('C'), mode: 'minor' }, false).map(chordSymbol)).toEqual([
      'Cm', 'Ddim', 'Eb', 'Fm', 'Gm', 'Ab', 'Bb',
    ]);
  });

  it('builds harmonic minor chords', () => {
    expect(chordSymbol(diatonicChord(n('A'), 'harmonicMinor', 4, true)!)).toBe('E7');
    expect(chordSymbol(diatonicChord(n('A'), 'harmonicMinor', 6, true)!)).toBe('G#dim7');
  });

  it('labels borrowed chords with their source modes', () => {
    const tonic = n('C');
    expect(borrowedSources(chord('Fm'), tonic)).toContain('aeolian');
    expect(borrowedSources(chord('Ab'), tonic)[0]).toBe('aeolian');
    expect(borrowedSources(chord('Bb'), tonic)).toEqual(expect.arrayContaining(['aeolian', 'mixolydian', 'dorian']));
    expect(borrowedSources(chord('Gm'), tonic)[0]).toBe('aeolian');
    expect(borrowedSources(chord('Gm'), tonic)).toContain('mixolydian');
    expect(borrowedSources(chord('Ddim'), tonic)[0]).toBe('aeolian');
    expect(borrowedSources(chord('Db'), tonic)).toEqual(['phrygian', 'locrian']);
    expect(borrowedSources(chord('Dm7'), tonic)).toEqual([]);
    expect(borrowedSources(chord('F#dim'), tonic)).toEqual(['lydian']);
    expect(borrowedSources(chord('C#dim'), tonic)).toEqual([]);
  });

  it('suggests chord scales from the parent key', () => {
    const tonic = n('C');
    const name = (s: string) => {
      const r = suggestScale(chord(s), tonic);
      return `${noteName(r.root)} ${r.scale}`;
    };
    expect(name('Dm7')).toBe('D dorian');
    expect(name('Em7')).toBe('E phrygian');
    expect(name('Fmaj7')).toBe('F lydian');
    expect(name('G7')).toBe('G mixolydian');
    expect(name('Am7')).toBe('A aeolian');
    expect(name('Bm7b5')).toBe('B locrian');
    expect(name('Abmaj7')).toBe('Ab lydian');
    expect(name('Fm7')).toBe('F dorian');
    expect(name('G7alt')).toBe('G altered');
    expect(name('C#dim7')).toBe('C# dimWholeHalf');
  });
});

describe('roman numerals', () => {
  it('parses numerals and qualities', () => {
    expect(parseRoman('ii7')).toMatchObject({ degree: 1, acc: 0, quality: 'm7' });
    expect(parseRoman('V7')).toMatchObject({ degree: 4, quality: '7' });
    expect(parseRoman('Imaj7')).toMatchObject({ degree: 0, quality: 'maj7' });
    expect(parseRoman('bVI')).toMatchObject({ degree: 5, acc: -1, quality: 'maj' });
    expect(parseRoman('\u266DVII7')).toMatchObject({ degree: 6, acc: -1, quality: '7' });
    expect(parseRoman('ii\u00B0')).toMatchObject({ degree: 1, quality: 'dim' });
    expect(parseRoman('ii\u00F87')).toMatchObject({ degree: 1, quality: 'm7b5' });
    expect(parseRoman('vii\u00B07')).toMatchObject({ degree: 6, quality: 'dim7' });
    expect(parseRoman('iii')).toMatchObject({ degree: 2, quality: 'min' });
    expect(parseRoman('iv')).toMatchObject({ degree: 3, quality: 'min' });
    expect(parseRoman('I6/9')).toMatchObject({ degree: 0, quality: '69' });
    expect(parseRoman('IIm7')).toMatchObject({ degree: 1, quality: 'm7' });
    expect(parseRoman('X')).toBeNull();
    expect(parseRoman('V7blah')).toBeNull();
  });

  it('resolves numerals in a key with correct spelling', () => {
    const sym = (r: string, tonic: string) => chordSymbol(romanToChord(parseRoman(r)!, n(tonic)));
    expect(sym('ii7', 'C')).toBe('Dm7');
    expect(sym('V7', 'Bb')).toBe('F7');
    expect(sym('IV', 'Db')).toBe('Gb');
    expect(sym('bVI', 'C')).toBe('Ab');
    expect(sym('bVII', 'E')).toBe('D');
    expect(sym('bIII', 'A')).toBe('C');
    expect(sym('iv', 'Eb')).toBe('Abm');
    expect(sym('vii\u00F87', 'F#')).toBe('E#m7b5');
    expect(sym('V7/V', 'C')).toBe('D7');
    expect(sym('V7/ii', 'F')).toBe('D7');
  });

  it('parses whole progressions with mixed separators', () => {
    const p = parseProgression('I \u2013 vi - IV, V | ii7');
    expect(p.errors).toEqual([]);
    expect(p.chords.map((c) => c.degree)).toEqual([0, 5, 3, 4, 1]);
    expect(parseProgression('I foo V').errors).toEqual(['foo']);
  });

  it('adds diatonic sevenths to triads', () => {
    const q = (r: string) => withSeventh(parseRoman(r)!).quality;
    expect(q('I')).toBe('maj7');
    expect(q('IV')).toBe('maj7');
    expect(q('V')).toBe('7');
    expect(q('vi')).toBe('m7');
    expect(q('vii\u00B0')).toBe('m7b5');
    expect(q('bVI')).toBe('maj7');
    expect(q('bVII')).toBe('7');
    expect(q('V7')).toBe('7');
  });

  it('formats numerals and analyses chords back to numerals', () => {
    expect(formatRoman(parseRoman('bVImaj7')!)).toBe('\u266DVImaj7');
    expect(formatRoman(parseRoman('ii7')!)).toBe('ii7');
    expect(formatRoman(parseRoman('ii\u00F8')!)).toBe('ii\u00F87');
    expect(formatRoman(parseRoman('V7/V')!)).toBe('V7/V');
    expect(chordToRoman(chord('Abmaj7'), n('C')).text).toBe('\u266DVImaj7');
    expect(chordToRoman(chord('Fm'), n('C')).text).toBe('iv');
  });
});

describe('voicings', () => {
  const Dm7 = chord('Dm7');

  it('spells voicing templates', () => {
    expect(noteNames(voicingNotes(Dm7, 'rootlessA'))).toEqual(['F', 'A', 'C', 'E']);
    expect(noteNames(voicingNotes(Dm7, 'rootlessB'))).toEqual(['C', 'E', 'F', 'A']);
    expect(noteNames(voicingNotes(chord('G7'), 'rootlessA'))).toEqual(['B', 'E', 'F', 'A']);
    expect(noteNames(voicingNotes(chord('G7alt'), 'rootlessA'))).toEqual(['B', 'Eb', 'F', 'A#']);
    expect(noteNames(voicingNotes(Dm7, 'shell'))).toEqual(['D', 'F', 'C']);
  });

  it('knows which voicings exist per quality', () => {
    expect(isVoicingAvailable('maj7', 'drop2')).toBe(true);
    expect(isVoicingAvailable('69', 'drop2')).toBe(false);
    expect(isVoicingAvailable('7alt', 'close')).toBe(false);
    expect(isVoicingAvailable('7alt', 'rootlessB')).toBe(true);
  });

  it('accepts rootless A in any octave but checks the order', () => {
    expect(checkVoicing(Dm7, 'rootlessA', [M.F4, M.A4, M.C5, M.E5]).complete).toBe(true);
    expect(checkVoicing(Dm7, 'rootlessA', [M.F4 - 12, M.A4 - 12, M.C5 - 12, M.E5 - 12]).complete).toBe(true);
    const wrongOrder = checkVoicing(Dm7, 'rootlessA', [M.C4, M.E4, M.F4, M.A4]);
    expect(wrongOrder.complete).toBe(false);
    expect(wrongOrder.issue).toBe('order');
    expect(checkVoicing(Dm7, 'rootlessB', [M.C4, M.E4, M.F4, M.A4]).complete).toBe(true);
  });

  it('flags wrong and missing notes immediately', () => {
    const r = checkVoicing(Dm7, 'rootlessA', [M.F4, M.A4, M.B4]);
    expect(r.issue).toBe('wrong-notes');
    expect(r.wrong).toEqual([M.B4]);
    expect(r.missingPcs.sort()).toEqual([0, 4]);
    const partial = checkVoicing(Dm7, 'rootlessA', [M.F4, M.A4]);
    expect(partial.issue).toBe('missing');
    expect(partial.wrong).toEqual([]);
    expect(checkVoicing(Dm7, 'rootlessA', []).issue).toBe('empty');
  });

  it('checks shells: root in the bass, 3 and 7 in either order', () => {
    expect(checkVoicing(Dm7, 'shell', [M.D3, M.F4, M.C5]).complete).toBe(true);
    expect(checkVoicing(Dm7, 'shell', [M.D3, M.C4, M.F4]).complete).toBe(true);
    expect(checkVoicing(Dm7, 'shell', [M.F4 - 12, M.D4, M.C5]).issue).toBe('order');
    expect(checkVoicing(Dm7, 'shell', [M.D3, M.F4, M.A4, M.C5]).issue).toBe('wrong-notes');
  });

  it('checks close position in any inversion', () => {
    const Cmaj7 = chord('Cmaj7');
    expect(checkVoicing(Cmaj7, 'close', [60, 64, 67, 71]).complete).toBe(true);
    expect(checkVoicing(Cmaj7, 'close', [64, 67, 71, 72]).complete).toBe(true);
    expect(checkVoicing(Cmaj7, 'close', [60, 67, 71, 76]).issue).toBe('spread');
    expect(checkVoicing(Cmaj7, 'close', [60, 64, 67, 71, 72]).issue).toBe('too-many');
  });

  it('checks drop-2 in any inversion', () => {
    const Cmaj7 = chord('Cmaj7');
    // close C E G B -> drop the G: G3 C4 E4 B4
    expect(dropTwo([60, 64, 67, 71])).toEqual([55, 60, 64, 71]);
    expect(checkVoicing(Cmaj7, 'drop2', [55, 60, 64, 71]).complete).toBe(true);
    // close E G B C -> drop B: B3 E4 G4 C5
    expect(checkVoicing(Cmaj7, 'drop2', [59, 64, 67, 72]).complete).toBe(true);
    expect(checkVoicing(Cmaj7, 'drop2', [60, 64, 67, 71]).issue).toBe('not-drop2');
    // drop-3 is not drop-2
    expect(checkVoicing(Cmaj7, 'drop2', [52, 60, 67, 71]).issue).toBe('not-drop2');
  });

  it('generates voicings that pass their own check', () => {
    for (const s of ['Cmaj7', 'Dm7', 'G7', 'Bm7b5', 'C#dim7', 'F6/9', 'E7alt', 'Abmaj7']) {
      const c = chord(s);
      for (const t of ['close', 'drop2', 'shell', 'rootlessA', 'rootlessB'] as const) {
        if (!isVoicingAvailable(c.quality, t)) continue;
        const notes = generateVoicing(c, t, 60);
        expect(notes.length, `${s} ${t}`).toBeGreaterThan(2);
        expect(checkVoicing(c, t, notes).complete, `${s} ${t} ${notes}`).toBe(true);
      }
    }
  });

  it('places the reference voicing where the player is', () => {
    // F4 A4 held for Dm7 rootless A: reference should be F4 A4 C5 E5
    expect(closestCandidate(Dm7, 'rootlessA', [65, 69])).toEqual([65, 69, 72, 76]);
    expect(closestCandidate(Dm7, 'rootlessA', [53, 57])).toEqual([53, 57, 60, 64]);
    expect(closestCandidate(Dm7, 'rootlessA', []).length).toBe(4);
  });

  it('lists candidates in range', () => {
    const cands = voicingCandidates(Dm7, 'close', [48, 72]);
    expect(cands.length).toBeGreaterThan(4);
    for (const c of cands) expect(c.notes[0]).toBeGreaterThanOrEqual(48);
  });

  it('measures voice-leading distance', () => {
    // Dm7 (F A C E) -> G7 (F A B E): only C -> B moves
    expect(voiceLeadingDistance([65, 69, 72, 76], [65, 69, 71, 76])).toBe(1);
    expect(voiceLeadingDistance([60, 64, 67], [60, 64, 67])).toBe(0);
    expect(voiceLeadingDistance([60, 64, 67], [62, 65, 69, 72])).toBe(2 + 1 + 2 + 5);
    expect(voiceLeadingDistance([], [60])).toBe(0);
  });

  it('suggests the smoothest next voicing', () => {
    const prev = [65, 69, 72, 76]; // Dm7 rootless A
    const best = smoothestVoicing(prev, chord('G7'), ['rootlessA', 'rootlessB'], 4)!;
    expect(best.distance).toBe(1);
    expect(best.type).toBe('rootlessB');
  });

  it('checks loose chord tones for progressions', () => {
    expect(checkChordTones(chord('G7'), [53, 59]).complete).toBe(true); // F + B
    expect(checkChordTones(chord('G7'), [53, 59, 64]).complete).toBe(true); // + 13
    expect(checkChordTones(chord('G7'), [53, 60]).complete).toBe(false); // C is not allowed
    expect(checkChordTones(chord('C'), [60, 64]).missingPcs).toEqual([7]);
  });

  it('voice-leads a whole progression smoothly', () => {
    const chords = progressionChords(parseProgression('ii7 V7 Imaj7').chords, n('C'), false);
    const v = voiceLeadProgression(chords);
    expect(v).toHaveLength(3);
    const total = voiceLeadingDistance(v[0], v[1]) + voiceLeadingDistance(v[1], v[2]);
    expect(total).toBeLessThanOrEqual(6);
  });
});

describe('chord recognition', () => {
  it('recognises root-position and inverted chords', () => {
    expect(recognizeSymbol([60, 64, 67])).toBe('C');
    expect(recognizeSymbol([64, 67, 72])).toBe('C/E');
    expect(recognizeSymbol([62, 65, 69, 72])).toBe('Dm7');
    expect(recognizeSymbol([55, 59, 62, 65])).toBe('G7');
    expect(recognizeSymbol([59, 62, 65, 69])).toBe('Bm7b5');
    expect(recognizeSymbol([60, 64, 67, 69])).toBe('C6');
    expect(recognizeSymbol([57, 60, 64, 67])).toBe('Am7');
  });

  it('recognises shells and rootless voicings as candidates', () => {
    const shell = recognizeChords([50, 65, 72]); // D F C
    expect(shell[0].quality).toBe('m7');
    expect(shell[0].rootPc).toBe(2);
    const rootless = recognizeChords([65, 69, 72, 76]); // F A C E
    expect(rootless.some((c) => c.rootPc === 2 && c.quality === 'm9')).toBe(true);
  });

  it('returns nothing for single notes', () => {
    expect(recognizeChords([60])).toEqual([]);
    expect(recognizeSymbol([])).toBeNull();
  });
});

describe('progressions', () => {
  it('parses every preset', () => {
    for (const p of [...DEGREE_PRESETS, ...BORROWED_PRESETS]) {
      expect(parseProgression(p.numerals).errors, p.id).toEqual([]);
    }
  });

  it('resolves presets in a key', () => {
    const ch = progressionChords(parseProgression('ii\u00F87 V7 i6').chords, n('C'), false);
    expect(ch.map(chordSymbol)).toEqual(['Dm7b5', 'G7', 'Cm6']);
    const pop = progressionChords(parseProgression('I vi IV V').chords, n('Eb'), true);
    expect(pop.map(chordSymbol)).toEqual(['Ebmaj7', 'Cm7', 'Abmaj7', 'Bb7']);
  });

  it('mixes in borrowed chords deterministically', () => {
    const base = parseProgression('I vi IV V').chords;
    let i = 0;
    const seq = [0.6, 0.1, 0.9, 0.9, 0.9];
    const rnd = () => seq[i++ % seq.length];
    const mixed = mixInBorrowed(base, ['iv', 'bVI'], 0.5, rnd);
    const syms = progressionChords(mixed, n('C'), false).map(chordSymbol);
    expect(syms[0]).toBe('C');
    expect(syms).toContain('Fm');
    expect(syms.length).toBe(4);
  });

  it('leaves progressions without replaceable chords alone', () => {
    const base = parseProgression('I I').chords;
    expect(mixInBorrowed(base, ['iv'])).toBe(base);
  });
});
