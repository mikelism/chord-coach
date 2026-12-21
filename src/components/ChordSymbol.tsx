import type { Chord } from '../theory/chords';

/** Keep the written symbol as a single text run. CSS enlarges the initial
 * letter so the quality sits high. Only a true bass (unlike 6/9) drops down. */
export function ChordSymbol({ chord, text }: { chord: Chord; text: string }) {
  const slash = chord.bass ? text.lastIndexOf('/') : -1;
  return (
    <span className="chord-symbol">
      <span className="chord-root">{slash < 0 ? text : text.slice(0, slash)}</span>
      {slash >= 0 && <span className="chord-bass">{text.slice(slash)}</span>}
    </span>
  );
}
