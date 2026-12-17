import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { DEFAULT_SETTINGS, DEFAULT_STATS, usePersistentState, type Settings, type Stats } from './settings';
import { translate, type TKey } from '../i18n';
import { type Key, spellInKey } from '../theory/scales';
import { n, noteName, parseNote, prettyNote, prettify, type PitchClass, type SpelledNote } from '../theory/notes';
import { type Chord, chordSymbol } from '../theory/chords';

type Section = 'drill' | 'prog' | 'borrowed' | 'solo';

export interface AppContextValue {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  updateSection: <S extends Section>(section: S, patch: Partial<Settings[S]>) => void;
  stats: Stats;
  updateStats: (fn: (prev: Stats) => Stats) => void;
  t: (key: TKey | (string & {}), params?: Record<string, string | number>) => string;
  key: Key;
  setKey: (key: Key) => void;
  /** spell a pitch class in the global key */
  spell: (pc: PitchClass) => SpelledNote;
  /** pretty note name for a pitch class in the global key */
  pcName: (pc: PitchClass) => string;
  chordName: (chord: Chord) => string;
}

const Ctx = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = usePersistentState<Settings>('chord-coach:settings', DEFAULT_SETTINGS);
  const [stats, setStats] = usePersistentState<Stats>('chord-coach:stats', DEFAULT_STATS);

  const update = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), [setSettings]);
  const updateSection = useCallback(
    <S extends Section>(section: S, patch: Partial<Settings[S]>) =>
      setSettings((s) => ({ ...s, [section]: { ...s[section], ...patch } })),
    [setSettings],
  );

  const key = useMemo<Key>(
    () => ({ tonic: parseNote(settings.keyTonic) ?? n('C'), mode: settings.keyMode }),
    [settings.keyTonic, settings.keyMode],
  );

  const value = useMemo<AppContextValue>(() => {
    const t = (k: TKey | (string & {}), params?: Record<string, string | number>) => translate(settings.lang, k, params);
    const spell = (pc: PitchClass) => spellInKey(pc, key);
    return {
      settings,
      update,
      updateSection,
      stats,
      updateStats: setStats,
      t,
      key,
      setKey: (k: Key) => {
        update({ keyTonic: noteName(k.tonic), keyMode: k.mode });
      },
      spell,
      pcName: (pc) => prettyNote(spell(pc)),
      chordName: (chord) => prettify(chordSymbol(chord)),
    };
  }, [settings, stats, key, update, updateSection, setStats]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}
