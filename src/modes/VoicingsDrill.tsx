/**
 * Mode 1: voicings drill. Shows a chord and a voicing type, checks what the
 * player holds, flags wrong notes at once and advances when the held notes
 * settle on a correct voicing.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChordSymbol } from '../components/ChordSymbol';
import { useApp } from '../state/AppContext';
import { useActiveNotes } from '../input/hooks';
import { Icon } from '../components/Icon';
import { KeyboardDock } from '../components/KeyboardDock';
import type { Fill, Outline } from '../components/Keyboard';
import { type Chord, type QualityId, QUALITIES, conventionalRoot, chordTones } from '../theory/chords';
import {
  type VoicingType,
  VOICING_TYPES,
  DRILL_QUALITIES,
  checkVoicing,
  closestCandidate,
  generateVoicing,
  isVoicingAvailable,
  voicingNotes,
} from '../theory/voicings';
import { midiPc, pcOf, prettify, prettyNote, spellPc, type SpelledNote } from '../theory/notes';
import { recognizeSymbol } from '../theory/recognize';
import { rootOrder, type KeyOrder } from '../lib/timing';
import { degreeFormula, formatMs, joinNotes, listJoin, voicingLabel } from '../lib/format';
import { synth } from '../audio/synth';
import type { DrillStat } from '../state/settings';
import { chordSymbol } from '../theory/chords';

const STABLE_MS = 180;
const ADVANCE_MS = 700;

interface Step {
  rootPc: number;
  quality: QualityId;
  type: VoicingType;
}

function buildSteps(qualities: QualityId[], types: VoicingType[], order: KeyOrder, seed: number): Step[] {
  const roots = rootOrder(order, 0, seededRandom(seed));
  const steps: Step[] = [];
  const qs = DRILL_QUALITIES.filter((q) => qualities.includes(q));
  const ts = VOICING_TYPES.filter((t) => types.includes(t));
  for (const rootPc of roots) {
    for (const quality of qs) {
      for (const type of ts) if (isVoicingAvailable(quality, type)) steps.push({ rootPc, quality, type });
    }
  }
  return steps;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function statKey(chord: Chord, type: VoicingType): string {
  return `${chordSymbol(chord)}|${type}`;
}

export function VoicingsDrill() {
  const { settings, updateSection, t, stats, updateStats, chordName } = useApp();
  const drill = settings.drill;
  const active = useActiveNotes();

  const [seed, setSeed] = useState(() => Date.now());
  const steps = useMemo(() => buildSteps(drill.qualities, drill.types, drill.order, seed), [drill.qualities, drill.types, drill.order, seed]);
  const [index, setIndex] = useState(0);
  const step = steps.length ? steps[index % steps.length] : null;

  const chord: Chord | null = useMemo(
    () => (step ? { root: conventionalRoot(step.rootPc, step.quality), quality: step.quality } : null),
    [step],
  );

  // Spell played notes relative to the target chord: chord tones/tensions by their degree, others by the chord's flavour.
  const spellForChord = useMemo(() => {
    if (!chord || !step) return (pc: number) => spellPc(pc);
    const known: SpelledNote[] = [...chordTones(chord), ...voicingNotes(chord, step.type)];
    const preferFlats = chord.root.acc < 0 || ['F'].includes(prettyNote(chord.root));
    return (pc: number) => known.find((x) => pcOf(x) === pc) ?? spellPc(pc, preferFlats ? 'flats' : 'sharps');
  }, [chord, step]);

  // Attempt state
  const [armed, setArmed] = useState(true);
  const [solved, setSolved] = useState<{ ms: number } | null>(null);
  const successNotes = useRef<string>('');
  const firstNoteAt = useRef<number | null>(null);
  const hadWrong = useRef(false);
  const shownAt = useRef(performance.now());

  const check = chord && step ? checkVoicing(chord, step.type, armed ? active : []) : null;

  // New target: reset attempt state.
  useEffect(() => {
    firstNoteAt.current = null;
    hadWrong.current = false;
    shownAt.current = performance.now();
    setSolved(null);
  }, [index, steps]);

  // Re-arm once the player lets go of (or changes) the chord that solved the previous target.
  useEffect(() => {
    if (!armed && active.join(',') !== successNotes.current) setArmed(true);
    if (armed && active.length && firstNoteAt.current === null) firstNoteAt.current = performance.now();
  }, [active, armed]);

  const record = (patch: (s: DrillStat) => DrillStat) => {
    if (!chord || !step) return;
    const k = statKey(chord, step.type);
    updateStats((prev) => {
      const cur: DrillStat = prev.drill[k] ?? { attempts: 0, clean: 0, solved: 0, totalMs: 0, bestMs: null };
      return { ...prev, drill: { ...prev.drill, [k]: patch(cur) } };
    });
  };

  // Detect when the held notes settle. Wrong notes are shown at once, but only
  // count against the attempt once they have settled (so legato overlaps are free).
  useEffect(() => {
    if (!chord || !step || !armed || solved || !active.length) return;
    const timer = window.setTimeout(() => {
      const result = checkVoicing(chord, step.type, active);
      if (result.wrong.length) hadWrong.current = true;
      if (!result.complete) return;
      const started = firstNoteAt.current ?? shownAt.current;
      const ms = performance.now() - started;
      const clean = !hadWrong.current;
      record((s) => ({
        attempts: s.attempts + 1,
        solved: s.solved + 1,
        clean: s.clean + (clean ? 1 : 0),
        totalMs: s.totalMs + ms,
        bestMs: s.bestMs === null ? ms : Math.min(s.bestMs, ms),
      }));
      setSolved({ ms });
      successNotes.current = active.join(',');
      window.setTimeout(() => {
        setArmed(false);
        setIndex((i) => i + 1);
      }, ADVANCE_MS);
    }, STABLE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, armed, chord, step, solved]);

  const skip = () => {
    record((s) => ({ ...s, attempts: s.attempts + 1 }));
    setArmed(active.length === 0);
    successNotes.current = active.join(',');
    setIndex((i) => i + 1);
  };

  const reference = useMemo(() => {
    if (!chord || !step) return [];
    return closestCandidate(chord, step.type, armed ? active : []);
  }, [chord, step, active, armed]);

  const hear = () => {
    if (!chord || !step) return;
    const notes = generateVoicing(chord, step.type, 60);
    synth.playChord(notes, synth.now() + 0.02, 1.4, 85);
  };

  // Keyboard colouring
  const { fills, outlines } = useMemo(() => {
    const f: Record<number, Fill> = {};
    const o: Record<number, Outline> = {};
    if (!check || !armed) return { fills: f, outlines: o };
    const wrong = new Set(check.wrong);
    for (const m of active) f[m] = wrong.has(m) ? 'wrong' : 'correct';
    if (drill.showAnswer || active.length) {
      const missing = new Set(check.missingPcs);
      for (const m of reference) {
        if (active.includes(m)) continue;
        if (drill.showAnswer && !active.length) o[m] = 'target';
        else if (missing.has(midiPc(m))) o[m] = 'missing';
      }
    }
    return { fills: f, outlines: o };
  }, [check, armed, active, reference, drill.showAnswer]);

  // Feedback text
  const feedback = (() => {
    if (!chord || !step || !check) return { tone: 'neutral', text: t('drill.noSteps') };
    const name = chordName(chord);
    const vname = voicingLabel(step.type, t);
    const targetNotes = ['close', 'drop2'].includes(step.type) ? joinNotes(chordTones(chord)) : joinNotes(voicingNotes(chord, step.type));
    if (solved) return { tone: 'good', text: t('drill.correct', { time: formatMs(solved.ms, settings.lang) }) };
    if (!armed) return { tone: 'neutral', text: t('drill.release') };
    switch (check.issue) {
      case 'empty':
        return { tone: 'neutral', text: t('drill.prompt', { chord: name, type: vname }) };
      case 'wrong-notes': {
        const played = [...new Set(check.wrong.map((m) => prettyNote(spellForChord(midiPc(m)))))];
        return { tone: 'bad', text: t('drill.wrongNotes', { played: listJoin(played, t), chord: name, type: vname, notes: targetNotes }) };
      }
      case 'missing': {
        const missing = check.missingPcs.map((pc) => prettyNote(spellForChord(pc)));
        return { tone: 'neutral', text: t('drill.missing', { notes: listJoin(missing, t) }) };
      }
      case 'too-many':
        return { tone: 'bad', text: t('drill.tooMany', { type: vname, notes: targetNotes }) };
      case 'order':
        return step.type === 'shell'
          ? { tone: 'bad', text: t('drill.shellOrder', { root: prettyNote(chord.root) }) }
          : { tone: 'bad', text: t('drill.order', { type: vname, notes: targetNotes }) };
      case 'spread':
        return { tone: 'bad', text: t('drill.spread') };
      case 'not-drop2':
        return { tone: 'bad', text: t('drill.notDrop2', { example: joinNotesMidi(generateVoicing(chord, 'drop2', 60), spellForChord) }) };
      case 'ok':
        return { tone: 'good', text: t('drill.holding') };
    }
  })();

  const detected = active.length >= 2 ? recognizeSymbol(active, spellForChord) : null;

  // Stats for the current selection
  const statRows = useMemo(() => {
    const rows = Object.entries(stats.drill)
      .map(([k, s]) => {
        const [sym, type] = k.split('|');
        return { key: k, sym, type: type as VoicingType, ...s };
      })
      .filter((r) => r.attempts > 0 && drill.types.includes(r.type));
    rows.sort((a, b) => a.clean / a.attempts - b.clean / b.attempts || b.attempts - a.attempts);
    return rows.slice(0, 10);
  }, [stats.drill, drill.types]);

  const totals = useMemo(() => {
    let attempts = 0;
    let clean = 0;
    let solvedN = 0;
    let ms = 0;
    for (const s of Object.values(stats.drill)) {
      attempts += s.attempts;
      clean += s.clean;
      solvedN += s.solved;
      ms += s.totalMs;
    }
    return { attempts, clean, solved: solvedN, avgMs: solvedN ? ms / solvedN : 0 };
  }, [stats.drill]);

  const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

  return (
    <div className="mode">
      <div className="mode-body">
        <section className="panel panel-main drill">
          {chord && step ? (
            <>
              <div className="drill-header">
                <span>{t('drill.step', { n: (index % steps.length) + 1, total: steps.length })}</span>
                <span className="detected muted">
                  {t('common.detected')} <strong>{detected ? prettify(detected) : '–'}</strong>
                </span>
              </div>
              <progress value={(index % steps.length) + 1} max={steps.length} aria-label={t('mode.voicings')} />
              <div className="target">
                <div className="target-chord"><ChordSymbol chord={chord} text={chordName(chord)} /></div>
                <div className="target-type">
                  {voicingLabel(step.type, t)}
                  <span className="formula">{degreeFormula(step.quality, step.type)}</span>
                </div>
              </div>
              <p className={`feedback feedback-${feedback.tone}`} role="status" aria-live="polite">
                {feedback.text}
              </p>
              <div className="row">
                <button type="button" className="btn btn-primary" onClick={hear}>
                  <Icon name="play" />
                  {t('common.listen')}
                </button>
                <button type="button" className="btn" disabled={!!solved} onClick={skip}>
                  <Icon name="skip" />
                  {t('drill.skip')}
                </button>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={drill.showAnswer}
                    onChange={(e) => updateSection('drill', { showAnswer: e.target.checked })}
                  />
                  <span>{t('drill.showAnswer')}</span>
                </label>
              </div>
            </>
          ) : (
            <p className="feedback">{t('drill.noSteps')}</p>
          )}
        </section>

        <section className="panel setup">
          <h2 className="panel-title"><Icon name="settings" /> {t('drill.settings')}</h2>
          <div className="field">
            <span className="field-label">{t('drill.qualities')}</span>
            <div className="chips">
              {DRILL_QUALITIES.map((q) => (
                <button
                  key={q}
                  type="button"
                  className={`chip ${drill.qualities.includes(q) ? 'chip-on' : ''}`}
                  aria-pressed={drill.qualities.includes(q)}
                  onClick={() => {
                    updateSection('drill', { qualities: toggle(drill.qualities, q) });
                    setIndex(0);
                  }}
                >
                  {prettify('X' + QUALITIES[q].symbol).slice(1) || 'maj'}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="field-label">{t('drill.types')}</span>
            <div className="chips">
              {VOICING_TYPES.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`chip ${drill.types.includes(v) ? 'chip-on' : ''}`}
                  aria-pressed={drill.types.includes(v)}
                  onClick={() => {
                    updateSection('drill', { types: toggle(drill.types, v) });
                    setIndex(0);
                  }}
                >
                  {voicingLabel(v, t)}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            <span className="field-label">{t('drill.keyOrder')}</span>
            <select
              value={drill.order}
              onChange={(e) => {
                updateSection('drill', { order: e.target.value as KeyOrder });
                setIndex(0);
                setSeed(Date.now());
              }}
            >
              {(['chromatic', 'fourths', 'fifths', 'random'] as KeyOrder[]).map((o) => (
                <option key={o} value={o}>
                  {t(`order.${o}`)}
                </option>
              ))}
            </select>
          </label>
          <details className="guide">
            <summary>{t('drill.guide')}</summary>
            <p className="hint">{t('drill.note')}</p>
          </details>
        </section>

        <details className="panel drill-stats">
          <summary>
            <strong><Icon name="stats" /> {t('stats.title')}</strong>
            <span>{t('stats.solved')} <b>{totals.solved} / {totals.attempts}</b></span>
            <span>{t('stats.clean')} <b>{totals.attempts ? Math.round(totals.clean / totals.attempts * 100) + '%' : '–'}</b></span>
            <span>{t('stats.time')} <b>{totals.solved ? formatMs(totals.avgMs, settings.lang) : '–'}</b></span>
          </summary>
          {statRows.length ? (
            <table className="stats">
              <thead>
                <tr>
                  <th>{t('stats.chord')}</th>
                  <th>{t('stats.attempts')}</th>
                  <th>{t('stats.rate')}</th>
                  <th>{t('stats.avgTime')}</th>
                </tr>
              </thead>
              <tbody>
                {statRows.map((r) => (
                  <tr key={r.key}>
                    <td>
                      {prettify(r.sym)} <span className="muted small">{voicingLabel(r.type, t)}</span>
                    </td>
                    <td>{r.attempts}</td>
                    <td>
                      <RateBar value={r.clean / r.attempts} />
                    </td>
                    <td>{r.solved ? formatMs(r.totalMs / r.solved, settings.lang) : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted small">{t('stats.empty')}</p>
          )}
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => {
              if (window.confirm(t('stats.resetConfirm'))) updateStats((s) => ({ ...s, drill: {} }));
            }}
          >
            {t('stats.reset')}
          </button>
        </details>
      </div>
      <KeyboardDock fills={fills} outlines={outlines} />
    </div>
  );
}

function joinNotesMidi(notes: number[], spell: (pc: number) => SpelledNote): string {
  return notes.map((m) => prettyNote(spell(midiPc(m)))).join('-');
}

export function RateBar({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const tone = pct >= 80 ? 'good' : pct >= 50 ? 'mid' : 'bad';
  return (
    <span className="ratebar" title={`${pct}%`}>
      <span className={`ratebar-fill ratebar-${tone}`} style={{ width: `${pct}%` }} />
      <span className="ratebar-text">{pct}%</span>
    </span>
  );
}
