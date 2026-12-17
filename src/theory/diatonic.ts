/**
 * Diatonic harmony: chords built by stacking thirds in a scale, borrowed-chord
 * sources (modal interchange) and chord-scale suggestions.
 */
import { type Chord, type QualityId, chordPcs, QUALITIES } from './chords';
import { type SpelledNote, pcOf, mod, iv, sameNote } from './notes';
import { type Key, type ScaleId, MAJOR_MODES, scaleNotes, identifyScale } from './scales';

const TRIAD_PATTERNS: Record<string, QualityId> = {
  '0,4,7': 'maj',
  '0,3,7': 'min',
  '0,3,6': 'dim',
  '0,4,8': 'aug',
};

const SEVENTH_PATTERNS: Record<string, QualityId> = {
  '0,4,7,11': 'maj7',
  '0,3,7,10': 'm7',
  '0,4,7,10': '7',
  '0,3,6,10': 'm7b5',
  '0,3,6,9': 'dim7',
  '0,3,7,11': 'mMaj7',
  '0,4,8,10': 'aug7',
};

/** Chord built on a scale degree (0-based) by stacking thirds. Returns null for unnamed qualities (e.g. augmented major seventh). */
export function diatonicChord(root: SpelledNote, scale: ScaleId, degree: number, seventh: boolean): Chord | null {
  const notes = scaleNotes(root, scale);
  if (notes.length !== 7) return null;
  const chordRoot = notes[degree % 7];
  const count = seventh ? 4 : 3;
  const rel: number[] = [];
  for (let i = 0; i < count; i++) {
    rel.push(mod(pcOf(notes[(degree + 2 * i) % 7]) - pcOf(chordRoot), 12));
  }
  const quality = (seventh ? SEVENTH_PATTERNS : TRIAD_PATTERNS)[rel.join(',')];
  return quality ? { root: chordRoot, quality } : null;
}

export function diatonicChords(key: Key, seventh: boolean): Chord[] {
  const scale: ScaleId = key.mode === 'major' ? 'ionian' : 'aeolian';
  const out: Chord[] = [];
  for (let d = 0; d < 7; d++) {
    const c = diatonicChord(key.tonic, scale, d, seventh);
    if (c) out.push(c);
  }
  return out;
}

/** True when every pitch class of the chord belongs to the scale. */
export function chordFitsScale(chord: Chord, scaleRoot: SpelledNote, scale: ScaleId): boolean {
  const pcs = new Set(scaleNotes(scaleRoot, scale).map(pcOf));
  return chordPcs(chord).every((p) => pcs.has(p));
}

/** Modes we consider as sources for modal interchange, in order of how commonly they are cited. */
export const BORROW_SOURCES: ScaleId[] = [
  'aeolian',
  'mixolydian',
  'dorian',
  'phrygian',
  'lydian',
  'harmonicMinor',
  'melodicMinor',
  'locrian',
];

/** Whether the chord appears as a stacked-third chord (same quality) on some degree of the mode built on the tonic. */
export function isDiatonicTo(chord: Chord, tonic: SpelledNote, scale: ScaleId): boolean {
  const seventh = QUALITIES[chord.quality].tones.length >= 4;
  for (let d = 0; d < 7; d++) {
    const c = diatonicChord(tonic, scale, d, seventh);
    if (c && c.quality === chord.quality && pcOf(c.root) === pcOf(chord.root)) return true;
  }
  return false;
}

/**
 * Parallel modes on the same tonic that contain the chord, for chords that are
 * not diatonic to the major key. Empty when the chord is diatonic to major or
 * no mode contains it.
 */
export function borrowedSources(chord: Chord, tonic: SpelledNote): ScaleId[] {
  if (isDiatonicTo(chord, tonic, 'ionian')) return [];
  return BORROW_SOURCES.filter((s) => isDiatonicTo(chord, tonic, s));
}

const QUALITY_FALLBACK_SCALE: Partial<Record<QualityId, ScaleId>> = {
  maj: 'ionian',
  maj7: 'ionian',
  '6': 'ionian',
  '69': 'majorPentatonic',
  maj9: 'ionian',
  min: 'dorian',
  m7: 'dorian',
  m9: 'dorian',
  m6: 'melodicMinor',
  mMaj7: 'melodicMinor',
  '7': 'mixolydian',
  '9': 'mixolydian',
  '7sus4': 'mixolydian',
  sus4: 'mixolydian',
  sus2: 'ionian',
  '7alt': 'altered',
  aug: 'wholeTone',
  aug7: 'wholeTone',
  m7b5: 'locrian',
  dim: 'dimWholeHalf',
  dim7: 'dimWholeHalf',
};

export interface ChordScale {
  root: SpelledNote;
  scale: ScaleId;
  notes: SpelledNote[];
}

/**
 * Suggest a scale to improvise over a chord in a key. If the chord is diatonic
 * to the major key (or a borrowed source mode), the suggestion is that parent
 * scale started on the chord root (e.g. ii in major -> dorian, IV -> lydian,
 * bVII borrowed from parallel minor -> mixolydian). Other
 * chords fall back to the usual scale for their quality.
 */
export function suggestScale(chord: Chord, tonic: SpelledNote): ChordScale {
  const fallback = (): ChordScale => {
    const scale = QUALITY_FALLBACK_SCALE[chord.quality] ?? 'ionian';
    return { root: chord.root, scale, notes: scaleNotes(chord.root, scale) };
  };
  if (chord.quality === '7alt') return fallback();
  const parents: ScaleId[] = ['ionian', ...BORROW_SOURCES];
  for (const parent of parents) {
    if (!isDiatonicTo(chord, tonic, parent)) continue;
    const parentNotes = scaleNotes(tonic, parent);
    const idx = parentNotes.findIndex((x) => pcOf(x) === pcOf(chord.root));
    if (idx < 0) continue;
    const rotated = [...parentNotes.slice(idx), ...parentNotes.slice(0, idx)];
    const pattern = rotated.map((x) => mod(pcOf(x) - pcOf(chord.root), 12));
    const scale = identifyScale(pattern);
    if (!scale) continue;
    // Prefer the chord's own spelling of the root.
    const root = sameNote(rotated[0], chord.root) ? rotated[0] : chord.root;
    return { root, scale, notes: scaleNotes(root, scale) };
  }
  return fallback();
}

/** Mode names in degree order of the major scale, for labelling. */
export function modeOfDegree(degree: number): ScaleId {
  return MAJOR_MODES[mod(degree, 7)];
}

/** Degree interval names of the major scale (index = degree 0..6). */
export const MAJOR_DEGREES = ['1', '2', '3', '4', '5', '6', '7'];

export function majorDegreeInterval(degree: number) {
  return iv(MAJOR_DEGREES[mod(degree, 7)]);
}
