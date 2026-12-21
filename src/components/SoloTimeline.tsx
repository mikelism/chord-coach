import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from 'react';
import { BEATS_PER_BAR, MAX_CHORD_BEATS, MIN_CHORD_BEATS, chordStarts, totalLoopBeats } from '../lib/timing';
import { useApp } from '../state/AppContext';
import type { Chord } from '../theory/chords';
import { formatRoman, type RomanChord } from '../theory/roman';
import { ChordSymbol } from './ChordSymbol';

interface TimelineProps {
  chords: readonly Chord[];
  numerals: readonly RomanChord[];
  durations: readonly number[];
  currentChord: number;
  beatInLoop: number;
  playheadRef: Ref<HTMLDivElement>;
  onChangeBeats: (index: number, beats: number) => void;
  onReset: () => void;
}

interface Drag {
  index: number;
  pointerId: number;
  startX: number;
  initialBeats: number;
  pxPerBeat: number;
}

interface Segment {
  index: number;
  offset: number;
  width: number;
  first: boolean;
  last: boolean;
}

function splitRows(durations: readonly number[], rowBeats: number) {
  const rows: Segment[][] = [];
  chordStarts(durations).forEach((start, index) => {
    const end = start + durations[index];
    for (let beat = start; beat < end;) {
      const row = Math.floor(beat / rowBeats);
      const offset = beat % rowBeats;
      const width = Math.min(rowBeats - offset, end - beat);
      rows[row] ??= [];
      rows[row].push({ index, offset, width, first: beat === start, last: beat + width === end });
      beat += width;
    }
  });
  return rows;
}

function clamp(beats: number) {
  return Math.max(MIN_CHORD_BEATS, Math.min(MAX_CHORD_BEATS, beats));
}

interface RulerProps {
  base: number;
  rowBeats: number;
  activeBeat: number;
  total: number;
}

function BarRuler({ base, rowBeats, activeBeat, total }: RulerProps) {
  const { t } = useApp();
  return (
    <div className="timeline-ruler">
      {Array.from({ length: rowBeats / BEATS_PER_BAR }, (_, bar) => {
        const start = base + bar * BEATS_PER_BAR;
        return (
          <div className="timeline-bar" key={bar} data-unused={start >= total}>
            <strong>{t('timeline.barNumber', { n: start / BEATS_PER_BAR + 1 })}</strong>
            {[1, 2, 3, 4].map((n) => (
              <span key={n} className="timeline-tick" aria-current={activeBeat === start + n - 1 ? 'step' : undefined}>
                {n}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function SoloTimeline({
  chords, numerals, durations, currentChord, beatInLoop, playheadRef, onChangeBeats, onReset,
}: TimelineProps) {
  const { t, settings, chordName } = useApp();
  const timeline = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [rowBeats, setRowBeats] = useState(4 * BEATS_PER_BAR);
  const focusIndex = useRef<number | null>(null);

  useEffect(() => {
    const mobile = window.matchMedia?.('(max-width: 640px)');
    if (!mobile) return;
    const resize = () => setRowBeats((mobile.matches ? 2 : 4) * BEATS_PER_BAR);
    resize();
    mobile.addEventListener('change', resize);
    return () => mobile.removeEventListener('change', resize);
  }, []);

  // A keyboard resize can move the slider into a different row, replacing its DOM node.
  useLayoutEffect(() => {
    if (focusIndex.current === null) return;
    timeline.current?.querySelector<HTMLElement>(`[data-slider="${focusIndex.current}"]`)?.focus();
    focusIndex.current = null;
  }, [durations]);

  const rows = useMemo(() => splitRows(durations, rowBeats), [durations, rowBeats]);
  const barCount = useMemo(() => new Intl.NumberFormat(settings.lang === 'no' ? 'nb' : 'en'), [settings.lang]);
  const total = totalLoopBeats(durations);
  const hasCustomLengths = durations.some((n) => n !== settings.solo.beatsPerChord);
  const bars = (beats: number) => t(beats === BEATS_PER_BAR ? 'timeline.bar' : 'timeline.bars', {
    n: barCount.format(beats / BEATS_PER_BAR),
  });
  const beats = (n: number) => t(n === 1 ? 'timeline.beat' : 'timeline.beats', { n });

  function beginDrag(e: PointerEvent, index: number) {
    if (drag || e.button !== 0) return;
    const track = e.currentTarget.closest('.timeline-track')!;
    const pxPerBeat = track.getBoundingClientRect().width / rowBeats;
    if (!pxPerBeat) return;
    // Keep capture on the stable parent when a handle crosses a row boundary.
    timeline.current?.setPointerCapture?.(e.pointerId);
    setDrag({ index, pointerId: e.pointerId, startX: e.clientX, initialBeats: durations[index], pxPerBeat });
  }

  function moveDrag(e: PointerEvent) {
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = clamp(drag.initialBeats + Math.round((e.clientX - drag.startX) / drag.pxPerBeat));
    if (next !== durations[drag.index]) onChangeBeats(drag.index, next);
  }

  function endDrag(e: PointerEvent) {
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setDrag(null);
  }

  function resizeByKey(e: KeyboardEvent, index: number) {
    const length = durations[index];
    const step = e.shiftKey ? BEATS_PER_BAR : 1;
    let next: number;
    switch (e.key) {
      case 'ArrowRight': next = length + step; break;
      case 'ArrowLeft': next = length - step; break;
      case 'ArrowUp': next = length + 1; break;
      case 'ArrowDown': next = length - 1; break;
      case 'Home': next = MIN_CHORD_BEATS; break;
      case 'End': next = MAX_CHORD_BEATS; break;
      default: return;
    }
    e.preventDefault();
    if (clamp(next) !== length) {
      focusIndex.current = index;
      onChangeBeats(index, clamp(next));
    }
  }

  const activeBeat = Math.floor(beatInLoop);
  const percent = (n: number) => `${100 * n / rowBeats}%`;
  return (
    <div className="solo-timeline" ref={timeline} data-flush={total % rowBeats === 0}
      onPointerMove={moveDrag} onPointerUp={endDrag}
      onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
      <div className="timeline-header">
        <strong className="timeline-meter">4/4</strong>
        <span className="timeline-total" data-bar-aligned={total % BEATS_PER_BAR === 0}>
          {bars(total)} · {beats(total)}
        </span>
        <span className="timeline-hint muted">{t('timeline.hint')}</span>
        {hasCustomLengths && (
          <button type="button" className="btn btn-small btn-ghost" onClick={onReset}>{t('timeline.reset')}</button>
        )}
      </div>
      {rows.map((segments, row) => {
        const base = row * rowBeats;
        const remaining = total - base;
        const cursor = activeBeat - base;
        const handle = drag && segments.find((segment) => segment.index === drag.index && segment.last);
        return (
          <div className="timeline-row" key={row}>
            <BarRuler base={base} rowBeats={rowBeats} activeBeat={activeBeat} total={total} />
            <div className="timeline-track" style={{ gridTemplateColumns: `repeat(${rowBeats}, minmax(0, 1fr))` }}>
              {segments.map(({ index, offset, width, first, last }) => {
                const name = chordName(chords[index]);
                const length = durations[index];
                const dragging = drag?.index === index;
                const end = offset + width;
                const aligned = end % BEATS_PER_BAR === 0;
                return (
                  <div key={index} title={name} style={{ gridColumn: `${offset + 1} / span ${width}` }}
                    className={`timeline-chord ${first ? 'chord-card' : 'timeline-continuation'}${currentChord === index ? ' chord-card-current' : ''}`}
                    data-dragging={dragging} data-final={last} data-bar-aligned={last && aligned}>
                    {first ? (
                      <>
                        <span className="roman">{formatRoman(numerals[index])}</span>
                        <span className="chord-name"><ChordSymbol chord={chords[index]} text={name} /></span>
                        <span className="timeline-len" aria-hidden="true">{length}</span>
                      </>
                    ) : <span aria-hidden="true">↳</span>}
                    {last && (
                      <div className="timeline-handle" role="slider" tabIndex={0} data-slider={index}
                        data-bar-aligned={aligned} aria-label={t('timeline.length', { chord: name })}
                        aria-valuemin={MIN_CHORD_BEATS} aria-valuemax={MAX_CHORD_BEATS}
                        aria-valuenow={length} aria-valuetext={`${beats(length)} (${bars(length)})`}
                        onKeyDown={(e) => resizeByKey(e, index)} onPointerDown={(e) => beginDrag(e, index)} />
                    )}
                  </div>
                );
              })}
              {remaining < rowBeats && (
                <div className="timeline-unused" aria-hidden="true" style={{ gridColumn: `${remaining + 1} / -1` }} />
              )}
              {remaining <= rowBeats && (
                <svg className="timeline-repeat" aria-hidden="true" viewBox="0 0 15 20"
                  style={{ left: percent(remaining) }}>
                  <path fill="currentColor" d="M7 0h1.5v20H7zM11 0h4v20h-4z" />
                  <circle cx="2.5" cy="6" r="2" fill="currentColor" />
                  <circle cx="2.5" cy="14" r="2" fill="var(--signal)" />
                </svg>
              )}
              {handle && (
                <span className="timeline-tooltip" data-bar-aligned={(handle.offset + handle.width) % BEATS_PER_BAR === 0}
                  style={{ left: `clamp(5.5rem, ${percent(handle.offset + handle.width)}, 100% - 5.5rem)` }}>
                  {beats(durations[handle.index])} · {bars(durations[handle.index])}
                </span>
              )}
              {cursor >= 0 && cursor < rowBeats && (
                <div className="timeline-cursor" aria-hidden="true">
                  <div className="timeline-playhead" ref={playheadRef} style={{ left: percent(cursor), width: percent(1) }} />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
