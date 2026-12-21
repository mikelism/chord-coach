/**
 * Modes 3 and 4: progressions by scale degree and borrowed chords (modal
 * interchange). The player plays each chord; we check the chord tones and
 * report voice-leading movement against the previous chord, suggesting a
 * smoother voicing when there is one.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChordSymbol } from '../components/ChordSymbol';
import { useApp } from '../state/AppContext';
import { useActiveNotes } from '../input/hooks';
import { Icon } from '../components/Icon';
import { KeyboardDock } from '../components/KeyboardDock';
import type { Fill, Outline } from '../components/Keyboard';
import { type Chord, chordToneNames } from '../theory/chords';
import { type RomanChord, parseProgression, romanToChord, withSeventh, formatRoman } from '../theory/roman';
import {
  DEGREE_PRESETS,
  BORROWED_PRESETS,
  BORROWED_CHORDS,
  type BorrowedId,
  mixInBorrowed,
  borrowedNumeral,
} from '../theory/progressions';
import { type VoicingType, checkChordTones, smoothestVoicing, voiceLeadingDistance, voiceLeadProgression, bassNote } from '../theory/voicings';
import { midiPc, prettify } from '../theory/notes';
import { moveOnCircle } from '../theory/scales';
import { recognizeSymbol } from '../theory/recognize';
import { synth } from '../audio/synth';
import { Transport } from '../audio/transport';
import { borrowedLabel } from '../lib/borrowedLabel';
import { keyLabel, listJoin, voicingLabel } from '../lib/format';
import type { ProgSettings, Walk } from '../state/settings';

const STABLE_MS = 160;
const COUNT_IN_BEATS = 4;

type Status = 'pending' | 'correct' | 'missed';

interface ChordResult {
  status: Status;
  firstTry: boolean;
  voicing: number[];
  movement: number | null;
  suggestion: { notes: number[]; distance: number; type: VoicingType } | null;
}

const freshResults = (count: number): ChordResult[] =>
  Array.from({ length: count }, () => ({ status: 'pending', firstTry: true, voicing: [], movement: null, suggestion: null }));

interface Props {
  variant: 'progressions' | 'borrowed';
}

export function ProgressionTrainer({ variant }: Props) {
  const { settings, updateSection, t, key, setKey, chordName, pcName, spell, updateStats } = useApp();
  const section = variant === 'progressions' ? 'prog' : 'borrowed';
  const ps: ProgSettings = settings[section];
  const set = useCallback((patch: Partial<ProgSettings>) => updateSection(section, patch), [updateSection, section]);
  const presets = variant === 'progressions' ? DEGREE_PRESETS : BORROWED_PRESETS;
  const active = useActiveNotes();

  // ----- progression source -----
  const mixBase = DEGREE_PRESETS.find((p) => p.id === ps.mixBase) ?? DEGREE_PRESETS[0];
  const [mixed, setMixed] = useState<RomanChord[]>(() => mixInBorrowed(parseProgression(mixBase.numerals).chords, ps.enabled));
  const regenerate = useCallback(
    (enabled = ps.enabled, base = mixBase) => setMixed(mixInBorrowed(parseProgression(base.numerals).chords, enabled)),
    [ps.enabled, mixBase],
  );

  const { numerals, errors } = useMemo(() => {
    if (ps.source === 'custom') {
      const parsed = parseProgression(ps.custom);
      return { numerals: parsed.chords, errors: parsed.errors };
    }
    if (ps.source === 'mix' && variant === 'borrowed') return { numerals: mixed, errors: [] as string[] };
    const id = ps.source.replace(/^preset:/, '');
    const preset = presets.find((p) => p.id === id) ?? presets[0];
    return { numerals: parseProgression(preset.numerals).chords, errors: [] as string[] };
  }, [ps.source, ps.custom, mixed, presets, variant]);

  const effective = useMemo(() => numerals.map((rc) => (ps.sevenths ? withSeventh(rc) : rc)), [numerals, ps.sevenths]);
  const chords: Chord[] = useMemo(() => effective.map((rc) => romanToChord(rc, key.tonic)), [effective, key.tonic]);
  const progKey = chords.map((c) => chordToneNames(c).join('')).join('|');

  // ----- round state -----
  const [idx, setIdx] = useState(0);
  const [results, setResults] = useState<ChordResult[]>(() => freshResults(chords.length));
  const [roundDone, setRoundDone] = useState(false);
  const [armed, setArmed] = useState(true);
  const lastSolvedNotes = useRef('');
  const resultsRef = useRef(results);
  resultsRef.current = results;

  const resetRound = useCallback(() => {
    setIdx(0);
    setResults(freshResults(chords.length));
    setRoundDone(false);
  }, [chords.length]);

  useEffect(() => {
    resetRound();
  }, [progKey, resetRound]);

  const current = chords[idx] ?? null;
  const check = current && armed ? checkChordTones(current, active) : null;

  useEffect(() => {
    if (!armed && active.join(',') !== lastSolvedNotes.current) setArmed(true);
  }, [active, armed]);

  // Wrong notes cost the first-try flag once they are actually held (not a legato overlap).
  const hasWrong = !!check && check.wrong.length > 0;
  useEffect(() => {
    if (!hasWrong || !resultsRef.current[idx]?.firstTry) return;
    const timer = window.setTimeout(() => {
      setResults((rs) => rs.map((r, i) => (i === idx ? { ...r, firstTry: false } : r)));
    }, STABLE_MS);
    return () => window.clearTimeout(timer);
  }, [hasWrong, active, idx]);

  const walkKey = useCallback(
    (walk: Walk) => {
      if (walk === 'off') return;
      setKey(moveOnCircle(key, walk === 'fourths' ? -1 : 1));
    },
    [key, setKey],
  );

  const finishRound = useCallback(
    (final: ChordResult[]) => {
      setRoundDone(true);
      updateStats((s) => ({
        ...s,
        progressions: {
          rounds: s.progressions.rounds + 1,
          chords: s.progressions.chords + final.length,
          firstTry: s.progressions.firstTry + final.filter((r) => r.status === 'correct' && r.firstTry).length,
        },
      }));
    },
    [updateStats],
  );

  const solveCurrent = useCallback(
    (notes: number[]) => {
      if (!current) return;
      const prev = idx > 0 ? resultsRef.current[idx - 1] : null;
      const prevVoicing = prev && prev.voicing.length ? prev.voicing : null;
      const movement = prevVoicing ? voiceLeadingDistance(prevVoicing, notes) : null;
      let suggestion: ChordResult['suggestion'] = null;
      if (prevVoicing && movement !== null) {
        const best = smoothestVoicing(prevVoicing, current, undefined, notes.length);
        if (best && best.distance < movement) suggestion = { notes: best.notes, distance: best.distance, type: best.type };
      }
      const next = resultsRef.current.map((r, i) =>
        i === idx ? { ...r, status: 'correct' as Status, voicing: notes, movement, suggestion } : r,
      );
      setResults(next);
      lastSolvedNotes.current = notes.join(',');
      return next;
    },
    [current, idx],
  );

  // ----- wait mode: advance when the chord is right -----
  useEffect(() => {
    if (ps.inTempo || roundDone || !current || !armed || !active.length) return;
    const timer = window.setTimeout(() => {
      const r = checkChordTones(current, active);
      if (!r.complete) return;
      const next = solveCurrent([...active]);
      if (!next) return;
      setArmed(false);
      if (idx + 1 >= chords.length) finishRound(next);
      else setIdx(idx + 1);
    }, STABLE_MS);
    return () => window.clearTimeout(timer);
  }, [active, armed, current, idx, chords.length, ps.inTempo, roundDone, solveCurrent, finishRound]);

  // After a completed round in wait mode: walk the circle and start again.
  useEffect(() => {
    if (!roundDone || ps.inTempo) return;
    const timer = window.setTimeout(() => {
      walkKey(ps.walk);
      resetRound();
    }, ps.walk === 'off' ? 2200 : 1400);
    return () => window.clearTimeout(timer);
  }, [roundDone, ps.inTempo, ps.walk, walkKey, resetRound]);

  // ----- transport: metronome and in-tempo mode -----
  const transport = useRef(new Transport());
  const [running, setRunning] = useState(false);
  const [beat, setBeat] = useState(-1);
  const metronomeRef = useRef(ps.metronome);
  metronomeRef.current = ps.metronome;

  const stop = useCallback(() => {
    transport.current.stop();
    setRunning(false);
    setBeat(-1);
  }, []);

  useEffect(() => stop, [stop]);

  const start = () => {
    resetRound();
    const countIn = ps.inTempo ? COUNT_IN_BEATS : 0;
    const ok = transport.current.start(ps.tempo, (b, time) => {
      if (metronomeRef.current || b < countIn) synth.click(time, (b - countIn) % 4 === 0 || b === 0);
    });
    setRunning(ok);
  };

  // Restart the clock when the tempo changes while running.
  useEffect(() => {
    if (running) {
      stop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ps.tempo, ps.inTempo]);

  // Animation loop for the beat display and in-tempo chord changes.
  const inTempoState = useRef({ lastIdx: -1, round: 0 });
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    inTempoState.current = { lastIdx: -1, round: 0 };
    const loop = () => {
      const b = transport.current.beatNow();
      setBeat(Math.floor(b));
      if (ps.inTempo && chords.length) {
        const rel = b - COUNT_IN_BEATS;
        if (rel >= 0) {
          const total = Math.floor(rel / ps.beatsPerChord);
          const round = Math.floor(total / chords.length);
          const i = total % chords.length;
          const st = inTempoState.current;
          if (i !== st.lastIdx || round !== st.round) {
            // Close the chord that just ended.
            if (st.lastIdx >= 0) {
              const closing = resultsRef.current.map((r, k) =>
                k === st.lastIdx && r.status === 'pending' ? { ...r, status: 'missed' as Status, firstTry: false } : r,
              );
              resultsRef.current = closing;
              setResults(closing);
              if (st.lastIdx === chords.length - 1) {
                finishRound(closing);
                walkKey(ps.walk);
                const fresh = freshResults(chords.length);
                resultsRef.current = fresh;
                setResults(fresh);
                setRoundDone(false);
              }
            }
            st.lastIdx = i;
            st.round = round;
            setIdx(i);
            setArmed(true);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running, ps.inTempo, ps.beatsPerChord, ps.walk, chords.length, finishRound, walkKey]);

  // In-tempo: mark the current chord correct as soon as it is held.
  useEffect(() => {
    if (!ps.inTempo || !running || !current || !active.length) return;
    if (resultsRef.current[idx]?.status !== 'pending') return;
    const timer = window.setTimeout(() => {
      if (checkChordTones(current, active).complete) solveCurrent([...active]);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [active, current, idx, ps.inTempo, running, solveCurrent]);

  // ----- playback demo -----
  const playDemo = () => {
    const voicings = voiceLeadProgression(chords);
    const secPerChord = (60 / ps.tempo) * Math.min(ps.beatsPerChord, 4);
    const t0 = synth.now() + 0.05;
    voicings.forEach((v, i) => {
      synth.playChord(v, t0 + i * secPerChord, secPerChord * 0.95, 78);
      synth.playBass(bassNote(chords[i]), t0 + i * secPerChord, secPerChord * 0.9);
    });
  };

  const hearNotes = (notes: number[]) => synth.playChord(notes, synth.now() + 0.02, 1.2, 85);

  // ----- keyboard colouring -----
  const { fills, outlines } = useMemo(() => {
    const f: Record<number, Fill> = {};
    const o: Record<number, Outline> = {};
    if (!check) return { fills: f, outlines: o };
    const wrong = new Set(check.wrong);
    for (const m of active) f[m] = wrong.has(m) ? 'wrong' : 'correct';
    if (active.length) {
      const center = active.reduce((a, b) => a + b, 0) / active.length;
      for (const pc of check.missingPcs) {
        let best = 36 + pc;
        for (let m = 36; m <= 96; m++) if (midiPc(m) === pc && Math.abs(m - center) < Math.abs(best - center)) best = m;
        o[best] = 'missing';
      }
    }
    return { fills: f, outlines: o };
  }, [check, active]);

  const lastSolved = [...results].reverse().find((r) => r.status === 'correct' && r.movement !== null) ?? null;
  const lastSolvedIndex = lastSolved ? results.indexOf(lastSolved) : -1;
  const totalMovement = results.reduce((s, r) => s + (r.movement ?? 0), 0);
  const firstTry = results.filter((r) => r.status === 'correct' && r.firstTry).length;
  const detected = active.length >= 2 ? recognizeSymbol(active, spell) : null;

  const feedback = (() => {
    if (!current) return { tone: 'neutral', text: errors.length ? t('prog.parseError', { tokens: errors.join(' ') }) : t('prog.empty') };
    if (roundDone) {
      return {
        tone: 'good',
        text: t('prog.roundDone', { firstTry, total: chords.length, movement: totalMovement }),
      };
    }
    if (!check || !active.length) return { tone: 'neutral', text: t('prog.play', { chord: chordName(current), numeral: formatRoman(effective[idx]) }) };
    if (check.wrong.length) {
      const names = [...new Set(check.wrong.map((m) => pcName(midiPc(m))))];
      return { tone: 'bad', text: t('prog.wrong', { notes: listJoin(names, t), chord: chordName(current), tones: chordToneNames(current).map(prettify).join('-') }) };
    }
    if (check.missingPcs.length) {
      return { tone: 'neutral', text: t('drill.missing', { notes: listJoin(check.missingPcs.map(pcName), t) }) };
    }
    return { tone: 'good', text: t('drill.holding') };
  })();

  const beatInBar = beat >= 0 ? Math.floor(beat) % 4 : -1;
  const countingIn = running && ps.inTempo && beat < COUNT_IN_BEATS;

  return (
    <div className="mode">
      <div className="mode-body">
        <section className="panel panel-main progression">
          <div className="row">
            <h2 className="panel-title">
              {t(variant === 'progressions' ? 'mode.progressions' : 'mode.borrowed')} · {keyLabel(key, t)}
            </h2>
            {variant === 'borrowed' && key.mode === 'minor' && <span className="pill">{t('borrowed.minorNote')}</span>}
          </div>
          <div className="prog-row" role="list">
            {chords.map((c, i) => {
              const r = results[i];
              const label = borrowedLabel(c, key.tonic, t);
              return (
                <div
                  key={i}
                  role="listitem"
                  aria-current={i === idx && !roundDone ? 'step' : undefined}
                  className={`chord-card ${i === idx && !roundDone ? 'chord-card-current' : ''} chord-card-${r?.status ?? 'pending'}`}
                >
                  <span className="roman">{formatRoman(effective[i])}</span>
                  <span className="chord-name"><ChordSymbol chord={c} text={chordName(c)} /></span>
                  {label && <span className="borrowed-tag">{label}</span>}
                  {r?.movement !== null && r?.movement !== undefined && (
                    <span className="movement" title={t('prog.movementTitle')}>
                      ↕ {r.movement}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {running && (
            <div className="beats" aria-hidden="true">
              {[0, 1, 2, 3].map((b) => (
                <span key={b} className={`beat ${beatInBar === b ? 'beat-on' : ''} ${b === 0 ? 'beat-one' : ''}`} />
              ))}
              {countingIn && <span className="muted small">{t('prog.countIn')}</span>}
            </div>
          )}
          <p className={`feedback feedback-${feedback.tone}`} role="status" aria-live="polite">
            {feedback.text}
          </p>
          {lastSolved && lastSolvedIndex > 0 && lastSolvedIndex < chords.length && (
            <div className="vl-feedback">
              <span>
                {t('prog.movement', {
                  from: chordName(chords[lastSolvedIndex - 1]),
                  to: chordName(chords[lastSolvedIndex]),
                  n: lastSolved.movement ?? 0,
                })}
              </span>
              {lastSolved.suggestion ? (
                <span>
                  {t('prog.smoother', {
                    notes: lastSolved.suggestion.notes.map((m) => pcName(midiPc(m))).join('-'),
                    type: voicingLabel(lastSolved.suggestion.type, t),
                    n: lastSolved.suggestion.distance,
                  })}{' '}
                  <button type="button" className="btn btn-small" onClick={() => hearNotes(lastSolved.suggestion!.notes)}>
                    {t('common.listen')}
                  </button>
                </span>
              ) : (
                <span className="good-text">{t('prog.smoothest')}</span>
              )}
            </div>
          )}
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={playDemo} disabled={!chords.length}>
              <Icon name="play" />
              {t('prog.playDemo')}
            </button>
            <button type="button" className="btn" onClick={resetRound}>
              <Icon name="reset" /> {t('prog.restart')}
            </button>
            {running ? (
              <button type="button" className="btn btn-transport" onClick={stop}>
                <Icon name="stop" /> {t('common.stop')}
              </button>
            ) : (ps.metronome || ps.inTempo) && (
              <button type="button" className="btn btn-transport" onClick={start} disabled={!chords.length}>
                <Icon name="play" /> {t('common.start')}
              </button>
            )}
            <span className="detected muted">
              {t('common.detected')}: <strong>{detected ? prettify(detected) : '–'}</strong>
            </span>
          </div>
        </section>

        <section className="panel setup">
          <h2 className="panel-title"><Icon name="settings" /> {t('prog.settings')}</h2>
          <label className="field">
            <span className="field-label">{t('prog.progression')}</span>
            <select value={ps.source} onChange={(e) => set({ source: e.target.value })}>
              {presets.map((p) => (
                <option key={p.id} value={`preset:${p.id}`}>
                  {p.label}
                </option>
              ))}
              {variant === 'borrowed' && <option value="mix">{t('borrowed.mixOption')}</option>}
              <option value="custom">{t('prog.custom')}</option>
            </select>
          </label>
          {ps.source === 'custom' && (
            <label className="field">
              <span className="field-label">{t('prog.customLabel')}</span>
              <input
                type="text"
                value={ps.custom}
                spellCheck={false}
                onChange={(e) => set({ custom: e.target.value })}
                placeholder="ii7 V7 Imaj7"
              />
              <span className="hint">{t('prog.customHint')}</span>
              {errors.length > 0 && <span className="warn small">{t('prog.parseError', { tokens: errors.join(' ') })}</span>}
            </label>
          )}
          {variant === 'borrowed' && ps.source === 'mix' && (
            <div className="field borrowed-mix">
              <label className="field">
                <span className="field-label">{t('borrowed.base')}</span>
                <select
                  value={mixBase.id}
                  onChange={(e) => {
                    set({ mixBase: e.target.value });
                    const base = DEGREE_PRESETS.find((p) => p.id === e.target.value) ?? DEGREE_PRESETS[0];
                    regenerate(ps.enabled, base);
                  }}
                >
                  {DEGREE_PRESETS.filter((p) => p.id !== 'minor-ii-V-i').map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <span className="field-label">{t('borrowed.mixIn')}</span>
              <div className="chips">
                {BORROWED_CHORDS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`chip ${ps.enabled.includes(b) ? 'chip-on' : ''}`}
                    aria-pressed={ps.enabled.includes(b)}
                    onClick={() => {
                      const enabled: BorrowedId[] = ps.enabled.includes(b) ? ps.enabled.filter((x) => x !== b) : [...ps.enabled, b];
                      set({ enabled });
                      regenerate(enabled);
                    }}
                  >
                    {prettify(b)}
                  </button>
                ))}
              </div>
              <button type="button" className="btn btn-small" onClick={() => regenerate()}>
                {t('borrowed.regenerate')}
              </button>
            </div>
          )}
          <div className="row wrap">
            <label className="toggle">
              <input type="checkbox" checked={ps.sevenths} onChange={(e) => set({ sevenths: e.target.checked })} />
              <span>{t('common.sevenths')}</span>
            </label>
            <label className="field-inline">
              <span className="muted">{t('prog.walk')}</span>
              <select value={ps.walk} onChange={(e) => set({ walk: e.target.value as Walk })}>
                <option value="off">{t('walk.off')}</option>
                <option value="fourths">{t('walk.fourths')}</option>
                <option value="fifths">{t('walk.fifths')}</option>
              </select>
            </label>
          </div>
          <div className="row wrap">
            <label className="field-inline">
              <span className="muted">{t('common.tempo')}</span>
              <input
                type="number"
                min={40}
                max={220}
                value={ps.tempo}
                onChange={(e) => set({ tempo: clamp(Number(e.target.value) || 80, 40, 220) })}
                className="num"
              />
              <span className="muted">BPM</span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={ps.metronome} onChange={(e) => set({ metronome: e.target.checked })} />
              <span>{t('prog.metronome')}</span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={ps.inTempo} onChange={(e) => set({ inTempo: e.target.checked })} />
              <span>{t('prog.inTempo')}</span>
            </label>
            <label className="field-inline">
              <span className="muted">{t('prog.beatsPerChord')}</span>
              <select value={ps.beatsPerChord} onChange={(e) => set({ beatsPerChord: Number(e.target.value) })}>
                {[2, 4, 8].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="hint">{t(ps.inTempo ? 'prog.inTempoHint' : 'prog.waitHint')}</p>
        </section>

        {variant === 'borrowed' && (
          <details className="panel reference">
            <summary>{t('borrowed.tableTitle', { key: keyLabel({ tonic: key.tonic, mode: 'major' }, t) })}</summary>
            <table className="stats">
              <tbody>
                {BORROWED_CHORDS.map((b) => {
                  const rc = borrowedNumeral(b, ps.sevenths);
                  const c = romanToChord(rc, key.tonic);
                  return (
                    <tr key={b}>
                      <td className="roman">{formatRoman(rc)}</td>
                      <td>
                        <button type="button" className="linklike" onClick={() => hearNotes(voiceLeadProgression([c])[0])}>
                          {chordName(c)}
                        </button>
                      </td>
                      <td className="muted small">{borrowedLabel(c, key.tonic, t) ?? ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="hint">{t('borrowed.explain')}</p>
          </details>
        )}
      </div>
      <KeyboardDock fills={fills} outlines={outlines} />
    </div>
  );
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
