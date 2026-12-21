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
  beatsIntoChord: number;
  beatsLeft: number;
  chordBeats?: number;
}

/** Offsets and gates are in quarter notes. Only schedule the current beat,
 * so live changes take effect on the next beat. The groove stays in 4/4
 * across short/odd-length loops, but the harmony always follows the chart. */
export function backingBeat(
  beat: number, beatsPerChord: number, groove: Groove, chord: Chord, next: Chord, entering = false, window?: ChordWindow,
): BackingBeat {
  const drums: Hit[] = [];
  const keys: ChordHit[] = [];
  const bass: BassHit[] = [];
  const picks: Pick[] = [];
  const q = beat % 4;
  const bar = Math.floor(beat / 4) % 4;
  const change = (window?.beatsIntoChord ?? beat % beatsPerChord) === 0;
  const left = window?.beatsLeft ?? beatsPerChord - beat % beatsPerChord;
  const root = stackUp([pcOf(chord.bass ?? chord.root)], 31)[0];
  const octave = root + 12;
  const tones = chordPcs(chord);
  // Keep the bass inside the chord even for a b5, #5 or altered dominant.
  const fifth = root + (tones.map((pc) => mod(pc - root, 12)).find((d) => d >= 6 && d <= 8) ?? 12);
  const target = stackUp([pcOf(next.bass ?? next.root)], 31)[0];
  const pickup = [root, fifth, octave].sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];

  if (groove === 'jazzHop') {
    // Late snare, swung hats and a different kick answer every other bar.
    drums.push([0.012, q % 2 ? 0.46 : 0.64, 'hat'], [0.565, q === 3 ? 0.74 : 0.88, 'hat']);
    if (q === 0 && bar % 2) drums.push([0.81, 0.39, 'hat']);
    if (q === 3 && bar === 2) drums.push([0.28, 0.35, 'hat']);
    if (q === 0) drums.push([0, 1, 'kick']);
    if (q % 2) drums.push([0.032, q === 1 ? 0.94 : 1, 'snare']);
    if (q === 1) drums.push([0.555, 0.82, 'kick']);
    if (q === 2) {
      drums.push([bar % 2 ? 0.555 : 0.28, 0.74, 'kick']);
      if (bar % 2) drums.push([0.29, 0.22, 'snare']);
    }
    if (q === 3 && bar === 3) drums.push([0.805, 0.34, 'snare']);

    if (change || q === 0) {
      keys.push([0.019, 1, bar % 2 ? 1.15 : 1.38]);
      bass.push([0.015, 1, 1.29, root]);
    } else if (q === 2) {
      keys.push([bar % 2 ? 0.57 : 0.04, 0.74, 0.81]);
      bass.push([bar % 2 ? 0.56 : 0.29, 0.85, 0.83, bar % 2 ? fifth : root]);
    }
    if (q === 1 && left > 1) bass.push([0.56, 0.66, 0.32, bar % 2 ? octave : fifth]);
    if (q === 1 && bar === 1) picks.push([0.56, 0.4, 0.37, 0]);
    if (q === 3 && bar === 0) keys.push([0.565, 0.53, 0.29]);
    if (q === 3 && bar === 2) picks.push([0.29, 0.39, 0.24, 1], [0.57, 0.33, 0.3, 0]);
    if (left === 1 && bar % 2) bass.push([0.57, 0.62, 0.29, pickup]);
  } else if (groove === 'disco') {
    drums.push([0, q === 0 ? 1 : 0.82, 'kick'], [0.505, 0.79, 'open']);
    if (q % 2) drums.push([0.014, 0.91, 'snare']);
    if (q === 2 || (q === 3 && bar % 2)) drums.push([0.765, 0.52, 'hat']);

    if (change || q === 0) keys.push([0.008, 0.91, 0.61]);
    if (q % 2) keys.push([0.51, q === 1 ? 0.9 : 0.7, q === 1 ? 0.34 : 0.2]);
    if (q === 2 && !change) keys.push([0.26, 0.67, 0.39]);
    if (q === 0 || q === 2) picks.push([0.755, 0.38, 0.16, q === 0 ? 0 : 1]);
    if (q === 3 && bar % 2) keys.push([0.77, 0.48, 0.15]);
    if (q === 1 && bar % 2) {
      bass.push([0.255, 0.65, 0.16, fifth], [0.51, 0.84, 0.32, left === 1 ? pickup : octave]);
    } else if (q === 3 && bar % 2 === 0) {
      bass.push([0.01, 0.87, 0.54, root], [0.76, 0.63, 0.17, pickup]);
    } else {
      bass.push([0.01, q % 2 ? 0.78 : 1, 0.37, root]);
      bass.push([0.51, 0.7, 0.29, left === 1 ? pickup : q === 2 ? fifth : octave]);
    }
  } else {
    // Half-time backbeat with space for the pad to bloom.
    if (q === 0 || (q === 3 && bar % 2)) drums.push([0, q ? 0.54 : 0.83, 'kick']);
    if (q === 2) drums.push([0.028, 0.76, 'snare']);
    drums.push([0.52, q % 2 ? 0.64 : 0.42, 'open']);
    if (change || q === 0) {
      keys.push([0.01, 1, Math.min(4, left) - 0.12]);
      bass.push([0.02, 0.93, Math.min(3.4, left - 0.16), root]);
    }
    if (q === 3 && bar % 2 === 0 && beatsPerChord > 2) bass.push([0.52, 0.56, 0.32, fifth]);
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
  return { drums, keys, bass, picks };
}
