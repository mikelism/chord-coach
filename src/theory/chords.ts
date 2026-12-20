/**
 * Chord qualities, spelling and chord-symbol parsing.
 */
import {
  type PitchClass,
  type SpelledNote,
  iv,
  noteName,
  parseNotePrefix,
  pcOf,
  transpose,
  mod,
} from './notes';

export type QualityId =
  | 'maj'
  | 'min'
  | 'dim'
  | 'aug'
  | 'sus2'
  | 'sus4'
  | 'maj7'
  | 'm7'
  | '7'
  | 'm7b5'
  | 'dim7'
  | 'mMaj7'
  | '6'
  | 'm6'
  | '69'
  | '7sus4'
  | 'aug7'
  | '9'
  | 'maj9'
  | 'm9'
  | '7alt';

export interface ChordQuality {
  id: QualityId;
  /** Suffix written after the root, e.g. "m7". */
  symbol: string;
  /** Other accepted suffixes when parsing. */
  aliases: string[];
  /** Chord tones in degree notation, root first. */
  tones: string[];
  /** Tensions that may be added without changing the chord's function. */
  tensions: string[];
}

const Q = (
  id: QualityId,
  symbol: string,
  aliases: string[],
  tones: string[],
  tensions: string[] = [],
): ChordQuality => ({ id, symbol, aliases, tones, tensions });

export const QUALITIES: Record<QualityId, ChordQuality> = {
  maj: Q('maj', '', ['M', 'maj', 'major'], ['1', '3', '5'], ['9']),
  min: Q('min', 'm', ['-', 'min', 'mi'], ['1', 'b3', '5'], ['9']),
  dim: Q('dim', 'dim', ['\u00B0', 'o'], ['1', 'b3', 'b5']),
  aug: Q('aug', '+', ['aug', '#5'], ['1', '3', '#5']),
  sus2: Q('sus2', 'sus2', [], ['1', '2', '5']),
  sus4: Q('sus4', 'sus4', ['sus'], ['1', '4', '5'], ['9']),
  maj7: Q('maj7', 'maj7', ['M7', 'ma7', 'Maj7', '\u03947', '\u0394', '^7', '^'], ['1', '3', '5', '7'], ['9', '#11', '13']),
  m7: Q('m7', 'm7', ['-7', 'min7', 'mi7'], ['1', 'b3', '5', 'b7'], ['9', '11', '13']),
  '7': Q('7', '7', ['dom7'], ['1', '3', '5', 'b7'], ['9', '13', 'b9', '#9', '#11', 'b13']),
  m7b5: Q('m7b5', 'm7b5', ['\u00F8', '\u00F87', 'h7', 'h', '-7b5', 'min7b5'], ['1', 'b3', 'b5', 'b7'], ['9', '11', 'b13']),
  dim7: Q('dim7', 'dim7', ['\u00B07', 'o7'], ['1', 'b3', 'b5', 'bb7'], ['9', '11', 'b13', '7']),
  mMaj7: Q('mMaj7', 'm(maj7)', ['mMaj7', 'mmaj7', 'm\u03947', '-\u03947', 'mM7', '-maj7'], ['1', 'b3', '5', '7'], ['9', '11', '13']),
  '6': Q('6', '6', ['maj6'], ['1', '3', '5', '6'], ['9']),
  m6: Q('m6', 'm6', ['-6', 'min6'], ['1', 'b3', '5', '6'], ['9', '11']),
  '69': Q('69', '6/9', ['69', '6add9'], ['1', '3', '5', '6', '9'], ['#11']),
  '7sus4': Q('7sus4', '7sus4', ['7sus'], ['1', '4', '5', 'b7'], ['9', '13']),
  aug7: Q('aug7', '7#5', ['+7', 'aug7', '7+'], ['1', '3', '#5', 'b7'], ['9', 'b9', '#9']),
  '9': Q('9', '9', ['dom9'], ['1', '3', '5', 'b7', '9'], ['13', '#11']),
  maj9: Q('maj9', 'maj9', ['M9', '\u03949'], ['1', '3', '5', '7', '9'], ['#11', '13']),
  m9: Q('m9', 'm9', ['-9', 'min9'], ['1', 'b3', '5', 'b7', '9'], ['11', '13']),
  '7alt': Q('7alt', '7alt', ['alt', '7(alt)'], ['1', '3', 'b7', '#9', 'b13'], ['b9', '#11']),
};

export const QUALITY_IDS = Object.keys(QUALITIES) as QualityId[];

export interface Chord {
  root: SpelledNote;
  quality: QualityId;
  /** Optional slash bass. */
  bass?: SpelledNote;
}

export function chordTones(chord: Chord): SpelledNote[] {
  return QUALITIES[chord.quality].tones.map((t) => transpose(chord.root, iv(t)));
}

export function chordToneNames(chord: Chord): string[] {
  return chordTones(chord).map(noteName);
}

export function chordPcs(chord: Chord): PitchClass[] {
  return chordTones(chord).map(pcOf);
}

/** A written slash bass also belongs to the harmony, even in e.g. D/C. */
export function chordPcsWithBass(chord: Chord): PitchClass[] {
  const pcs = chordPcs(chord);
  if (chord.bass && !pcs.includes(pcOf(chord.bass))) pcs.push(pcOf(chord.bass));
  return pcs;
}

/** Pitch class of a given degree ("b7", "9", ...) above the chord root. */
export function degreePc(chord: Chord, degree: string): PitchClass {
  return mod(pcOf(chord.root) + iv(degree).semis, 12);
}

export function degreeNote(chord: Chord, degree: string): SpelledNote {
  return transpose(chord.root, iv(degree));
}

export function chordSymbol(chord: Chord): string {
  const base = noteName(chord.root) + QUALITIES[chord.quality].symbol;
  return chord.bass ? `${base}/${noteName(chord.bass)}` : base;
}

const SUFFIX_LOOKUP: Map<string, QualityId> = (() => {
  const map = new Map<string, QualityId>();
  for (const q of Object.values(QUALITIES)) {
    map.set(q.symbol, q.id);
    for (const a of q.aliases) if (!map.has(a)) map.set(a, q.id);
  }
  return map;
})();

export function qualityFromSuffix(suffix: string): QualityId | null {
  return SUFFIX_LOOKUP.get(suffix.trim()) ?? null;
}

/** Parse chord symbols like "Dm7", "Bbmaj7", "F#m7b5", "G7alt", "C6/9", "C/E". */
export function parseChordSymbol(text: string): Chord | null {
  const s = text.trim();
  const r = parseNotePrefix(s);
  if (!r) return null;
  const rest = s.slice(r.length);
  const direct = qualityFromSuffix(rest);
  if (direct) return { root: r.note, quality: direct };
  const slash = rest.lastIndexOf('/');
  if (slash >= 0) {
    const q = qualityFromSuffix(rest.slice(0, slash));
    const bass = parseNotePrefix(rest.slice(slash + 1));
    if (q && bass && bass.length === rest.length - slash - 1) {
      return { root: r.note, quality: q, bass: bass.note };
    }
  }
  return null;
}

/** Degrees that must be present for the chord to count (root and perfect fifth may be omitted). */
export function essentialDegrees(quality: QualityId): string[] {
  const tones = QUALITIES[quality].tones;
  if (tones.length <= 3) return [...tones];
  return tones.filter((t) => t !== '1' && t !== '5');
}

/** Pitch classes allowed in a voicing of this chord: chord tones plus its available tensions. */
export function allowedPcs(chord: Chord): Set<PitchClass> {
  const q = QUALITIES[chord.quality];
  return new Set([...q.tones, ...q.tensions].map((d) => degreePc(chord, d)));
}

export function isSeventhQuality(quality: QualityId): boolean {
  return QUALITIES[quality].tones.length >= 4;
}

const MINORISH: QualityId[] = ['min', 'm7', 'm6', 'm9', 'mMaj7', 'm7b5', 'dim', 'dim7'];

/**
 * Conventional root spelling for a chord on a pitch class with no key context:
 * major/dominant chords favour flats (Db7, Gbmaj7), minor and diminished
 * chords favour the sharp roots that appear as ii/iii/vi/vii (C#m7, F#m7b5, G#dim7).
 */
export function conventionalRoot(pc: PitchClass, quality: QualityId): SpelledNote {
  const flats = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const minor = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  const name = (MINORISH.includes(quality) ? minor : flats)[mod(pc, 12)];
  const parsed = parseNotePrefix(name)!;
  return parsed.note;
}
