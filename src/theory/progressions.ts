/**
 * Preset progressions and the modal-interchange mixer.
 */
import { type RomanChord, chordToRoman, parseProgression, parseRoman, progressionTokens, romanToChord, withSeventh } from './roman';
import { type Chord, isSeventhQuality, parseChordSymbol } from './chords';
import { type SpelledNote } from './notes';

export interface ProgressionPreset {
  id: string;
  /** Roman numerals separated by spaces */
  numerals: string;
  /** label key suffix for i18n, or a literal label */
  label: string;
}

export const DEGREE_PRESETS: ProgressionPreset[] = [
  { id: 'I-vi-IV-V', numerals: 'I vi IV V', label: 'I-vi-IV-V' },
  { id: 'ii-V-I', numerals: 'ii7 V7 Imaj7', label: 'ii-V-I' },
  { id: 'vi-IV-I-V', numerals: 'vi IV I V', label: 'vi-IV-I-V' },
  { id: 'I-V-vi-IV', numerals: 'I V vi IV', label: 'I-V-vi-IV' },
  { id: 'iii-vi-ii-V-I', numerals: 'iii7 vi7 ii7 V7 Imaj7', label: 'iii-vi-ii-V-I' },
  { id: 'minor-ii-V-i', numerals: 'ii\u00F87 V7 i6', label: 'ii\u00F8-V-i' },
];

export const BORROWED_PRESETS: ProgressionPreset[] = [
  { id: 'I-IV-iv-I', numerals: 'I IV iv I', label: 'I-IV-iv-I' },
  { id: 'I-bVI-bVII-I', numerals: 'I bVI bVII I', label: 'I-\u266DVI-\u266DVII-I' },
  { id: 'I-bIII-IV-I', numerals: 'I bIII IV I', label: 'I-\u266DIII-IV-I' },
  { id: 'I-ii\u00B0-V-I', numerals: 'Imaj7 ii\u00F87 V7 Imaj7', label: 'I-ii\u00F8-V-I' },
  { id: 'I-v-IV-I', numerals: 'I v IV I', label: 'I-v-IV-I' },
  { id: 'I-bVII-IV-I', numerals: 'I bVII IV I', label: 'I-\u266DVII-IV-I' },
  { id: 'backdoor', numerals: 'Imaj7 iv7 bVII7 Imaj7', label: 'Backdoor (iv-\u266DVII7-I)' },
  { id: 'I-bVI-iv-I', numerals: 'I bVI iv I', label: 'I-\u266DVI-iv-I' },
];

export type BorrowedId = 'iv' | 'bVI' | 'bVII' | 'bIII' | 'ii\u00B0' | 'v';

export const BORROWED_CHORDS: BorrowedId[] = ['iv', 'bVI', 'bVII', 'bIII', 'ii\u00B0', 'v'];

/** Which diatonic chord each borrowed chord typically replaces. */
const REPLACES: Record<BorrowedId, { degree: number; acc: number; lower: boolean }> = {
  iv: { degree: 3, acc: 0, lower: false }, // IV -> iv
  bVI: { degree: 5, acc: 0, lower: true }, // vi -> bVI
  bVII: { degree: 4, acc: 0, lower: false }, // V -> bVII
  bIII: { degree: 2, acc: 0, lower: true }, // iii -> bIII
  'ii\u00B0': { degree: 1, acc: 0, lower: true }, // ii -> ii°
  v: { degree: 4, acc: 0, lower: false }, // V -> v
};

function isMinorish(rc: RomanChord): boolean {
  return ['min', 'm7', 'm6', 'm9', 'mMaj7'].includes(rc.quality);
}

/**
 * Mix borrowed chords into a major progression: each chord that a selected
 * borrowed chord can replace (IV -> iv, vi -> bVI, V -> bVII or v, iii -> bIII,
 * ii -> ii°) is swapped with probability `amount`. At least one swap is made
 * when possible. `random` is injectable for tests.
 */
export function mixInBorrowed(
  chords: RomanChord[],
  enabled: BorrowedId[],
  amount = 0.5,
  random: () => number = Math.random,
): RomanChord[] {
  const options = chords.map((rc) =>
    enabled.filter((b) => {
      const r = REPLACES[b];
      return rc.degree === r.degree && rc.acc === r.acc && !rc.of && isMinorish(rc) === r.lower;
    }),
  );
  const swappable = options.map((o, i) => (o.length ? i : -1)).filter((i) => i >= 0);
  if (!swappable.length) return chords;
  const forced = swappable[Math.floor(random() * swappable.length)];
  return chords.map((rc, i) => {
    const opts = options[i];
    if (!opts.length || (i !== forced && random() >= amount)) return rc;
    const pick = opts[Math.floor(random() * opts.length)];
    return borrowedNumeral(pick, isSeventhQuality(rc.quality));
  });
}

export function borrowedNumeral(id: BorrowedId, seventh: boolean): RomanChord {
  const base = parseProgression(id).chords[0];
  return seventh ? withSeventh(base) : base;
}

export function progressionChords(numerals: RomanChord[], tonic: SpelledNote, sevenths: boolean): Chord[] {
  return numerals.map((rc) => romanToChord(sevenths ? withSeventh(rc) : rc, tonic));
}

/** Named chords are literal. Only Roman numerals follow the key and seventh switch. */
export function parseSoloProgression(text: string, tonic: SpelledNote, sevenths: boolean) {
  const chords: Chord[] = [];
  const numerals: RomanChord[] = [];
  const errors: string[] = [];
  let hasNumerals = false;
  for (const token of progressionTokens(text)) {
    const numeral = parseRoman(token);
    if (numeral) {
      hasNumerals = true;
      const effective = sevenths ? withSeventh(numeral) : numeral;
      chords.push(romanToChord(effective, tonic));
      numerals.push(effective);
    } else {
      const chord = parseChordSymbol(token);
      if (!chord) {
        errors.push(token);
        continue;
      }
      chords.push(chord);
      numerals.push(chordToRoman(chord, tonic));
    }
  }
  return { chords, numerals, errors, hasNumerals };
}
