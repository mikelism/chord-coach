import { type Chord, chordPcs, chordPcsWithBass } from '../theory/chords';
import type { ChordScale } from '../theory/diatonic';
import { mod, pcOf } from '../theory/notes';
import { stackUp, voiceLeadingDistance, voicingPcs } from '../theory/voicings';

export const GROOVES = ['jazzHop', 'disco', 'dreamPop'] as const;
export type Groove = (typeof GROOVES)[number];

/** Leave the root to the bass only when it's playing. Keep added 9ths and
 * 13ths inside the suggested scale (e.g. no F# over Em7 in C major). */
export function soloVoicings(chords: Chord[], scales: ChordScale[], bass: boolean): number[][] {
  let previous: number[] = [];
  return chords.map((chord, i) => {
    const tones = bass ? chordPcs(chord) : chordPcsWithBass(chord);
    const colors = voicingPcs(chord, 'rootlessA');
    const scale = scales[i].notes.map(pcOf);
    const useColors = bass && !chord.bass && colors.length > 0 && colors.every((pc) => tones.includes(pc) || scale.includes(pc));
    // Extended chord symbols list the 9th after the 7th. Put those pitch
    // classes back in ascending order before building close inversions.
    const pcs = useColors ? colors : tones.sort((a, b) => a - b);
    let best: number[] = [];
    let score = Infinity;
    // Try each inversion in a compact register. Keep semitone clusters
    // out of the low voices and let common tones ring in the same octave.
    for (let low = 49; low <= 65; low++) {
      if (!bass && chord.bass && low % 12 !== pcOf(chord.bass)) continue;
      const first = pcs.indexOf(low % 12);
      if (first < 0) continue;
      const notes = stackUp([...pcs.slice(first), ...pcs.slice(0, first)], low);
      const center = (low + notes[notes.length - 1]) / 2;
      const cost = voiceLeadingDistance(previous, notes) + Math.abs(center - 59)
        + (notes[1] - low === 1 ? 5 : 0) + (useColors && first % 2 ? 2 : 0);
      if (cost < score) {
        score = cost;
        best = notes;
      }
    }
    previous = best;
    return best;
  });
}

export type Drum = 'kick' | 'snare' | 'hat' | 'open' | 'rim';
type Hit = [offset: number, level: number, drum: Drum];
type ChordHit = [offset: number, level: number, length: number];
type BassHit = [...ChordHit, midi: number];
type Pick = [...ChordHit, voiceFromTop: number];

export interface BackingBeat {
  drums: Hit[];
  keys: ChordHit[];
  bass: BassHit[];
  picks: Pick[];
}

export interface ChordWindow {
  /** Beats elapsed since the current chord began (0 on chord change). */
  beatsIntoChord: number;
  /** Beats remaining until the next chord (including this beat, >= 1). */
  beatsLeft: number;
  /** Total beats of the current chord (defaults to beatsPerChord). */
  chordBeats?: number;
}

// Approach the next written bass from either side, staying in the current
// harmony. Consider the octave below the anchor too, e.g. Dm7 -> G1 via F1.
function nearestPickup(tones: number[], target: number) {
  const candidates = tones.map((pc) => stackUp([pc], Math.max(28, target - 6))[0]);
  return candidates.reduce((a, b) => Math.abs(a - target) <= Math.abs(b - target) ? a : b);
}

interface Pocket {
  bar: number;
  q: number;
  change: boolean;
  last: boolean;
  root: number;
  fifth: number;
  color: number;
  pickup: number;
}

function jazzHop({ drums, keys, bass, picks }: BackingBeat, pocket: Pocket, heldOverBar: boolean) {
  const { bar, q, change, last, root, fifth, color, pickup } = pocket;
  const breath = q === 3 && bar % 2 === 1;
  drums.push([0.012, [0.78, 0.46, 0.65, 0.42][q], 'hat'],
    [bar === 2 ? 0.578 : 0.565, breath ? 0.52 : [0.51, 0.68, 0.47, 0.61][q], breath ? 'open' : 'hat']);
  if (q === 0) drums.push([0, bar === 2 ? 0.77 : 1, 'kick']);
  if (q % 2) drums.push([bar === 1 ? 0.037 : 0.033, q === 1 ? 0.9 : 0.96, 'snare']);

  // Leave the downbeat clear in the middle of a held harmony.
  if (change || (q === 0 && bar === 0)) {
    keys.push([0.019, [0.91, 0.76, 0.69, 0.82][bar], [1.32, 0.94, 0.68, 1.08][bar]]);
  }
  if (change || q === 0) {
    bass.push([0.015, q === 0 ? 1 : 0.88, last ? 0.45 : q === 0 ? 1.24 : 0.86, root]);
  }

  switch (bar) {
    case 0:
      if (q === 1) {
        drums.push([0.553, 0.81, 'kick']);
        if (!change) keys.push([0.58, 0.57, 0.44]);
        if (!last && !change) bass.push([0.56, 0.69, 0.38, fifth]);
      }
      if (q === 2) {
        drums.push([0.28, 0.72, 'kick']);
        if (!change && !last) bass.push([0.29, 0.8, 0.89, color]);
      }
      break;
    case 1:
      if (q === 0) drums.push([0.813, 0.22, 'snare']);
      if (q === 1) {
        drums.push([0.805, 0.72, 'kick']);
        picks.push([0.57, 0.46, 0.42, 0]);
        if (!last && !change) bass.push([0.81, 0.61, 0.32, color]);
      }
      if (q === 2) {
        drums.push([0.56, 0.83, 'kick']);
        if (!change) keys.push([0.574, 0.63, 0.71]);
        if (!change && !last) bass.push([0.57, 0.82, 0.72, fifth]);
      }
      break;
    case 2:
      if (q === 0) drums.push([0.568, 0.64, 'kick']);
      if (q === 1) {
        drums.push([0.29, 0.35, 'rim']);
        if (!change && !last) bass.push([0.58, 0.64, 0.29, color]);
      }
      if (q === 2) {
        drums.push([0, 0.87, 'kick'], [0.81, 0.5, 'kick']);
        if (!change) {
          keys.push([0.81, 0.64, 0.41]);
          bass.push([0.014, 0.85, 0.46, root]);
        }
        if (!last && !change) bass.push([0.82, 0.61, 0.47, fifth]);
      }
      if (q === 3) picks.push([0.29, 0.38, 0.23, 1], [0.58, 0.33, 0.31, 0]);
      break;
    case 3:
      if (q === 1) drums.push([0.55, 0.78, 'kick']);
      if (q === 2) {
        drums.push([0.29, 0.23, 'snare'], [0.56, 0.8, 'kick']);
        if (!change) keys.push([0.3, 0.61, 0.35]);
        if (!change && !last) bass.push([0.56, 0.8, 0.36, fifth]);
      }
      if (q === 3) {
        drums.push([0.81, 0.32, 'snare']);
        picks.push([0.565, 0.39, 0.27, 0]);
        if (!change) bass.push([0.03, 0.68, 0.35, color]);
        if (!last && !change) bass.push([0.57, 0.62, 0.3, fifth]);
      }
  }
  // Answer a held chord just behind beat two, leaving room for the top note on the &.
  if (heldOverBar && q === 1 && !keys.length) keys.push([0.024, 0.53, 0.44]);
  if (last) bass.push([0.57, bar === 3 ? 0.74 : 0.58, 0.31, pickup]);
}

// Offbeat accents on 1& through 4&. Keep the unmarked sixteenths closed.
const discoOpenHats = [
  [null, 0.65, null, 0.72],
  [0.61, null, 0.69, null],
  [null, 0.68, null, 0.63],
  [null, 0.62, 0.75, null],
];

// One row per bar. Let the top string answer in the gaps between chops.
const discoChops: (ChordHit | null)[][] = [
  [null, [0.5, 0.83, 0.23], [0.25, 0.62, 0.15], [0.75, 0.71, 0.16]],
  [null, [0.75, 0.72, 0.17], [0.5, 0.79, 0.26], [0.25, 0.58, 0.14]],
  [null, [0.25, 0.67, 0.16], null, [0.5, 0.81, 0.22]],
  [null, [0.5, 0.8, 0.19], [0.75, 0.74, 0.16], [0.25, 0.63, 0.14]],
];

function disco({ drums, keys, bass, picks }: BackingBeat, pocket: Pocket) {
  const { bar, q, change, last, root, fifth, color, pickup } = pocket;
  const lift = bar === 3 && q === 2;
  const open = discoOpenHats[bar][q];
  drums.push([0, [1, 0.86, 0.95, 0.88][q], 'kick']);
  if (q % 2) drums.push([0.011, q === 1 ? 0.91 : 0.96, 'snare']);
  drums.push([0, q % 2 ? 0.43 : 0.59, 'hat'], [0.25, lift ? 0.55 : 0.3, 'hat'],
    [0.5, open ?? (q % 2 ? 0.53 : 0.48), open ? 'open' : 'hat'], [0.75, lift ? 0.68 : 0.4, 'hat']);
  if (lift) drums.push([0.25, 0.36, 'snare'], [0.75, 0.6, 'kick']);
  if (bar === 3 && q === 3) drums.push([0.75, 0.46, 'snare']);

  const anchor = change || q === 0;
  if (anchor) keys.push([0.008, 0.87, bar % 2 ? 0.36 : 0.43]);
  const chop = discoChops[bar][q];
  if (chop && (!anchor || chop[0] >= 0.5)) keys.push([...chop]);
  if (q === 0) picks.push([bar % 2 ? 0.5 : 0.75, 0.49, 0.13, 0]);
  if (bar === 1 && q === 1) picks.push([0.25, 0.39, 0.12, 1]);
  if (bar === 2 && q === 2) picks.push([0.25, 0.46, 0.12, 1], [0.5, 0.58, 0.15, 0]);
  if (bar === 3 && q === 3) picks.push([0.75, 0.53, 0.14, 0]);

  const octave = root + 12;
  // Trade the delayed bass attack between beats two and four.
  const delayed = q === (bar % 2 ? 1 : 3);
  const walkUp = last && bar === 3 && q === 3 && !change;
  if (anchor || q === 2) {
    bass.push([0.008, anchor ? 1 : 0.9, 0.38, root]);
  } else if (delayed) {
    bass.push([0.25, 0.61, 0.15, bar === 1 ? fifth : color]);
  } else {
    bass.push([0.01, 0.83, walkUp ? 0.35 : 0.55, root]);
  }
  if (last) {
    if (walkUp) bass.push([0.5, 0.57, 0.13, octave]);
    bass.push([0.75, 0.76, 0.18, pickup]);
  } else if (q % 2 && !change) {
    if (delayed) bass.push([0.5, 0.8, 0.29, octave]);
    else bass.push([0.75, 0.58, 0.15, q === 1 ? color : fifth]);
  } else if (lift || (bar === 2 && q === 0)) {
    bass.push([0.75, 0.76, 0.18, octave]);
  } else {
    bass.push([0.5, 0.73, 0.25, q === 2 && bar === 1 ? fifth : octave]);
  }
}

/** Offsets and gates are in quarter notes. Only schedule the current beat,
 * so live changes take effect on the next beat. The groove stays in 4/4
 * across short/odd-length loops, but the harmony always follows the chart. */
export function backingBeat(
  beat: number, beatsPerChord: number, groove: Groove, chord: Chord, next: Chord, entering = false,
  window?: ChordWindow,
): BackingBeat {
  const drums: Hit[] = [];
  const keys: ChordHit[] = [];
  const bass: BassHit[] = [];
  const picks: Pick[] = [];
  const q = beat % 4;
  const bar = Math.floor(beat / 4) % 4;
  const change = window ? window.beatsIntoChord === 0 : beat % beatsPerChord === 0;
  const left = window ? Math.max(1, window.beatsLeft) : beatsPerChord - beat % beatsPerChord;
  const chordBeats = window?.chordBeats ?? beatsPerChord;
  const root = stackUp([pcOf(chord.bass ?? chord.root)], 31)[0];
  const tones = chordPcs(chord);
  // Keep the bass inside the chord even for a b5, #5 or altered dominant.
  const fifth = root + (tones.map((pc) => mod(pc - root, 12)).find((d) => d >= 6 && d <= 8) ?? 12);
  const pattern = { drums, keys, bass, picks };

  if (groove !== 'dreamPop') {
    // Third (or suspension), alternating with the seventh where available.
    const seventh = tones.find((pc) => mod(pc - tones[0], 12) >= 10);
    const color = stackUp([bar % 2 ? seventh ?? tones[1] : tones[1]], root)[0];
    const pickup = left === 1 ? nearestPickup(tones, stackUp([pcOf(next.bass ?? next.root)], 31)[0]) : root;
    const pocket = { bar, q, change, last: left === 1, root, fifth, color, pickup };
    if (groove === 'jazzHop') {
      const into = window?.beatsIntoChord ?? beat % beatsPerChord;
      jazzHop(pattern, pocket, into > q);
    } else disco(pattern, pocket);
  } else {
    // Half-time backbeat with space for the pad to bloom.
    if (q === 0 || (q === 3 && bar % 2)) drums.push([0, q ? 0.54 : 0.83, 'kick']);
    if (q === 2) drums.push([0.028, 0.76, 'snare']);
    drums.push([0.52, q % 2 ? 0.64 : 0.42, 'open']);
    if (change || q === 0) {
      keys.push([0.01, 1, Math.min(4, left) - 0.12]);
      bass.push([0.02, 0.93, Math.min(3.4, left - 0.16), root]);
    }
    if (q === 3 && bar % 2 === 0 && chordBeats > 2) bass.push([0.52, 0.56, 0.32, fifth]);
    // Pick through the top voices with a dotted-eighth pulse.
    if (q === 0) picks.push([0.54, 0.66, 0.84, 2]);
    if (q === 1) picks.push([0.29, 0.58, 0.65, 1]);
    if (q === 2) picks.push([0.04, 0.66, 1.15, 0]);
    if (q === 2 && bar % 2) picks.push([0.79, 0.42, 0.83, 1]);
  }
  // A style change can land in the middle of a sustained chord. Pick up
  // the current harmony softly without moving the beat or doubling a hit.
  if (entering) {
    const gate = groove === 'dreamPop' ? Math.min(left, 4 - q) - 0.12 : 0.78;
    if (!keys.length || keys[0][0] >= 0.5) {
      keys.unshift([0.02, 0.79, keys.length ? keys[0][0] - 0.12 : gate]);
    }
    if (!bass.length || bass[0][0] >= 0.5) {
      bass.unshift([0.015, 0.77, bass.length ? bass[0][0] - 0.12 : gate, root]);
    }
  }
  // A short or uneven chord can end on any beat of the bar.
  for (const hit of [...keys, ...bass, ...picks]) {
    if (hit[0] + hit[2] > left) hit[2] = left - hit[0];
  }
  return pattern;
}
