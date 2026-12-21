import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Keyboard, type Fill, type Outline, type Dot } from './Keyboard';
import { noteBus } from '../input/noteBus';
import { useActiveNotes } from '../input/hooks';
import { useApp } from '../state/AppContext';
import { midiPc } from '../theory/notes';
import { computerLabels, MIN_BASE, MAX_BASE, KEY_OFFSETS } from '../input/computerKeyboard';

export const KB_LOW = 36; // C2
export const KB_HIGH = 96; // C7 (61 keys)

interface Props {
  fills?: Record<number, Fill>;
  outlines?: Record<number, Outline>;
  dots?: Record<number, Dot>;
}

/** Keyboard plus its toolbar: latch, clear, note names, computer-keyboard octave. */
export function KeyboardDock({ fills, outlines, dots }: Props) {
  const { settings, update, t, pcName } = useApp();
  const active = useActiveNotes();
  const latch = settings.latch;

  const onPress = useCallback(
    (midi: number, velocity: number) => {
      if (latch && noteBus.isHeld(midi)) noteBus.noteOff(midi);
      else noteBus.noteOn(midi, velocity, 'screen');
    },
    [latch],
  );
  const onRelease = useCallback(
    (midi: number) => {
      if (!latch) noteBus.noteOff(midi);
    },
    [latch],
  );

  const labels = useMemo(() => {
    if (!settings.showNames) return {};
    const out: Record<number, string> = {};
    for (const m of active) out[m] = pcName(midiPc(m));
    if (fills) for (const m of Object.keys(fills)) out[Number(m)] = pcName(midiPc(Number(m)));
    if (outlines) for (const m of Object.keys(outlines)) out[Number(m)] = pcName(midiPc(Number(m)));
    return out;
  }, [active, fills, outlines, settings.showNames, pcName]);

  const maxOffset = Math.max(...Object.values(KEY_OFFSETS));
  const base = settings.computerBase;
  const computer = settings.inputMode === 'computer';
  const shortcuts = useMemo(
    () => (computer ? computerLabels(base, settings.lang) : undefined),
    [computer, base, settings.lang],
  );
  const octaveName = `C${Math.floor(base / 12) - 1}`;

  // On narrow screens the piano can pan independently of the page. Follow
  // the shortcut octave when it moves, without disturbing manual scrolling.
  const keybed = useRef<HTMLDivElement>(null);
  const anchor = computer ? base : 60;
  useLayoutEffect(() => {
    const bed = keybed.current;
    if (!bed || typeof ResizeObserver === 'undefined') return;
    const keyboard = bed.querySelector('svg');
    if (!keyboard) return;
    const observer = new ResizeObserver(() => {
      // The key shapes stretch to fill the dock. Undo that stretch for the
      // printed legends and the round guide dots.
      const matrix = keyboard.getScreenCTM();
      if (matrix?.a) keyboard.style.setProperty('--legend-scale', String(matrix.d / matrix.a));
      const key = bed.querySelector(`[data-midi="${anchor}"]`);
      if (key && bed.scrollWidth > bed.clientWidth) {
        bed.scrollLeft += key.getBoundingClientRect().left - bed.getBoundingClientRect().left - bed.clientWidth * 0.15;
      }
    });
    observer.observe(keyboard);
    return () => observer.disconnect();
  }, [anchor]);

  function pan(octaves: number) {
    const bed = keybed.current;
    if (!bed) return;
    const [first, second] = bed.querySelectorAll('.octave-label');
    const octaveWidth = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
    bed.scrollLeft += octaves * octaveWidth;
  }

  return (
    <section className="dock" aria-label={t('keyboard.title')}>
      <div className="dock-bar">
        <label className="toggle">
          <input type="checkbox" checked={latch} onChange={(e) => update({ latch: e.target.checked })} />
          <span>{t('keyboard.latch')}</span>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={settings.showNames} onChange={(e) => update({ showNames: e.target.checked })} />
          <span>{t('keyboard.names')}</span>
        </label>
        <button type="button" className="btn btn-small" onClick={() => noteBus.clear()}>
          {t('keyboard.clear')}
        </button>
        <span className="dock-spacer" />
        {computer ? (
          <>
            <span className={`dock-hint ${noteBus.isPedalDown() ? 'good-text' : ''}`}>
              <kbd>{t('keyboard.space')}</kbd> {t('keyboard.pedal')}
            </span>
            <span className="dock-octave">
              {t('keyboard.octave')}
              <button type="button" className="btn btn-small" disabled={base <= MIN_BASE}
                aria-label={t('keyboard.octaveDown')} onClick={() => update({ computerBase: base - 12 })}>
                Z −
              </button>
              <strong>{octaveName}</strong>
              <button type="button" className="btn btn-small" disabled={base >= MAX_BASE}
                aria-label={t('keyboard.octaveUp')} onClick={() => update({ computerBase: base + 12 })}>
                X +
              </button>
            </span>
          </>
        ) : (
          <>
            <span className="muted">{t('keyboard.touch')}</span>
            {noteBus.isPedalDown() && <span className="good-text">{t('keyboard.pedal')}</span>}
          </>
        )}
      </div>
      <div className="piano">
        <button type="button" className="pan-keyboard" aria-label={t('keyboard.lower')} onClick={() => pan(-1)}>‹</button>
        <div className="keybed" ref={keybed}>
          <Keyboard
            low={computer ? Math.min(base, KB_LOW) : KB_LOW}
            high={computer ? Math.max(base + maxOffset, KB_HIGH) : KB_HIGH}
            active={active}
            fills={fills}
            outlines={outlines}
            dots={dots}
            labels={labels}
            shortcuts={shortcuts}
            onPress={onPress}
            onRelease={onRelease}
            ariaLabel={t('keyboard.title')}
          />
        </div>
        <button type="button" className="pan-keyboard" aria-label={t('keyboard.higher')} onClick={() => pan(1)}>›</button>
      </div>
    </section>
  );
}
