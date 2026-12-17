/**
 * Chord recognition from a set of MIDI notes.
 */
import { type Chord, type QualityId, QUALITIES, chordSymbol } from './chords';
import { type PitchClass, type SpelledNote, iv, midiPc, mod, spellPc, type SpellingPreference } from './notes';

/** Qualities considered by the recogniser, simplest first. */
const RECOGNISED: QualityId[] = [
  'maj', 'min', 'dim', 'aug', 'sus4', 'sus2',
  'maj7', 'm7', '7', 'm7b5', 'dim7', 'mMaj7', '6', 'm6', '7sus4', 'aug7',
  '69', '9', 'maj9', 'm9', '7alt',
];

export interface ChordCandidate {
  rootPc: PitchClass;
  quality: QualityId;
  bassPc: PitchClass;
  /** higher is better */
  score: number;
  /** chord tones left out (root and/or fifth only) */
  omitted: string[];
}

/**
 * All chords whose tones explain the held pitch classes exactly, allowing the
 * root and perfect fifth to be omitted (rootless and shell voicings). Sorted
 * best first: complete chords, root in the bass, simpler qualities.
 */
export function recognizeChords(midis: readonly number[]): ChordCandidate[] {
  if (!midis.length) return [];
  const sorted = [...midis].sort((a, b) => a - b);
  const pcs = new Set(sorted.map(midiPc));
  if (pcs.size < 2) return [];
  const bassPc = midiPc(sorted[0]);
  const out: ChordCandidate[] = [];
  for (let root = 0; root < 12; root++) {
    for (const [rank, q] of RECOGNISED.entries()) {
      const tones = QUALITIES[q].tones;
      const tonePcs = tones.map((t) => mod(root + iv(t).semis, 12));
      if (![...pcs].every((p) => tonePcs.includes(p))) continue;
      const omitted = tones.filter((_, i) => !pcs.has(tonePcs[i]));
      if (omitted.some((t) => t !== '1' && t !== '5')) continue;
      // A chord needs at least 3 distinct tones present, or 2 for a power-chord-like dyad is not a chord.
      if (tones.length - omitted.length < Math.min(3, tones.length)) continue;
      let score = 100 - rank;
      score -= omitted.length * 25;
      if (omitted.includes('1')) score -= 10;
      if (bassPc !== root) score -= 15;
      out.push({ rootPc: root, quality: q, bassPc, score, omitted });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export function candidateToChord(c: ChordCandidate, pref: SpellingPreference = 'neutral', spell?: (pc: PitchClass) => SpelledNote): Chord {
  const sp = spell ?? ((pc: PitchClass) => spellPc(pc, pref));
  const chord: Chord = { root: sp(c.rootPc), quality: c.quality };
  if (c.bassPc !== c.rootPc && !c.omitted.includes('1')) chord.bass = sp(c.bassPc);
  return chord;
}

/** Best guess as a chord symbol, e.g. "Dm7", "C/E", or null when nothing matches. */
export function recognizeSymbol(midis: readonly number[], spell?: (pc: PitchClass) => SpelledNote): string | null {
  const best = recognizeChords(midis)[0];
  return best ? chordSymbol(candidateToChord(best, 'neutral', spell)) : null;
}
