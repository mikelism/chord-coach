/**
 * Voicing generators and voicing checks.
 *
 * Voicing types:
 * - close:     all chord tones inside one octave, any inversion
 * - drop2:     a close voicing with the second voice from the top dropped an octave, any inversion
 * - shell:     root in the bass plus 3rd and 7th (1-3-7 or 1-7-3)
 * - rootlessA: 3-5-7-9 from the bottom (dominant: 3-13-b7-9)
 * - rootlessB: 7-9-3-5 from the bottom (dominant: b7-9-3-13)
 *
 * Checks are octave-agnostic: only the order of pitch classes from the bottom
 * matters, and for close/drop-2 any inversion is accepted.
 */
import { type Chord, type QualityId, QUALITIES, degreePc, degreeNote, essentialDegrees, allowedPcs, chordPcs } from './chords';
import { type PitchClass, type SpelledNote, midiPc, mod, pcOf } from './notes';

export type VoicingType = 'close' | 'drop2' | 'shell' | 'rootlessA' | 'rootlessB';

export const VOICING_TYPES: VoicingType[] = ['rootlessA', 'rootlessB', 'shell', 'drop2', 'close'];

/** Qualities practised in the voicings drill. */
export const DRILL_QUALITIES: QualityId[] = ['maj7', 'm7', '7', 'm7b5', 'dim7', '69', '7alt'];

const SHELL: Partial<Record<QualityId, string[]>> = {
  maj7: ['1', '3', '7'],
  m7: ['1', 'b3', 'b7'],
  '7': ['1', '3', 'b7'],
  m7b5: ['1', 'b3', 'b7'],
  dim7: ['1', 'b3', 'bb7'],
  mMaj7: ['1', 'b3', '7'],
  '6': ['1', '3', '6'],
  m6: ['1', 'b3', '6'],
  '69': ['1', '3', '6'],
  '7alt': ['1', '3', 'b7'],
  '7sus4': ['1', '4', 'b7'],
  aug7: ['1', '3', 'b7'],
  '9': ['1', '3', 'b7'],
  maj9: ['1', '3', '7'],
  m9: ['1', 'b3', 'b7'],
};

const ROOTLESS_A: Partial<Record<QualityId, string[]>> = {
  maj7: ['3', '5', '7', '9'],
  m7: ['b3', '5', 'b7', '9'],
  '7': ['3', '13', 'b7', '9'],
  m7b5: ['b3', 'b5', 'b7', '9'],
  dim7: ['b3', 'b5', 'bb7', '9'],
  '69': ['3', '5', '6', '9'],
  '7alt': ['3', 'b13', 'b7', '#9'],
  mMaj7: ['b3', '5', '7', '9'],
  m6: ['b3', '5', '6', '9'],
  '6': ['3', '5', '6', '9'],
  '9': ['3', '13', 'b7', '9'],
  maj9: ['3', '5', '7', '9'],
  m9: ['b3', '5', 'b7', '9'],
};

function rotate<T>(arr: T[], by: number): T[] {
  return [...arr.slice(by), ...arr.slice(0, by)];
}

/** Degree order from the bottom for template voicing types (shell, rootless). */
export function voicingTemplate(quality: QualityId, type: VoicingType): string[][] | null {
  switch (type) {
    case 'shell': {
      const s = SHELL[quality];
      return s ? [s, [s[0], s[2], s[1]]] : null;
    }
    case 'rootlessA': {
      const a = ROOTLESS_A[quality];
      return a ? [a] : null;
    }
    case 'rootlessB': {
      const a = ROOTLESS_A[quality];
      return a ? [rotate(a, 2)] : null;
    }
    case 'close':
    case 'drop2': {
      const tones = QUALITIES[quality].tones;
      if (tones.length !== 4 || quality === '7alt') return null;
      return tones.map((_, i) => rotate(tones, i));
    }
  }
}

export function isVoicingAvailable(quality: QualityId, type: VoicingType): boolean {
  return voicingTemplate(quality, type) !== null;
}

/** The degrees in the main (first) layout of a voicing, e.g. rootless A of m7 = b3-5-b7-9. */
export function voicingDegrees(quality: QualityId, type: VoicingType): string[] {
  return voicingTemplate(quality, type)?.[0] ?? [];
}

/** Spelled notes of the main layout, bottom to top. */
export function voicingNotes(chord: Chord, type: VoicingType): SpelledNote[] {
  return voicingDegrees(chord.quality, type).map((d) => degreeNote(chord, d));
}

export function voicingPcs(chord: Chord, type: VoicingType): PitchClass[] {
  return [...new Set(voicingDegrees(chord.quality, type).map((d) => degreePc(chord, d)))];
}

/** Stack pitch classes upward starting at or above `lowest`. */
export function stackUp(pcs: PitchClass[], lowest: number): number[] {
  const out: number[] = [];
  let prev = lowest - 1;
  for (const pc of pcs) {
    let m = prev + 1;
    while (midiPc(m) !== pc) m++;
    out.push(m);
    prev = m;
  }
  return out;
}

/** Turn a close voicing (ascending) into drop-2 by moving the second-highest voice down an octave. */
export function dropTwo(close: number[]): number[] {
  if (close.length < 4) return [...close];
  const out = [...close];
  out[out.length - 2] -= 12;
  return out.sort((a, b) => a - b);
}

export interface VoicingCandidate {
  type: VoicingType;
  notes: number[];
}

const CANDIDATE_CACHE = new Map<string, VoicingCandidate[]>();

/** Every realisation of a voicing type within a MIDI range. */
export function voicingCandidates(chord: Chord, type: VoicingType, range: [number, number] = [36, 96]): VoicingCandidate[] {
  const key = pcOf(chord.root) + '|' + chord.quality + '|' + type + '|' + range[0] + '|' + range[1];
  const cached = CANDIDATE_CACHE.get(key);
  if (cached) return cached;
  const templates = voicingTemplate(chord.quality, type);
  if (!templates) return [];
  const out: VoicingCandidate[] = [];
  for (const degrees of templates) {
    const pcs = degrees.map((d) => degreePc(chord, d));
    for (let start = range[0]; start < range[0] + 12; start++) {
      if (midiPc(start) !== pcs[0]) continue;
      for (let base = start; base <= range[1]; base += 12) {
        let notes = stackUp(pcs, base);
        if (type === 'drop2') notes = dropTwo(notes);
        if (notes[0] >= range[0] && notes[notes.length - 1] <= range[1]) out.push({ type, notes });
      }
    }
  }
  CANDIDATE_CACHE.set(key, out);
  return out;
}

function centroid(notes: number[]): number {
  return notes.reduce((a, b) => a + b, 0) / Math.max(1, notes.length);
}

/** A concrete voicing near a target register (default around middle C). */
export function generateVoicing(chord: Chord, type: VoicingType, near: number | number[] = 60): number[] {
  const center = Array.isArray(near) ? (near.length ? centroid(near) : 60) : near;
  const range: [number, number] = type === 'shell' ? [36, 84] : [45, 90];
  const candidates = voicingCandidates(chord, type, range);
  if (!candidates.length) return [];
  let best = candidates[0];
  let bestScore = Infinity;
  for (const c of candidates) {
    const score = Math.abs(centroid(c.notes) - center);
    if (score < bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return [...best.notes];
}

export type VoicingIssue = 'empty' | 'wrong-notes' | 'missing' | 'too-many' | 'order' | 'spread' | 'not-drop2' | 'ok';

export interface VoicingCheck {
  complete: boolean;
  issue: VoicingIssue;
  /** held MIDI notes that are not in the target */
  wrong: number[];
  /** target pitch classes that are not held */
  missingPcs: PitchClass[];
}

/** Check held MIDI notes against a target chord + voicing type. */
export function checkVoicing(chord: Chord, type: VoicingType, held: readonly number[]): VoicingCheck {
  const notes = [...held].sort((a, b) => a - b);
  const target = voicingPcs(chord, type);
  const targetSet = new Set(target);
  const wrong = notes.filter((m) => !targetSet.has(midiPc(m)));
  const heldPcs = new Set(notes.map(midiPc));
  const missingPcs = target.filter((p) => !heldPcs.has(p));
  const result = (issue: VoicingIssue): VoicingCheck => ({ complete: issue === 'ok', issue, wrong, missingPcs });

  if (!notes.length) return result('empty');
  if (wrong.length) return result('wrong-notes');
  if (missingPcs.length) return result('missing');
  if (notes.length > target.length) return result('too-many');

  const seq = notes.map(midiPc);
  const templates = voicingTemplate(chord.quality, type) ?? [];
  switch (type) {
    case 'shell': {
      if (seq[0] !== degreePc(chord, '1')) return result('order');
      return result('ok');
    }
    case 'rootlessA':
    case 'rootlessB': {
      const want = templates[0].map((d) => degreePc(chord, d));
      return result(want.every((p, i) => p === seq[i]) ? 'ok' : 'order');
    }
    case 'close': {
      return result(notes[notes.length - 1] - notes[0] < 12 ? 'ok' : 'spread');
    }
    case 'drop2': {
      // Raising the bass an octave must land it between the top two voices and give a close voicing.
      const top = notes.length - 1;
      const raisedBass = notes[0] + 12;
      const landsSecondFromTop = raisedBass > notes[top - 1] && raisedBass < notes[top];
      const span = notes[top] - notes[1];
      return result(landsSecondFromTop && span < 12 ? 'ok' : 'not-drop2');
    }
  }
}

export interface ChordToneCheck {
  complete: boolean;
  /** held notes outside chord tones and available tensions */
  wrong: number[];
  /** essential chord tones that are not held */
  missingPcs: PitchClass[];
}

/**
 * Looser check used for progressions: the essential tones (3rd, 7th and any
 * altered tones; root and perfect fifth may be left out of 4-note chords) must
 * all be present, and nothing outside chord tones + tensions may be held.
 */
export function checkChordTones(chord: Chord, held: readonly number[]): ChordToneCheck {
  const allowed = allowedPcs(chord);
  const heldPcs = new Set(held.map(midiPc));
  const wrong = held.filter((m) => !allowed.has(midiPc(m)));
  const missingPcs = essentialDegrees(chord.quality)
    .map((d) => degreePc(chord, d))
    .filter((p) => !heldPcs.has(p));
  return { complete: held.length > 0 && !wrong.length && !missingPcs.length, wrong, missingPcs };
}

/**
 * Total semitone movement between two voicings. Equal-size voicings are
 * matched voice by voice from the bottom (optimal for one dimension);
 * otherwise every note of the new voicing is matched to its nearest previous note.
 */
export function voiceLeadingDistance(from: readonly number[], to: readonly number[]): number {
  if (!from.length || !to.length) return 0;
  const a = [...from].sort((x, y) => x - y);
  const b = [...to].sort((x, y) => x - y);
  if (a.length === b.length) return a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0);
  return b.reduce((sum, x) => sum + Math.min(...a.map((y) => Math.abs(x - y))), 0);
}

/**
 * The smoothest voicing of `chord` after `previous`, among the given voicing
 * types. When `sameSize` is set only voicings with that many notes are
 * considered, so the comparison with the player's own voicing is fair.
 */
export function smoothestVoicing(
  previous: readonly number[],
  chord: Chord,
  types: VoicingType[] = VOICING_TYPES,
  sameSize?: number,
): { notes: number[]; type: VoicingType; distance: number } | null {
  let best: { notes: number[]; type: VoicingType; distance: number } | null = null;
  const prevCenter = centroid([...previous]);
  for (const type of types) {
    for (const c of voicingCandidates(chord, type, [36, 96])) {
      if (sameSize && c.notes.length !== sameSize) continue;
      if (Math.abs(centroid(c.notes) - prevCenter) > 12) continue;
      const d = voiceLeadingDistance(previous, c.notes);
      if (!best || d < best.distance) best = { notes: c.notes, type, distance: d };
    }
  }
  if (!best) {
    // Fall back to plain close position chord tones.
    const pcs = chordPcs(chord);
    const notes = stackUp(pcs, Math.max(36, Math.round(prevCenter) - 6));
    best = { notes, type: 'close', distance: voiceLeadingDistance(previous, notes) };
  }
  return best;
}

/** A smooth sequence of voicings for a list of chords (used for playback demos and backing loops). */
export function voiceLeadProgression(chords: Chord[], types: VoicingType[] = ['close', 'drop2', 'rootlessA', 'rootlessB'], start = 60): number[][] {
  const out: number[][] = [];
  let prev: number[] | null = null;
  for (const chord of chords) {
    let notes: number[];
    if (!prev) {
      const usable = types.find((t) => isVoicingAvailable(chord.quality, t));
      notes = usable ? generateVoicing(chord, usable, start) : stackUp(chordPcs(chord), start - 6);
    } else {
      const usable = types.filter((t) => isVoicingAvailable(chord.quality, t));
      const best = usable.length ? smoothestVoicing(prev, chord, usable) : null;
      notes = best ? best.notes : stackUp(chordPcs(chord), prev[0]);
      // Keep the register from drifting.
      const c = centroid(notes);
      if (c > start + 9) notes = notes.map((x) => x - 12);
      if (c < start - 9) notes = notes.map((x) => x + 12);
    }
    out.push(notes);
    prev = notes;
  }
  return out;
}

/** Root of the chord in a bass register (E1..D#2 area). */
export function bassNote(chord: Chord, low = 36): number {
  return stackUp([pcOf(chord.root)], low)[0];
}

export function fifthAbove(chord: Chord, root: number): number {
  const fifth = QUALITIES[chord.quality].tones.find((t) => t.endsWith('5')) ?? '5';
  return root + mod(degreePc(chord, fifth) - pcOf(chord.root), 12);
}

/**
 * The realisation of a voicing that best matches what the player is holding:
 * most notes already in place, then nearest in register. Used to place
 * "missing note" outlines where the player's hand is.
 */
export function closestCandidate(chord: Chord, type: VoicingType, held: readonly number[]): number[] {
  const candidates = voicingCandidates(chord, type, [36, 96]);
  if (!candidates.length) return [];
  if (!held.length) return generateVoicing(chord, type, 60);
  const heldSet = new Set(held);
  const center = centroid([...held]);
  let best = candidates[0];
  let bestScore = -Infinity;
  for (const c of candidates) {
    const matches = c.notes.filter((x) => heldSet.has(x)).length;
    const score = matches * 100 - Math.abs(centroid(c.notes) - center);
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return [...best.notes];
}
