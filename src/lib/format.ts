import { type Key, keyName } from '../theory/scales';
import { prettify, prettyNote, type SpelledNote } from '../theory/notes';
import { type QualityId } from '../theory/chords';
import { type VoicingType, voicingDegrees } from '../theory/voicings';
import type { AppContextValue } from '../state/AppContext';

type T = AppContextValue['t'];

/** "C-dur" / "A-moll" (no), "C major" / "A minor" (en). */
export function keyLabel(key: Key, t: T): string {
  const note = prettify(keyName({ ...key, mode: 'major' }));
  return t(key.mode === 'major' ? 'key.majorName' : 'key.minorName', { note });
}

export function voicingLabel(type: VoicingType, t: T): string {
  return t(`voicing.${type}`);
}

/** Degree formula of a voicing, e.g. "3-5-7-9", "♭7-9-♭3-5". */
export function degreeFormula(quality: QualityId, type: VoicingType): string {
  return voicingDegrees(quality, type).map(prettyDegree).join('-');
}

export function prettyDegree(d: string): string {
  return d.replace(/^bb/, '\u{1D12B}').replace(/^b/, '\u266D').replace(/^#/, '\u266F');
}

export function joinNotes(notes: SpelledNote[]): string {
  return notes.map(prettyNote).join('-');
}

/** "C", "C og E", "C, E og G" (and/og from the dictionary). */
export function listJoin(items: string[], t: T): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${t('common.and')} ${items[items.length - 1]}`;
}

export function formatMs(ms: number, lang: 'no' | 'en' = 'en'): string {
  const seconds = (ms / 1000).toFixed(1);
  return `${lang === 'no' ? seconds.replace('.', ',') : seconds} s`;
}
