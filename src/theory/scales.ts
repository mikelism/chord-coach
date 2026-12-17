/**
 * Scales, modes, keys and key signatures.
 */
import { type SpelledNote, type PitchClass, iv, transpose, pcOf, n, mod, noteName } from './notes';

export type ScaleId =
  | 'ionian'
  | 'dorian'
  | 'phrygian'
  | 'lydian'
  | 'mixolydian'
  | 'aeolian'
  | 'locrian'
  | 'harmonicMinor'
  | 'melodicMinor'
  | 'phrygianDominant'
  | 'lydianDominant'
  | 'locrian2'
  | 'altered'
  | 'dimHalfWhole'
  | 'dimWholeHalf'
  | 'wholeTone'
  | 'majorPentatonic'
  | 'minorPentatonic'
  | 'blues';

export interface ScaleDef {
  id: ScaleId;
  intervals: string[];
}

export const SCALES: Record<ScaleId, ScaleDef> = {
  ionian: { id: 'ionian', intervals: ['1', '2', '3', '4', '5', '6', '7'] },
  dorian: { id: 'dorian', intervals: ['1', '2', 'b3', '4', '5', '6', 'b7'] },
  phrygian: { id: 'phrygian', intervals: ['1', 'b2', 'b3', '4', '5', 'b6', 'b7'] },
  lydian: { id: 'lydian', intervals: ['1', '2', '3', '#4', '5', '6', '7'] },
  mixolydian: { id: 'mixolydian', intervals: ['1', '2', '3', '4', '5', '6', 'b7'] },
  aeolian: { id: 'aeolian', intervals: ['1', '2', 'b3', '4', '5', 'b6', 'b7'] },
  locrian: { id: 'locrian', intervals: ['1', 'b2', 'b3', '4', 'b5', 'b6', 'b7'] },
  harmonicMinor: { id: 'harmonicMinor', intervals: ['1', '2', 'b3', '4', '5', 'b6', '7'] },
  melodicMinor: { id: 'melodicMinor', intervals: ['1', '2', 'b3', '4', '5', '6', '7'] },
  phrygianDominant: { id: 'phrygianDominant', intervals: ['1', 'b2', '3', '4', '5', 'b6', 'b7'] },
  lydianDominant: { id: 'lydianDominant', intervals: ['1', '2', '3', '#4', '5', '6', 'b7'] },
  locrian2: { id: 'locrian2', intervals: ['1', '2', 'b3', '4', 'b5', 'b6', 'b7'] },
  altered: { id: 'altered', intervals: ['1', 'b2', '#2', '3', '#4', 'b6', 'b7'] },
  dimHalfWhole: { id: 'dimHalfWhole', intervals: ['1', 'b2', '#2', '3', '#4', '5', '6', 'b7'] },
  dimWholeHalf: { id: 'dimWholeHalf', intervals: ['1', '2', 'b3', '4', 'b5', '#5', '6', '7'] },
  wholeTone: { id: 'wholeTone', intervals: ['1', '2', '3', '#4', '#5', 'b7'] },
  majorPentatonic: { id: 'majorPentatonic', intervals: ['1', '2', '3', '5', '6'] },
  minorPentatonic: { id: 'minorPentatonic', intervals: ['1', 'b3', '4', '5', 'b7'] },
  blues: { id: 'blues', intervals: ['1', 'b3', '4', 'b5', '5', 'b7'] },
};

/** The seven modes of the major scale in order of their starting degree. */
export const MAJOR_MODES: ScaleId[] = ['ionian', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian', 'locrian'];

export function scaleNotes(root: SpelledNote, scale: ScaleId): SpelledNote[] {
  return SCALES[scale].intervals.map((i) => transpose(root, iv(i)));
}

export function scalePcs(root: SpelledNote, scale: ScaleId): PitchClass[] {
  return scaleNotes(root, scale).map(pcOf);
}

/** Semitone pattern of a scale relative to its root, e.g. ionian = [0,2,4,5,7,9,11]. */
export function scalePattern(scale: ScaleId): number[] {
  return SCALES[scale].intervals.map((i) => mod(iv(i).semis, 12));
}

/** Find a named scale with exactly this semitone pattern (relative to its root). */
export function identifyScale(pattern: number[]): ScaleId | null {
  const key = [...pattern].map((p) => mod(p, 12)).sort((a, b) => a - b).join(',');
  for (const s of Object.values(SCALES)) {
    if (scalePattern(s.id).slice().sort((a, b) => a - b).join(',') === key) return s.id;
  }
  return null;
}

export type KeyMode = 'major' | 'minor';

export interface Key {
  tonic: SpelledNote;
  mode: KeyMode;
}

export function keyScale(key: Key): ScaleId {
  return key.mode === 'major' ? 'ionian' : 'aeolian';
}

export function keyNotes(key: Key): SpelledNote[] {
  return scaleNotes(key.tonic, keyScale(key));
}

/** Position on the circle of fifths of a spelled note as a major tonic (C = 0, G = 1, F = -1, ...). */
export function fifthsOfNote(note: SpelledNote): number {
  const LETTER_FIFTHS = [0, 2, 4, -1, 1, 3, 5]; // C D E F G A B
  return LETTER_FIFTHS[note.letter] + 7 * note.acc;
}

/** Number of sharps (positive) or flats (negative) in the key signature. */
export function keySignature(key: Key): number {
  return fifthsOfNote(key.tonic) - (key.mode === 'minor' ? 3 : 0);
}

const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

/** The accidentals of the key signature, e.g. Eb major -> ["Bb", "Eb", "Ab"]. */
export function keySignatureNotes(key: Key): string[] {
  const count = keySignature(key);
  if (count >= 0) return SHARP_ORDER.slice(0, Math.min(count, 7)).map((l) => l + '#');
  return FLAT_ORDER.slice(0, Math.min(-count, 7)).map((l) => l + 'b');
}

export function relativeKey(key: Key): Key {
  return key.mode === 'major'
    ? { tonic: transpose(key.tonic, iv('6')), mode: 'minor' }
    : { tonic: transpose(key.tonic, iv('b3')), mode: 'major' };
}

/** Major tonics around the circle, clockwise from C, with the conventional spelling of each position. */
export const CIRCLE_MAJOR = ['C', 'G', 'D', 'A', 'E', 'B', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
export const CIRCLE_MINOR = ['A', 'E', 'B', 'F#', 'C#', 'G#', 'Eb', 'Bb', 'F', 'C', 'G', 'D'];

/** Move a key around the circle by a number of fifths (negative = toward the flats), keeping usable spellings. */
export function moveOnCircle(key: Key, fifths: number): Key {
  const list = key.mode === 'major' ? CIRCLE_MAJOR : CIRCLE_MINOR;
  const pcs = list.map((s) => pcOf(n(s)));
  const idx = pcs.indexOf(pcOf(key.tonic));
  const base = idx < 0 ? 0 : idx;
  return { tonic: n(list[mod(base + fifths, 12)]), mode: key.mode };
}

/** Spelling preference for chromatic notes in a key: flats in flat keys, sharps in sharp keys. */
export function keyPrefersFlats(key: Key): boolean {
  return keySignature(key) < 0 || (keySignature(key) === 0 && key.mode === 'minor');
}

/**
 * Spell a pitch class in the context of a key: use the scale's own spelling
 * when the note is diatonic, otherwise sharps or flats depending on the key.
 */
export function spellInKey(pc: PitchClass, key: Key): SpelledNote {
  const notes = keyNotes(key);
  const hit = notes.find((x) => pcOf(x) === mod(pc, 12));
  if (hit) return hit;
  const sig = keySignature(key);
  if (sig > 0) return sharpSpelling(pc);
  if (sig < 0) return flatSpelling(pc);
  // C major / A minor: lead-sheet conventions
  const neutral = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  return n(neutral[mod(pc, 12)]);
}

function sharpSpelling(pc: PitchClass): SpelledNote {
  return n(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][mod(pc, 12)]);
}

function flatSpelling(pc: PitchClass): SpelledNote {
  return n(['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'][mod(pc, 12)]);
}

export function keyName(key: Key): string {
  return noteName(key.tonic) + (key.mode === 'minor' ? 'm' : '');
}
