import { useCallback, useRef } from 'react';
import { useApp } from '../state/AppContext';
import { ALL_INPUTS, useMidi } from '../midi/useMidi';
import { Icon } from './Icon';

export function InputSelector() {
  const { settings, update, t } = useApp();
  return (
    <div className="io-group input-controls">
      <div className="input-selector" role="group" aria-label={t('input.label')}>
        {(['computer', 'midi'] as const).map((mode) => (
          <button key={mode} type="button" aria-pressed={settings.inputMode === mode}
            onClick={() => update({ inputMode: mode })}>
            <Icon name={mode} /> {t(`input.${mode}`)}
          </button>
        ))}
      </div>
      {settings.inputMode === 'midi' && <MidiControls />}
    </div>
  );
}

function MidiControls() {
  const { settings, update, t } = useApp();
  const ledRef = useRef<HTMLSpanElement>(null);
  const pulseLed = useCallback(() => {
    const el = ledRef.current;
    if (!el || typeof el.animate !== 'function') return;
    el.animate(
      [{ transform: 'scale(1.45)', opacity: 1 }, { transform: 'scale(1)', opacity: 1 }],
      { duration: 280, easing: 'ease-out' },
    );
  }, []);
  const onConnected = useCallback(() => {
    if (!settings.midiAuto) update({ midiAuto: true });
  }, [settings.midiAuto, update]);
  const midi = useMidi(settings.midiInput, settings.midiAuto, onConnected, pulseLed);
  const { devices, status } = midi;
  const available = status === 'ready' && devices.length > 0;
  const disconnected = settings.midiInput !== ALL_INPUTS && !devices.some((d) => d.id === settings.midiInput);
  const retry = status === 'denied' || status === 'failed' || status === 'empty';
  return (
    <div className="midi-controls" aria-live="polite">
      <span ref={ledRef} aria-hidden="true"
        className={`led ${available && !disconnected ? 'led-ready' : ''}`} />
      {(status === 'idle' || retry) && (
        <button type="button" className="btn btn-small" onClick={midi.connect}>{t('midi.connect')}</button>
      )}
      {available ? (
        <select aria-label={t('midi.device')} value={settings.midiInput}
          onChange={(e) => update({ midiInput: e.target.value })}>
          <option value={ALL_INPUTS}>
            {devices.length === 1 && `${devices[0].name} · `}
            {t('midi.allInputs', { count: devices.length })}
          </option>
          {devices.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
          {disconnected && <option value={settings.midiInput}>{t('midi.disconnected')}</option>}
        </select>
      ) : status !== 'idle' && (
        <span className={retry ? 'warn' : 'muted'}>
          {t(status === 'ready' || status === 'empty' ? 'midi.noDevices' : `midi.${status}`)}
        </span>
      )}
    </div>
  );
}
