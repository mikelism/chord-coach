/**
 * Notes, pitch classes and intervals.
 *
 * A note is spelled as a letter (0..6 = C D E F G A B) plus an accidental
 * offset (-2..+2), so enharmonics (F# vs Gb) stay distinct. Intervals carry a
 * generic size in letter steps (a third = 2 steps) and an exact size in
 * semitones, which lets transposition pick the correct letter every time.
 */

export type PitchClass = number;

export interface SpelledNote {
  /** 0..6 for C D E F G A B */
  letter: number;
  /** accidental offset: -2 = double flat, -1 = flat, 0 = natural, 1 = sharp, 2 = double sharp */
  acc: number;
}

export interface Interval {
  /** generic size in letter steps (unison = 0, third = 2, ninth = 8) */
  steps: number;
  /** exact size in semitones */
  semis: number;
}

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
export const LETTER_PC = [0, 2, 4, 5, 7, 9, 11] as const;

export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function pcOf(note: SpelledNote): PitchClass {
  return mod(LETTER_PC[note.letter] + note.acc, 12);
}

export function accidentalString(acc: number): string {
  if (acc > 0) return '#'.repeat(acc);
  if (acc < 0) return 'b'.repeat(-acc);
  return '';
}

/** ASCII name, e.g. "Bb", "F#", "Ebb". */
export function noteName(note: SpelledNote): string {
  return LETTERS[note.letter] + accidentalString(note.acc);
}

/** Display name with real accidental glyphs, e.g. "B♭", "F♯", "E𝄫". */
export function prettyNote(note: SpelledNote): string {
  return LETTERS[note.letter] + prettyAccidental(note.acc);
}

export function prettyAccidental(acc: number): string {
  switch (acc) {
    case -2:
      return '\u{1D12B}';
    case -1:
      return '\u266D';
    case 1:
      return '\u266F';
    case 2:
      return '\u{1D12A}';
    default:
      return acc > 0 ? '\u266F'.repeat(acc) : '\u266D'.repeat(-acc);
  }
}

/** Replace ASCII accidentals in a chord or note string with glyphs ("Bbmaj7" -> "B♭maj7"). */
export function prettify(text: string): string {
  return text
    .replace(/([A-G])bb/g, '$1\u{1D12B}')
    .replace(/([A-G])##/g, '$1\u{1D12A}')
    .replace(/([A-G])b/g, '$1\u266D')
    .replace(/([A-G])#/g, '$1\u266F')
    .replace(/(^|[^A-Za-z])b(\d)/g, '$1\u266D$2')
    .replace(/(^|[^A-Za-z])#(\d)/g, '$1\u266F$2')
    .replace(/^b(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)/, '\u266D$1')
    .replace(/^#(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)/, '\u266F$1');
}

const NOTE_RE = /^([A-Ga-g])(bb|##|x|b|#|\u266D\u266D|\u266F\u266F|\u266D|\u266F|\u{1D12B}|\u{1D12A})?/u;

function accFromString(s: string | undefined): number {
  switch (s) {
    case undefined:
    case '':
      return 0;
    case 'b':
    case '\u266D':
      return -1;
    case 'bb':
    case '\u266D\u266D':
    case '\u{1D12B}':
      return -2;
    case '#':
    case '\u266F':
      return 1;
    case '##':
    case 'x':
    case '\u266F\u266F':
    case '\u{1D12A}':
      return 2;
    default:
      return 0;
  }
}

/** Parse the note at the start of a string. Returns the note and how many characters it used. */
export function parseNotePrefix(text: string): { note: SpelledNote; length: number } | null {
  const m = NOTE_RE.exec(text);
  if (!m) return null;
  const letter = LETTERS.indexOf(m[1].toUpperCase() as (typeof LETTERS)[number]);
  return { note: { letter, acc: accFromString(m[2]) }, length: m[0].length };
}

/** Parse a whole note name such as "Bb", "F#", "c", "E♭". */
export function parseNote(text: string): SpelledNote | null {
  const trimmed = text.trim();
  const r = parseNotePrefix(trimmed);
  if (!r || r.length !== trimmed.length) return null;
  return r.note;
}

/** Note from a name, throwing on invalid input (handy for constants and tests). */
export function n(text: string): SpelledNote {
  const note = parseNote(text);
  if (!note) throw new Error(`Invalid note name: ${text}`);
  return note;
}

export function sameNote(a: SpelledNote, b: SpelledNote): boolean {
  return a.letter === b.letter && a.acc === b.acc;
}

export function transpose(note: SpelledNote, interval: Interval): SpelledNote {
  const letter = mod(note.letter + interval.steps, 7);
  const target = pcOf(note) + interval.semis;
  const acc = mod(target - LETTER_PC[letter] + 6, 12) - 6;
  return { letter, acc };
}

/** Flip an interval downward: transpose by the inverse within the octave. */
export function transposeDown(note: SpelledNote, interval: Interval): SpelledNote {
  return transpose(note, { steps: -interval.steps, semis: -interval.semis });
}

const DEGREE_SEMIS = [0, 2, 4, 5, 7, 9, 11];
const IV_CACHE = new Map<string, Interval>();

/**
 * Parse an interval name in chord-degree notation: "1", "b3", "3", "#4", "b5",
 * "5", "#5", "b6", "6", "bb7", "b7", "7", "b9", "9", "#9", "11", "#11", "b13", "13".
 */
export function iv(name: string): Interval {
  const cached = IV_CACHE.get(name);
  if (cached) return cached;
  const m = /^(bb|b|##|#)?(\d+)$/.exec(name);
  if (!m) throw new Error(`Invalid interval: ${name}`);
  const degree = Number(m[2]);
  if (degree < 1) throw new Error(`Invalid interval: ${name}`);
  const steps = degree - 1;
  const octaves = Math.floor(steps / 7);
  const base = DEGREE_SEMIS[steps % 7] + 12 * octaves;
  const parsed: Interval = { steps, semis: base + accFromString(m[1]) };
  IV_CACHE.set(name, parsed);
  return parsed;
}

/** Interval between two spelled notes going upward (within an octave). */
export function intervalBetween(from: SpelledNote, to: SpelledNote): Interval {
  return {
    steps: mod(to.letter - from.letter, 7),
    semis: mod(pcOf(to) - pcOf(from), 12),
  };
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** Neutral spelling used when nothing says otherwise (common in lead sheets). */
const NEUTRAL_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export type SpellingPreference = 'sharps' | 'flats' | 'neutral';

export function spellPc(pc: PitchClass, pref: SpellingPreference = 'neutral'): SpelledNote {
  const table = pref === 'sharps' ? SHARP_NAMES : pref === 'flats' ? FLAT_NAMES : NEUTRAL_NAMES;
  return n(table[mod(pc, 12)]);
}

export function midiPc(midi: number): PitchClass {
  return mod(midi, 12);
}

/** Scientific octave number, MIDI 60 = C4. */
export function midiOctave(midi: number): number {
  return Math.floor(midi / 12) - 1;
}

export function midiName(midi: number, pref: SpellingPreference = 'neutral'): string {
  return noteName(spellPc(midiPc(midi), pref)) + midiOctave(midi);
}

export function isBlackKey(midi: number): boolean {
  return [1, 3, 6, 8, 10].includes(midiPc(midi));
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Unique, sorted pitch classes of a set of MIDI notes. */
export function pcSet(midis: readonly number[]): PitchClass[] {
  return [...new Set(midis.map(midiPc))].sort((a, b) => a - b);
}
