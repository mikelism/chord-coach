/**
 * Mode 2: interactive circle of fifths. Clicking a key sets the global key;
 * the side panel shows the key signature, scale and diatonic chords.
 */
import { useMemo, useState } from 'react';
import { ChordSymbol } from '../components/ChordSymbol';
import { useApp } from '../state/AppContext';
import { KeyboardDock } from '../components/KeyboardDock';
import type { Dot, Fill } from '../components/Keyboard';
import {
  CIRCLE_MAJOR,
  CIRCLE_MINOR,
  type Key,
  keyNotes,
  keySignature,
  keySignatureNotes,
  relativeKey,
} from '../theory/scales';
import { n, pcOf, prettify, prettyNote, midiPc } from '../theory/notes';
import { diatonicChords } from '../theory/diatonic';
import { chordToRoman } from '../theory/roman';
import { type Chord, chordPcs } from '../theory/chords';
import { voiceLeadProgression, generateVoicing, isVoicingAvailable } from '../theory/voicings';
import { keyLabel } from '../lib/format';
import { synth } from '../audio/synth';
import { KB_HIGH, KB_LOW } from '../components/KeyboardDock';

const SIZE = 420;
const C = SIZE / 2;
const R_OUT = 200;
const R_MID = 138;
const R_IN = 86;

function polar(r: number, angle: number): [number, number] {
  const a = ((angle - 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
}

function wedge(r1: number, r2: number, a1: number, a2: number): string {
  const [x1, y1] = polar(r2, a1);
  const [x2, y2] = polar(r2, a2);
  const [x3, y3] = polar(r1, a2);
  const [x4, y4] = polar(r1, a1);
  return `M${x1},${y1} A${r2},${r2} 0 0 1 ${x2},${y2} L${x3},${y3} A${r1},${r1} 0 0 0 ${x4},${y4} Z`;
}

function sigLabel(count: number): string {
  if (count === 0) return '0';
  return count > 0 ? `${count}\u266F` : `${-count}\u266D`;
}

export function CircleMode() {
  const { key, setKey: updateKey, t, chordName, update, updateSection } = useApp();
  const [sevenths, setSevenths] = useState(true);
  const [shown, setShown] = useState<Chord | null>(null);

  const setKey = (next: Key) => {
    setShown(null);
    updateKey(next);
  };

  const selectedIndex = useMemo(() => {
    const list = key.mode === 'major' ? CIRCLE_MAJOR : CIRCLE_MINOR;
    return list.findIndex((s) => pcOf(n(s)) === pcOf(key.tonic));
  }, [key]);

  const chords = useMemo(() => diatonicChords(key, sevenths), [key, sevenths]);
  const scale = useMemo(() => keyNotes(key), [key]);
  const scalePcs = useMemo(() => new Set(scale.map(pcOf)), [scale]);
  const rel = relativeKey(key);

  const play = (chord: Chord) => {
    setShown(chord);
    const type = isVoicingAvailable(chord.quality, 'close') ? 'close' : 'shell';
    const notes = generateVoicing(chord, type, 62);
    synth.playChord(notes, synth.now() + 0.02, 1.2, 85);
  };

  const playCadence = () => {
    const ii = chords[1];
    const V = chords[4];
    const I = chords[0];
    const voicings = voiceLeadProgression([ii, V, I]);
    const now = synth.now() + 0.05;
    voicings.forEach((v, i) => synth.playChord(v, now + i * 0.9, 0.85, 80));
  };

  const startWalk = () => {
    updateSection('prog', { source: 'preset:ii-V-I', walk: 'fourths', sevenths: true });
    update({ mode: 'progressions' });
  };

  // Keyboard: scale tones as dots, the clicked chord as fills.
  const { dots, fills } = useMemo(() => {
    const d: Record<number, Dot> = {};
    const f: Record<number, Fill> = {};
    for (let m = KB_LOW; m <= KB_HIGH; m++) {
      if (!scalePcs.has(midiPc(m))) continue;
      d[m] = midiPc(m) === pcOf(key.tonic) ? 'root' : 'scale';
    }
    if (shown) {
      const type = isVoicingAvailable(shown.quality, 'close') ? 'close' : 'shell';
      for (const m of generateVoicing(shown, type, 62)) f[m] = 'chord';
    }
    return { dots: d, fills: f };
  }, [scalePcs, key.tonic, shown]);

  const step = 360 / 12;

  return (
    <div className="mode">
      <div className="mode-body circle-layout">
        <section className="panel circle-panel">
          <svg className="circle" viewBox={`0 0 ${SIZE} ${SIZE}`} role="group" aria-label={t('circle.title')}>
            <circle className="dial-rim" cx={C} cy={C} r={R_OUT + 6} />
            {CIRCLE_MAJOR.map((name, i) => {
              const a1 = i * step - step / 2;
              const a2 = a1 + step;
              const majorKey: Key = { tonic: n(name), mode: 'major' };
              const minorKey: Key = { tonic: n(CIRCLE_MINOR[i]), mode: 'minor' };
              const distance = Math.abs(i - selectedIndex);
              const neighbor = distance === 1 || distance === 11;
              const selMajor = key.mode === 'major' && i === selectedIndex;
              const selMinor = key.mode === 'minor' && i === selectedIndex;
              const [mx, my] = polar((R_OUT + R_MID) / 2, i * step);
              const [nx, ny] = polar((R_MID + R_IN) / 2, i * step);
              const sig = keySignature(majorKey);
              const enh = name === 'Gb' ? 'F\u266F' : name === 'Db' ? 'C\u266F' : name === 'B' ? 'C\u266D' : '';
              return (
                <g key={name}>
                  <path
                    d={wedge(R_MID, R_OUT, a1, a2)}
                    className={`wedge wedge-major ${selMajor ? 'wedge-selected' : ''} ${
                      neighbor && key.mode === 'major' ? 'wedge-near' : ''
                    }`}
                    onClick={() => setKey(majorKey)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setKey(majorKey);
                    }}
                    role="button"
                    aria-label={keyLabel(majorKey, t)}
                    aria-pressed={selMajor}
                  />
                  <path
                    d={wedge(R_IN, R_MID, a1, a2)}
                    className={`wedge wedge-minor ${selMinor ? 'wedge-selected' : ''} ${
                      neighbor && key.mode === 'minor' ? 'wedge-near' : ''
                    }`}
                    onClick={() => setKey(minorKey)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setKey(minorKey);
                    }}
                    role="button"
                    aria-label={keyLabel(minorKey, t)}
                    aria-pressed={selMinor}
                  />
                  <text x={mx} y={my - 2} className="wedge-text wedge-text-major" textAnchor="middle" pointerEvents="none">
                    {prettify(name)}
                  </text>
                  <text x={mx} y={my + 14} className="wedge-sub" textAnchor="middle" pointerEvents="none">
                    {enh ? `${enh} · ` : ''}
                    {sigLabel(sig)}
                  </text>
                  <text x={nx} y={ny + 5} className="wedge-text wedge-text-minor" textAnchor="middle" pointerEvents="none">
                    {prettify(CIRCLE_MINOR[i]).toLowerCase()}
                  </text>
                </g>
              );
            })}
            <circle cx={C} cy={C} r={R_IN - 4} className="circle-hub" />
            {Array.from({ length: 60 }, (_, i) => {
              const [x1, y1] = polar(R_IN - (i % 5 ? 13 : 17), i * 6);
              const [x2, y2] = polar(R_IN - 10, i * 6);
              return <line key={i} className="dial-tick" x1={x1} y1={y1} x2={x2} y2={y2} />;
            })}
            <text x={C} y={C - 4} textAnchor="middle" className="hub-key">
              {prettyNote(key.tonic)}
              {key.mode === 'minor' ? 'm' : ''}
            </text>
            <text x={C} y={C + 18} textAnchor="middle" className="hub-sig">
              {sigLabel(keySignature(key))}
            </text>
          </svg>
          <p className="hint">{t('circle.hint')}</p>
        </section>

        <section className="panel circle-info">
          <h2 className="panel-title">{keyLabel(key, t)}</h2>
          <dl className="facts">
            <dt>{t('circle.signature')}</dt>
            <dd>
              {keySignatureNotes(key).length
                ? keySignatureNotes(key).map(prettify).join(' ')
                : t('circle.noAccidentals')}
            </dd>
            <dt>{t('circle.scale')}</dt>
            <dd>{scale.map(prettyNote).join(' ')}</dd>
            <dt>{t('circle.relative')}</dt>
            <dd>
              <button type="button" className="linklike" onClick={() => setKey(rel)}>
                {keyLabel(rel, t)}
              </button>
            </dd>
            <dt>{t('circle.parallel')}</dt>
            <dd>
              <button
                type="button"
                className="linklike"
                onClick={() => setKey({ tonic: key.tonic, mode: key.mode === 'major' ? 'minor' : 'major' })}
              >
                {keyLabel({ tonic: key.tonic, mode: key.mode === 'major' ? 'minor' : 'major' }, t)}
              </button>
            </dd>
          </dl>

          <div className="row">
            <h3 className="sub-title">{t('circle.diatonic')}</h3>
            <span className="dock-spacer" />
            <label className="toggle">
              <input type="checkbox" checked={sevenths} onChange={(e) => { setShown(null); setSevenths(e.target.checked); }} />
              <span>{t('common.sevenths')}</span>
            </label>
          </div>
          <div className="chord-grid">
            {chords.map((c) => (
              <button
                key={chordName(c)}
                type="button"
                className={`chord-card chord-card-button ${shown && chordPcs(shown).join() === chordPcs(c).join() ? 'chord-card-current' : ''}`}
                onClick={() => play(c)}
              >
                <span className="roman">{chordToRoman(c, key.tonic).text}</span>
                <span className="chord-name"><ChordSymbol chord={c} text={chordName(c)} /></span>
              </button>
            ))}
          </div>

          <div className="row">
            <button type="button" className="btn" onClick={playCadence}>
              {t('circle.playCadence')}
            </button>
            <button type="button" className="btn btn-primary" onClick={startWalk}>
              {t('circle.walk')}
            </button>
          </div>
        </section>
      </div>
      <KeyboardDock dots={dots} fills={fills} />
    </div>
  );
}
