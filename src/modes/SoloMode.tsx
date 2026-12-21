/**
 * Mode 5: solo over a looping progression. The backing follows the chart
 * and the player's notes are coloured as chord tone, scale tone or
 * outside (shown as tension, not as an error). Each pass through the loop
 * ends with a summary of chord tones on the strong beats.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChordSymbol } from '../components/ChordSymbol';
import { useApp } from '../state/AppContext';
import { useActiveNotes, useNoteEvents } from '../input/hooks';
import { GrooveMotif } from '../components/GrooveMotif';
import { SoloTimeline } from '../components/SoloTimeline';
import { Icon } from '../components/Icon';
import { KeyboardDock, KB_HIGH, KB_LOW } from '../components/KeyboardDock';
import type { Dot, Fill } from '../components/Keyboard';
import { chordPcsWithBass } from '../theory/chords';
import { formatRoman, progressionTokens } from '../theory/roman';
import { DEGREE_PRESETS, BORROWED_PRESETS, parseSoloProgression } from '../theory/progressions';
import { suggestScale } from '../theory/diatonic';
import { midiPc, pcOf, prettyNote } from '../theory/notes';
import { GROOVES, type Groove, soloVoicings } from '../audio/groove';
import type { SoloBacking } from '../audio/soloBacking';
import { synth, PRESETS, type PresetId } from '../audio/synth';
import { Transport } from '../audio/transport';
import {
  BEATS_PER_BAR, chordIndexAtDurations, chordSpanAt, isStrongBeat, loopIndexAtDurations,
  normalizeChordBeats, noteRole, summarizeLoop, type LoopSummary, type SoloNote,
} from '../lib/timing';
import { keyLabel } from '../lib/format';
import { borrowedLabel } from '../lib/borrowedLabel';

const COUNT_IN = BEATS_PER_BAR;
const ALL_PRESETS = [...DEGREE_PRESETS, ...BORROWED_PRESETS];

export function SoloMode() {
  const { settings, updateSection, t, key, chordName, updateStats } = useApp();
  const so = settings.solo;
  const set = useCallback((patch: Partial<typeof so>) => updateSection('solo', patch), [updateSection]);
  const active = useActiveNotes();

  const selectStyle = (groove: Groove) => {
    set({
      groove,
      // Remember a player's instrument separately for each style, including
      // the one saved before Solo had a style selector.
      styleSounds: { ...so.styleSounds, [so.groove]: so.backingPreset },
      backingPreset: so.styleSounds[groove] ?? (groove === 'dreamPop' ? 'pad' : 'ep'),
    });
  };

  const custom = so.source === 'custom';
  const preset = ALL_PRESETS.find((p) => `preset:${p.id}` === so.source) ?? DEGREE_PRESETS[1];
  const label = custom ? so.custom : preset.label;
  const chart = custom ? so.custom : preset.numerals;
  const { chords, numerals, errors, hasNumerals } = useMemo(
    () => parseSoloProgression(chart, key.tonic, so.sevenths),
    [chart, key.tonic, so.sevenths],
  );
  const scales = useMemo(() => chords.map((c) => suggestScale(c, key.tonic)), [chords, key.tonic]);
  const voicings = useMemo(() => soloVoicings(chords, scales, so.bass), [chords, scales, so.bass]);

  const durations = useMemo(
    () => normalizeChordBeats(so.chordBeats.length ? so.chordBeats : undefined, chords.length, so.beatsPerChord),
    [so.chordBeats, chords.length, so.beatsPerChord],
  );

  const editChart = (custom: string) => {
    // Count even unfinished tokens so temporarily invalid chords keep their slots.
    const chordBeats = so.chordBeats.length
      ? normalizeChordBeats(so.chordBeats, progressionTokens(custom).length, so.beatsPerChord)
      : [];
    set({ custom, chordBeats });
  };

  // Refs for the audio callback.
  const live = useRef({ chords, voicings, so, scales, durations });
  live.current = { chords, voicings, so, scales, durations };

  const transport = useRef(new Transport());
  const backing = useRef<SoloBacking | null>(null);
  const [running, setRunning] = useState(false);
  const playhead = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ beat: -COUNT_IN, chord: 0, beatInLoop: -1 });
  const loopNotes = useRef<SoloNote[]>([]);
  const lastLoop = useRef(0);
  const [summaries, setSummaries] = useState<(LoopSummary & { loop: number })[]>([]);
  const [current, setCurrent] = useState<SoloNote[]>([]);

  const stop = useCallback(() => {
    transport.current.stop();
    backing.current?.stop();
    backing.current = null;
    setRunning(false);
  }, []);
  // Stop on unmount or when the chart or its timing changes. Mix controls stay live.
  useEffect(() => stop, [stop, so.tempo, durations, chords]);
  useEffect(() => backing.current?.setMix(so.backingVolume, so.bass), [so.backingVolume, so.bass]);

  const start = () => {
    const band = synth.createSoloBacking(so.backingVolume);
    if (!band) return;
    backing.current = band;
    loopNotes.current = [];
    lastLoop.current = 0;
    setSummaries([]);
    setCurrent([]);
    setPos({ beat: -COUNT_IN, chord: 0, beatInLoop: -1 });
    const ok = transport.current.start(so.tempo, (b, time) => {
      // After a background tab wakes, don't play all the missed beats at once.
      if (time < synth.now() - 0.05) return;
      const { chords: ch, voicings: vs, so: s, durations } = live.current;
      const rel = b - COUNT_IN;
      if (rel < 0) {
        band.countIn(time, rel === -COUNT_IN);
        return;
      }
      if (ch.length) band.play(rel, time, ch, vs, { ...s, chordBeats: durations });
    });
    setRunning(ok);
  };

  // Position tracking and end-of-loop summaries.
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let lastBeat = -Infinity;
    const tick = () => {
      const b = transport.current.beatNow() - COUNT_IN;
      const beat = Math.floor(b);
      // The cursor is one beat wide. Glide within it without rendering the keyboard every frame.
      if (playhead.current) playhead.current.style.transform = `translateX(${(b - beat) * 100}%)`;
      if (beat === lastBeat) {
        raf = requestAnimationFrame(tick);
        return;
      }
      lastBeat = beat;
      const { durations } = live.current;
      const { index, loop, beatInLoop } = chordSpanAt(b, durations);
      setPos({ beat, chord: index, beatInLoop: b < 0 ? -1 : beatInLoop });
      if (loop > lastLoop.current) {
        const done = loopNotes.current.filter((x) => loopIndexAtDurations(Math.max(0, Math.round(x.beat)), durations) <= lastLoop.current);
        const rest = loopNotes.current.filter((x) => !done.includes(x));
        const summary = { ...summarizeLoop(done), loop: lastLoop.current + 1 };
        setSummaries((s) => [summary, ...s].slice(0, 8));
        if (summary.notes > 0) {
          updateStats((st) => ({
            ...st,
            solo: [{ ...summary, at: Date.now(), progression: label }, ...st.solo].slice(0, 30),
          }));
        }
        loopNotes.current = rest;
        setCurrent(rest);
        lastLoop.current = loop;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, updateStats, label]);

  // Classify every note the player starts, aligned to audible output time.
  useNoteEvents(
    (e) => {
      if (e.type !== 'on' || !transport.current.running) return;
      const beat = transport.current.beatOfTime(synth.outputTime(e.time)) - COUNT_IN;
      if (beat < -0.25) return;
      const { chords: ch, scales: sc, durations } = live.current;
      if (!ch.length) return;
      // Judge against the chord at the nearest beat, so anticipations belong to the next chord.
      const i = chordIndexAtDurations(Math.max(0, Math.round(beat)), durations);
      const role = noteRole(midiPc(e.note), chordPcsWithBass(ch[i]), sc[i].notes.map(pcOf));
      const note: SoloNote = { beat, role, strong: isStrongBeat(beat) };
      loopNotes.current = [...loopNotes.current, note];
      setCurrent(loopNotes.current);
    },
    [],
  );

  const chordIdx = running ? pos.chord : 0;
  const shownChord = chords[chordIdx] ?? null;
  const shownScale = scales[chordIdx] ?? null;
  const nextChord = chords.length > 1 ? chords[(chordIdx + 1) % chords.length] : null;

  const { fills, dots } = useMemo(() => {
    const f: Record<number, Fill> = {};
    const d: Record<number, Dot> = {};
    if (!shownChord || !shownScale) return { fills: f, dots: d };
    const cp = chordPcsWithBass(shownChord);
    const sp = shownScale.notes.map(pcOf);
    for (const m of active) f[m] = noteRole(midiPc(m), cp, sp);
    if (so.guides) {
      for (let m = KB_LOW; m <= KB_HIGH; m++) {
        const pc = midiPc(m);
        if (pc === pcOf(shownChord.root)) d[m] = 'root';
        else if (cp.includes(pc)) d[m] = 'chord';
        else if (sp.includes(pc)) d[m] = 'scale';
      }
    }
    return { fills: f, dots: d };
  }, [active, shownChord, shownScale, so.guides]);

  const latest = summaries[0];
  const live_ = summarizeLoop(current);
  const beatInBar = running && pos.beat >= 0 ? pos.beat % BEATS_PER_BAR : -1;

  return (
    <div className="mode">
      <div className="mode-body">
        <section className="panel panel-main solo-main" aria-label={`${t('mode.solo')} · ${keyLabel(key, t)}`}>
          <div className="solo-mix">
            {running ? (
              <button type="button" className="btn btn-transport" onClick={stop}>
                <Icon name="stop" /> {t('common.stop')}
              </button>
            ) : (
              <button type="button" className="btn btn-transport" onClick={start} disabled={!chords.length || !!errors.length}>
                <Icon name="play" /> {t('solo.start')}
              </button>
            )}
            <div className="beats" aria-hidden="true">
              {[0, 1, 2, 3].map((b) => (
                <span key={b} className={`beat ${beatInBar === b ? 'beat-on' : ''} ${b % 2 === 0 ? 'beat-strong' : ''}`} />
              ))}
            </div>
            {running && pos.beat < 0 && <span className="muted small">{t('prog.countIn')}</span>}
            <label className="field-inline solo-volume">
              <span className="muted">{t('solo.volume')}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={so.backingVolume}
                aria-valuetext={`${Math.round(so.backingVolume * 100)}%`}
                onChange={(e) => set({ backingVolume: Number(e.target.value) })}
              />
              <span aria-hidden="true" className="muted small">{Math.round(so.backingVolume * 100)}%</span>
            </label>
            <div className="solo-styles" role="radiogroup" aria-label={t('solo.groove')}>
              {GROOVES.map((g) => (
                <label key={g} className="style-choice">
                  <input
                    type="radio"
                    name="backing-style"
                    value={g}
                    checked={so.groove === g}
                    aria-label={t(`groove.${g}`)}
                    aria-describedby={`feel-${g}`}
                    onChange={() => selectStyle(g)}
                  />
                  <span>
                    <strong>{t(`groove.${g}`)}</strong>
                    <span id={`feel-${g}`} className="small">{t(`feel.${g}`)}</span>
                  </span>
                  <GrooveMotif groove={g} />
                </label>
              ))}
            </div>
          </div>
          {shownChord && shownScale && !errors.length ? (
            <div className="solo-now">
              <div className="solo-current">
                <div className="field-label">{t('solo.now')} <span className="roman">{formatRoman(numerals[chordIdx])}</span></div>
                <div className="target-chord"><ChordSymbol chord={shownChord} text={chordName(shownChord)} /></div>
              </div>
              <div className="solo-scale">
                <div className="field-label">{t('solo.scale')}</div>
                <div className="scale-name">
                  {prettyNote(shownScale.root)} {t(`scale.${shownScale.scale}`)}
                </div>
                <div className="scale-notes">
                  {shownScale.notes.map((note) => (
                    <span key={prettyNote(note)}>{prettyNote(note)}</span>
                  ))}
                </div>
                {borrowedLabel(shownChord, key.tonic, t) && <span className="borrowed-tag">{borrowedLabel(shownChord, key.tonic, t)}</span>}
              </div>
              {nextChord && (
                <div className="solo-next">
                  <div className="field-label">{t('solo.next')}</div>
                  <div className="next-chord"><ChordSymbol chord={nextChord} text={chordName(nextChord)} /></div>
                </div>
              )}
            </div>
          ) : (
            <p className="feedback">{errors.length ? t('prog.parseError', { tokens: errors.join(' ') }) : t('prog.empty')}</p>
          )}
          {!!chords.length && !errors.length && (
            <SoloTimeline
              chords={chords}
              numerals={numerals}
              durations={durations}
              currentChord={chordIdx}
              beatInLoop={running ? pos.beatInLoop : -1}
              playheadRef={playhead}
              onChangeBeats={(index, beats) => set({ chordBeats: durations.map((n, i) => i === index ? beats : n) })}
              onReset={() => set({ chordBeats: [] })}
            />
          )}
          <div className="solo-feedback">
            <span className="legend">
              {so.guides && <span className="legend-item legend-root">{t('solo.root')}</span>}
              <span className="legend-item legend-chord">{t('solo.chordTone')}</span>
              <span className="legend-item legend-scale">{t('solo.scaleTone')}</span>
              <span className="legend-item legend-outside">{t('solo.outside')}</span>
            </span>
            {running && (
              <span className="muted small">
                {t('solo.liveStats', {
                  notes: live_.notes,
                  pct: live_.strongChordTonePct ?? '–',
                })}
              </span>
            )}
          </div>
        </section>

        <section className="panel setup solo-setup">
          <h2 className="panel-title"><Icon name="settings" /> {t('solo.settings')}</h2>
          <label className="field">
            <span className="field-label">{t('prog.progression')}</span>
            <select value={so.source} onChange={(e) => set({ source: e.target.value, chordBeats: [] })}>
              <optgroup label={t('mode.progressions')}>
                {DEGREE_PRESETS.map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t('mode.borrowed')}>
                {BORROWED_PRESETS.map((p) => (
                  <option key={p.id} value={`preset:${p.id}`}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              <option value="custom">{t('prog.custom')}</option>
            </select>
          </label>
          {custom && (
            <div className="field">
              <label className="field-label" htmlFor="solo-chart">{t('solo.customLabel')}</label>
              <input id="solo-chart" type="text" value={so.custom} spellCheck={false} aria-invalid={!!errors.length}
                aria-describedby="solo-chart-hint" onChange={(e) => editChart(e.target.value)} />
              <span className="hint" id="solo-chart-hint">{t('solo.customHint')}</span>
            </div>
          )}
          <div className="row timing">
            <label className="field-inline">
              <span className="muted">{t('common.tempo')}</span>
              <input
                type="number"
                min={40}
                max={240}
                value={so.tempo}
                className="num"
                onChange={(e) => set({ tempo: Math.min(240, Math.max(40, Number(e.target.value) || 90)) })}
              />
              <span className="muted">BPM</span>
            </label>
            <label className="field-inline">
              <span className="muted">{t('prog.beatsPerChord')}</span>
              <select value={so.beatsPerChord} onChange={(e) => set({ beatsPerChord: Number(e.target.value), chordBeats: [] })}>
                {[2, 4, 8].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="row switches">
            {hasNumerals && (
              <label className="toggle">
                <input type="checkbox" checked={so.sevenths} onChange={(e) => set({ sevenths: e.target.checked })} />
                <span>{t(custom ? 'solo.sevenths' : 'common.sevenths')}</span>
              </label>
            )}
            <label className="toggle">
              <input type="checkbox" checked={so.bass} onChange={(e) => set({ bass: e.target.checked })} />
              <span>{t('solo.bass')}</span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={so.drums} onChange={(e) => set({ drums: e.target.checked })} />
              <span>{t('solo.drums')}</span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={so.guides} onChange={(e) => set({ guides: e.target.checked })} />
              <span>{t('solo.guides')}</span>
            </label>
          </div>
          <div className="row">
            <label className="field-inline">
              <span className="muted">{t('solo.backing')}</span>
              <select value={so.backingPreset} onChange={(e) => set({ backingPreset: e.target.value as PresetId })}>
                {PRESETS.map((p) => (
                  <option key={p} value={p}>
                    {t(`preset.${p}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="hint">{t('solo.hint')}</p>
        </section>

        <section className="panel solo-summary">
          <h2 className="panel-title"><Icon name="stats" /> {t('solo.summaryTitle')}</h2>
          {latest ? (
            <details>
              <summary>
                {t('solo.loopN', { n: latest.loop })}{' '}
                {latest.strongChordTonePct === null
                  ? t('solo.noStrong', { notes: latest.notes })
                  : t('solo.latest', { pct: latest.strongChordTonePct, strong: latest.strongChordTones, total: latest.strongNotes })}
              </summary>
              <ul className="summaries">
                {summaries.map((s) => (
                  <li key={s.loop}>
                    <strong>{t('solo.loopN', { n: s.loop })}</strong>{' '}
                    {s.strongChordTonePct === null
                      ? t('solo.noStrong', { notes: s.notes })
                      : t('solo.summary', {
                          pct: s.strongChordTonePct,
                          strong: s.strongChordTones,
                          total: s.strongNotes,
                          chord: s.chordTones,
                          scale: s.scaleTones,
                          outside: s.outside,
                        })}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className="muted small">{t('solo.noSummary')}</p>
          )}
        </section>
      </div>
      <KeyboardDock fills={fills} dots={dots} />
    </div>
  );
}
