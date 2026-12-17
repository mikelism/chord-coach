import { useEffect, useRef } from 'react';
import { useApp } from './state/AppContext';
import { noteBus } from './input/noteBus';
import { installComputerKeyboard } from './input/computerKeyboard';
import { synth, PRESETS, type PresetId } from './audio/synth';
import { useMidi, ALL_INPUTS } from './midi/useMidi';
import type { ModeId } from './state/settings';
import { keyLabel } from './lib/format';
import { VoicingsDrill } from './modes/VoicingsDrill';
import { CircleMode } from './modes/CircleMode';
import { ProgressionTrainer } from './modes/ProgressionTrainer';
import { SoloMode } from './modes/SoloMode';

const MODES: ModeId[] = ['voicings', 'circle', 'progressions', 'borrowed', 'solo'];

export function App() {
  const { settings, update, t, key } = useApp();

  // Keep the synth in step with settings.
  useEffect(() => {
    synth.preset = settings.preset;
  }, [settings.preset]);
  useEffect(() => {
    synth.setVolume(settings.volume);
  }, [settings.volume]);

  // Monitoring: play what the user plays.
  const monitorRef = useRef(settings.monitor);
  monitorRef.current = settings.monitor;
  useEffect(
    () =>
      noteBus.onEvent((e) => {
        if (e.type === 'on') {
          if (monitorRef.current) synth.noteOn(e.note, e.velocity);
          else synth.ensure();
        } else if (e.type === 'off') {
          synth.noteOff(e.note);
        }
      }),
    [],
  );
  useEffect(() => {
    if (!settings.monitor) synth.allNotesOff();
  }, [settings.monitor]);

  // Computer keyboard.
  const baseRef = useRef(settings.computerBase);
  baseRef.current = settings.computerBase;
  useEffect(
    () =>
      installComputerKeyboard({
        getBase: () => baseRef.current,
        setBase: (b) => update({ computerBase: b }),
      }),
    [update],
  );

  // Browsers only allow audio after a gesture: unlock on the first one.
  useEffect(() => {
    const unlock = () => synth.ensure();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const midi = useMidi(settings.midiInput, settings.midiAuto, () => {
    if (!settings.midiAuto) update({ midiAuto: true });
  });

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            ♪
          </span>
          <span className="brand-name">Chord Coach</span>
        </div>
        <nav className="tabs" aria-label={t('nav.modes')}>
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={`tab ${settings.mode === m ? 'tab-active' : ''}`}
              aria-current={settings.mode === m ? 'page' : undefined}
              onClick={() => update({ mode: m })}
            >
              {t(`mode.${m}`)}
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          <button
            type="button"
            className="key-badge"
            title={t('key.change')}
            onClick={() => update({ mode: 'circle' })}
          >
            <span className="muted">{t('key.label')}</span> {keyLabel(key, t)}
          </button>
          <div className="lang" role="group" aria-label={t('lang.label')}>
            {(['no', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                className={`lang-btn ${settings.lang === l ? 'lang-active' : ''}`}
                aria-pressed={settings.lang === l}
                onClick={() => update({ lang: l })}
              >
                {l === 'no' ? 'NO' : 'EN'}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className="iobar">
        <div className="io-group">
          <span
            key={midi.lastActivity}
            className={`led ${midi.status === 'ready' ? 'led-ready' : ''} ${midi.lastActivity ? 'led-flash' : ''}`}
            aria-hidden="true"
          />
          {midi.status === 'unsupported' && <span className="muted">{t('midi.unsupported')}</span>}
          {(midi.status === 'idle' || midi.status === 'denied') && (
            <button type="button" className="btn btn-small" onClick={midi.connect}>
              {t('midi.connect')}
            </button>
          )}
          {midi.status === 'pending' && <span className="muted">{t('midi.pending')}</span>}
          {midi.status === 'denied' && <span className="warn">{t('midi.denied')}</span>}
          {midi.status === 'ready' && (
            <label className="field-inline">
              <span className="muted">MIDI</span>
              <select value={settings.midiInput} onChange={(e) => update({ midiInput: e.target.value })}>
                <option value={ALL_INPUTS}>{t('midi.allInputs', { count: midi.devices.length })}</option>
                {midi.devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
                {settings.midiInput !== ALL_INPUTS && !midi.devices.some((d) => d.id === settings.midiInput) && (
                  <option value={settings.midiInput}>{t('midi.disconnected')}</option>
                )}
              </select>
            </label>
          )}
          {midi.status === 'ready' && midi.devices.length === 0 && <span className="muted">{t('midi.noDevices')}</span>}
        </div>
        <div className="io-group">
          <label className="field-inline">
            <span className="muted">{t('sound.preset')}</span>
            <select value={settings.preset} onChange={(e) => update({ preset: e.target.value as PresetId })}>
              {PRESETS.map((p) => (
                <option key={p} value={p}>
                  {t(`preset.${p}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={settings.monitor} onChange={(e) => update({ monitor: e.target.checked })} />
            <span>{t('sound.monitor')}</span>
          </label>
          <label className="field-inline">
            <span className="muted">{t('sound.volume')}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              onChange={(e) => update({ volume: Number(e.target.value) })}
              aria-label={t('sound.volume')}
            />
          </label>
        </div>
      </div>

      <main className="main">
        {settings.mode === 'voicings' && <VoicingsDrill />}
        {settings.mode === 'circle' && <CircleMode />}
        {settings.mode === 'progressions' && <ProgressionTrainer variant="progressions" />}
        {settings.mode === 'borrowed' && <ProgressionTrainer variant="borrowed" />}
        {settings.mode === 'solo' && <SoloMode />}
      </main>
    </div>
  );
}
