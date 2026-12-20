/**
 * Roman-numeral analysis.
 *
 * Convention: numerals are always measured from the major scale of the tonic
 * (the "flat-six" convention used in jazz and pop), so in any key bVI is a
 * minor sixth above the tonic and iv is a minor chord on the fourth degree.
 * Case gives the triad quality (upper = major, lower = minor); suffixes refine
 * it ("7", "maj7", "ø7", "°7", "+", "6", "6/9", "sus4", "7alt", ...).
 * Secondary chords are written "V7/ii".
 */
import { type Chord, type QualityId, QUALITIES } from './chords';
import { type SpelledNote, transpose, mod, pcOf } from './notes';
import { majorDegreeInterval } from './diatonic';
import { prettyAccidental } from './notes';

export interface RomanChord {
  /** 0..6 = I..VII */
  degree: number;
  /** chromatic alteration of the root: -1 = flat (bVI), +1 = sharp */
  acc: number;
  quality: QualityId;
  /** for secondary chords ("V7/ii"): the chord this one is relative to */
  of?: RomanChord;
  /** the text as written by the user (normalised) */
  text: string;
}

const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

const UPPER_SUFFIX: Record<string, QualityId> = {
  '': 'maj',
  '7': '7',
  maj7: 'maj7',
  M7: 'maj7',
  '\u03947': 'maj7',
  '\u0394': 'maj7',
  '^7': 'maj7',
  '6': '6',
  '6/9': '69',
  '69': '69',
  '9': '9',
  maj9: 'maj9',
  '+': 'aug',
  aug: 'aug',
  '+7': 'aug7',
  '7#5': 'aug7',
  sus4: 'sus4',
  sus: 'sus4',
  sus2: 'sus2',
  '7sus4': '7sus4',
  '7sus': '7sus4',
  '7alt': '7alt',
  alt: '7alt',
  m: 'min',
  m7: 'm7',
  m6: 'm6',
  m9: 'm9',
  mMaj7: 'mMaj7',
};

const LOWER_SUFFIX: Record<string, QualityId> = {
  '': 'min',
  '7': 'm7',
  m7: 'm7',
  maj7: 'mMaj7',
  M7: 'mMaj7',
  '\u03947': 'mMaj7',
  '6': 'm6',
  '9': 'm9',
};

const DIM_SUFFIX: Record<string, QualityId> = {
  '\u00B0': 'dim',
  o: 'dim',
  dim: 'dim',
  '\u00B07': 'dim7',
  o7: 'dim7',
  dim7: 'dim7',
  '\u00F8': 'm7b5',
  '\u00F87': 'm7b5',
  h: 'm7b5',
  h7: 'm7b5',
  m7b5: 'm7b5',
  '7b5': 'm7b5',
};

const ROMAN_RE = /^(bb|b|#|\u266D|\u266F)?(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(.*)$/;

function parseSingle(text: string): RomanChord | null {
  const m = ROMAN_RE.exec(text);
  if (!m) return null;
  const accText = m[1] ?? '';
  const acc = accText === 'b' || accText === '\u266D' ? -1 : accText === 'bb' ? -2 : accText ? 1 : 0;
  const numeral = m[2];
  const upper = numeral === numeral.toUpperCase();
  const degree = NUMERALS.indexOf(numeral.toUpperCase());
  const suffix = m[3].trim();
  let quality: QualityId | undefined = DIM_SUFFIX[suffix];
  if (!quality) quality = upper ? UPPER_SUFFIX[suffix] : LOWER_SUFFIX[suffix];
  if (!quality) return null;
  return { degree, acc, quality, text };
}

/** Parse a numeral like "ii7", "V7/V", "bVImaj7", "iiø7", "vii°7". */
export function parseRoman(input: string): RomanChord | null {
  const text = input.trim();
  if (!text) return null;
  // Secondary function: split on the first slash that is followed by a numeral (not "6/9").
  const slash = text.search(/\/(?=(bb|b|#|\u266D|\u266F)?[IViv]+)/);
  if (slash > 0) {
    const head = parseSingle(text.slice(0, slash));
    const target = parseRoman(text.slice(slash + 1));
    if (!head || !target) return null;
    return { ...head, of: target, text };
  }
  return parseSingle(text);
}

/** Root of a numeral in a key given by its tonic. */
export function romanRoot(rc: RomanChord, tonic: SpelledNote): SpelledNote {
  const base = rc.of ? romanRoot(rc.of, tonic) : tonic;
  const root = transpose(base, majorDegreeInterval(rc.degree));
  return { letter: root.letter, acc: root.acc + rc.acc };
}

export function romanToChord(rc: RomanChord, tonic: SpelledNote): Chord {
  return { root: romanRoot(rc, tonic), quality: rc.quality };
}

export interface ParsedProgression {
  chords: RomanChord[];
  errors: string[];
}

/** Split a progression on spaces, commas, bars and dashes (including en and em dashes). */
export function progressionTokens(text: string): string[] {
  return text
    .split(/[\s,|\u2013\u2014-]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function parseProgression(text: string): ParsedProgression {
  const chords: RomanChord[] = [];
  const errors: string[] = [];
  for (const t of progressionTokens(text)) {
    const rc = parseRoman(t);
    if (rc) chords.push(rc);
    else errors.push(t);
  }
  return { chords, errors };
}

/** Add the natural diatonic seventh to plain triads (I -> Imaj7, V -> V7, ii -> ii7, ii° -> iiø7). */
export function withSeventh(rc: RomanChord): RomanChord {
  const of = rc.of;
  switch (rc.quality) {
    case 'maj': {
      // Tonic and subdominant of the major scale, and borrowed major chords on flat degrees, take maj7;
      // the dominant, secondary dominants and bVII take a dominant seventh.
      const majorSeventh =
        !of && ((rc.acc === 0 && (rc.degree === 0 || rc.degree === 3)) || (rc.acc < 0 && rc.degree !== 6));
      return { ...rc, quality: majorSeventh ? 'maj7' : '7', text: rc.text };
    }
    case 'min':
      return { ...rc, quality: 'm7' };
    case 'dim':
      return { ...rc, quality: 'm7b5' };
    case 'aug':
      return { ...rc, quality: 'aug7' };
    default:
      return rc;
  }
}

/** Display text for a numeral, e.g. "♭VImaj7", "iiø7", "V7/V". */
export function formatRoman(rc: RomanChord): string {
  const lower = ['min', 'm7', 'm6', 'm9', 'mMaj7', 'dim', 'dim7', 'm7b5'].includes(rc.quality);
  const numeral = lower ? NUMERALS[rc.degree].toLowerCase() : NUMERALS[rc.degree];
  const suffixMap: Partial<Record<QualityId, string>> = {
    maj: '',
    min: '',
    m7: '7',
    m6: '6',
    m9: '9',
    mMaj7: 'maj7',
    dim: '\u00B0',
    dim7: '\u00B07',
    m7b5: '\u00F87',
    aug: '+',
  };
  const suffix = suffixMap[rc.quality] ?? QUALITIES[rc.quality].symbol;
  const acc = rc.acc ? prettyAccidental(rc.acc) : '';
  const base = acc + numeral + suffix;
  return rc.of ? `${base}/${formatRoman(rc.of)}` : base;
}

/** Roman numeral for a chord in a key (no secondary analysis). */
export function chordToRoman(chord: Chord, tonic: SpelledNote): RomanChord {
  const degree = mod(chord.root.letter - tonic.letter, 7);
  const natural = transpose(tonic, majorDegreeInterval(degree));
  const acc = mod(pcOf(chord.root) - pcOf(natural) + 6, 12) - 6;
  const rc: RomanChord = { degree, acc, quality: chord.quality, text: '' };
  rc.text = formatRoman(rc);
  return rc;
}

export function romanEquals(a: RomanChord, b: RomanChord): boolean {
  return a.degree === b.degree && a.acc === b.acc && a.quality === b.quality && !a.of === !b.of;
}

