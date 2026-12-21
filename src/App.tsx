import { useEffect, useLayoutEffect, useRef } from 'react';
import { useApp } from './state/AppContext';
import { noteBus } from './input/noteBus';
import { installComputerKeyboard } from './input/computerKeyboard';
import { synth, PRESETS, type PresetId } from './audio/synth';
import { InputSelector } from './components/InputSelector';
import { Icon } from './components/Icon';
import type { ModeId } from './state/settings';
import { keyLabel } from './lib/format';
import { VoicingsDrill } from './modes/VoicingsDrill';
import { CircleMode } from './modes/CircleMode';
import { ProgressionTrainer } from './modes/ProgressionTrainer';
import { SoloMode } from './modes/SoloMode';

const MODES: ModeId[] = ['voicings', 'circle', 'progressions', 'borrowed', 'solo'];

export function App() {
  const { settings, update, t, key } = useApp();

  useEffect(() => {
    document.documentElement.lang = settings.lang === 'no' ? 'nb' : 'en';
  }, [settings.lang]);

  // Release latched, held and sustained notes before the new exercise paints.
  useLayoutEffect(() => () => {
    noteBus.setPedal(false);
    noteBus.clear();
  }, [settings.mode, settings.inputMode]);

  // Keep the synth in step with settings.
  useEffect(() => {
    synth.preset = settings.preset;
  }, [settings.preset]);
  useEffect(() => {
    synth.setVolume(settings.volume);
  }, [settings.volume]);

  // Monitoring: play what the user plays. Priority ensures audio triggers before any mode/UI listeners.
  const monitorRef = useRef(settings.monitor);
  monitorRef.current = settings.monitor;
  useEffect(
    () =>
      noteBus.onEvent(
        (e) => {
          if (e.type === 'on') {
            if (monitorRef.current) synth.noteOn(e.note, e.velocity);
            else synth.ensure();
          } else if (e.type === 'off') {
            synth.noteOff(e.note);
          }
        },
        { priority: true },
      ),
    [],
  );
  useEffect(() => {
    if (!settings.monitor) synth.allNotesOff();
  }, [settings.monitor]);

  // Computer keyboard.
  const baseRef = useRef(settings.computerBase);
  baseRef.current = settings.computerBase;
  useEffect(() => {
    if (settings.inputMode !== 'computer') return;
    return installComputerKeyboard({
      getBase: () => baseRef.current,
      setBase: (b) => update({ computerBase: b }),
    });
  }, [settings.inputMode, settings.mode, update]);

  // Browsers only allow audio after a gesture; also re-wake if the OS/browser suspends the context.
  useEffect(() => {
    const unlock = () => {
      if (!synth.started) synth.ensure();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="/favicon.svg" alt="" width="32" height="32" />
          <span className="brand-name">Chord Coach</span>
        </div>
        <nav className="tabs" aria-label={t('nav.modes')}>
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={`tab ${settings.mode === m ? 'tab-active' : ''}`}
              aria-label={t(`mode.${m}`)}
              aria-current={settings.mode === m ? 'page' : undefined}
              onClick={() => update({ mode: m })}
            >
              <Icon name={m} />
              {m === 'circle' || m === 'borrowed' ? (
                <>
                  <span className="full-label">{t(`mode.${m}`)}</span>
                  <span className="short-label">{t(`mode.${m}Short`)}</span>
                </>
              ) : t(`mode.${m}`)}
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          <button
            type="button"
            className="key-badge"
            aria-label={`${t('key.label')} ${keyLabel(key, t)}`}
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
        <InputSelector />
        <div className="io-group sound-controls">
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
            <Icon name="volume" />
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
