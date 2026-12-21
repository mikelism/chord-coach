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

interface PrecomputedPattern {
  rootPc: PitchClass;
  quality: QualityId;
  toneMask: number;
  essentialMask: number;
  rootBit: number;
  fifthBit: number;
  toneCount: number;
  minPresent: number;
  baseScore: number;
}

const PATTERNS: PrecomputedPattern[] = (() => {
  const list: PrecomputedPattern[] = [];
  for (let root = 0; root < 12; root++) {
    for (const [rank, q] of RECOGNISED.entries()) {
      const tones = QUALITIES[q].tones;
      let toneMask = 0;
      let essentialMask = 0;
      let rootBit = 0;
      let fifthBit = 0;
      for (const t of tones) {
        const bit = 1 << mod(root + iv(t).semis, 12);
        toneMask |= bit;
        if (t === '1') rootBit = bit;
        else if (t === '5') fifthBit = bit;
        else essentialMask |= bit;
      }
      list.push({
        rootPc: root,
        quality: q,
        toneMask,
        essentialMask,
        rootBit,
        fifthBit,
        toneCount: tones.length,
        minPresent: Math.min(3, tones.length),
        baseScore: 100 - rank,
      });
    }
  }
  return list;
})();

const OMIT_NONE: string[] = [];
const OMIT_ROOT: string[] = ['1'];
const OMIT_FIFTH: string[] = ['5'];
const OMIT_BOTH: string[] = ['1', '5'];

/**
 * All chords whose tones explain the held pitch classes exactly, allowing the
 * root and perfect fifth to be omitted (rootless and shell voicings). Sorted
 * best first: complete chords, root in the bass, simpler qualities.
 */
export function recognizeChords(midis: readonly number[]): ChordCandidate[] {
  if (midis.length < 2) return [];
  let heldMask = 0;
  let pcCount = 0;
  let lowest = Infinity;
  for (let i = 0; i < midis.length; i++) {
    const m = midis[i];
    if (m < lowest) lowest = m;
    const bit = 1 << midiPc(m);
    if ((heldMask & bit) === 0) {
      heldMask |= bit;
      pcCount++;
    }
  }
  if (pcCount < 2) return [];
  const bassPc = midiPc(lowest);
  const out: ChordCandidate[] = [];
  for (let i = 0; i < PATTERNS.length; i++) {
    const p = PATTERNS[i];
    if ((heldMask & ~p.toneMask) !== 0) continue;
    if ((heldMask & p.essentialMask) !== p.essentialMask) continue;
    const omitRoot = p.rootBit !== 0 && (heldMask & p.rootBit) === 0;
    const omitFifth = p.fifthBit !== 0 && (heldMask & p.fifthBit) === 0;
    const omittedCount = (omitRoot ? 1 : 0) + (omitFifth ? 1 : 0);
    // A chord needs at least 3 distinct tones present, or 2 for a power-chord-like dyad is not a chord.
    if (p.toneCount - omittedCount < p.minPresent) continue;
    let score = p.baseScore - omittedCount * 25;
    if (omitRoot) score -= 10;
    if (bassPc !== p.rootPc) score -= 15;
    const omitted = omitRoot ? (omitFifth ? OMIT_BOTH : OMIT_ROOT) : omitFifth ? OMIT_FIFTH : OMIT_NONE;
    out.push({ rootPc: p.rootPc, quality: p.quality, bassPc, score, omitted });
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
