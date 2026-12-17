import { type Chord } from '../theory/chords';
import { borrowedSources } from '../theory/diatonic';
import { type SpelledNote } from '../theory/notes';
import type { AppContextValue } from '../state/AppContext';

/**
 * "lånt fra parallell moll / mixolydisk" for chords outside the major key,
 * or null when the chord is diatonic (or not from any parallel mode).
 */
export function borrowedLabel(chord: Chord, tonic: SpelledNote, t: AppContextValue['t']): string | null {
  const sources = borrowedSources(chord, tonic);
  if (!sources.length) return null;
  const names = sources
    .slice(0, 2)
    .map((s) => (s === 'aeolian' ? t('borrowed.parallelMinor') : t(`scale.${s}`)));
  return t('borrowed.from', { modes: names.join(' / ') });
}
