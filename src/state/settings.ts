/**
 * Persisted settings and stats (localStorage), with defaults merged in so that
 * new fields appear for returning users.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { QualityId } from '../theory/chords';
import type { VoicingType } from '../theory/voicings';
import type { KeyMode } from '../theory/scales';
import type { BorrowedId } from '../theory/progressions';
import type { PresetId } from '../audio/synth';
import type { Groove } from '../audio/groove';
import type { KeyOrder, LoopSummary } from '../lib/timing';
import type { Lang } from '../i18n';

export type ModeId = 'voicings' | 'circle' | 'progressions' | 'borrowed' | 'solo';
export type Walk = 'off' | 'fourths' | 'fifths';

export interface ProgSettings {
  /** "preset:<id>", "custom" or (borrowed mode) "mix" */
  source: string;
  custom: string;
  sevenths: boolean;
  walk: Walk;
  tempo: number;
  metronome: boolean;
  inTempo: boolean;
  beatsPerChord: number;
  /** borrowed mode: chords to mix in and the base progression */
  enabled: BorrowedId[];
  mixBase: string;
}

export interface Settings {
  lang: Lang;
  keyTonic: string;
  keyMode: KeyMode;
  mode: ModeId;
  preset: PresetId;
  monitor: boolean;
  volume: number;
  inputMode: 'computer' | 'midi';
  midiInput: string;
  midiAuto: boolean;
  latch: boolean;
  showNames: boolean;
  computerBase: number;
  drill: {
    qualities: QualityId[];
    types: VoicingType[];
    order: KeyOrder;
    showAnswer: boolean;
  };
  prog: ProgSettings;
  borrowed: ProgSettings;
  solo: {
    source: string;
    custom: string;
    tempo: number;
    beatsPerChord: number;
    chordBeats: number[];
    sevenths: boolean;
    bass: boolean;
    drums: boolean;
    groove: Groove;
    backingVolume: number;
    guides: boolean;
    backingPreset: PresetId;
    styleSounds: Partial<Record<Groove, PresetId>>;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  lang: 'no',
  keyTonic: 'C',
  keyMode: 'major',
  mode: 'voicings',
  preset: 'ep',
  monitor: true,
  volume: 0.8,
  inputMode: 'computer',
  midiInput: 'all',
  midiAuto: false,
  // Let touch players use several fingers without latching each note.
  latch: typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches,
  showNames: true,
  computerBase: 60,
  drill: {
    qualities: ['maj7', 'm7', '7'],
    types: ['rootlessA', 'rootlessB'],
    order: 'fourths',
    showAnswer: false,
  },
  prog: {
    source: 'preset:ii-V-I',
    custom: 'I vi ii7 V7',
    sevenths: false,
    walk: 'off',
    tempo: 80,
    metronome: false,
    inTempo: false,
    beatsPerChord: 4,
    enabled: [],
    mixBase: 'I-vi-IV-V',
  },
  borrowed: {
    source: 'preset:I-IV-iv-I',
    custom: 'I bVI bVII I',
    sevenths: false,
    walk: 'off',
    tempo: 80,
    metronome: false,
    inTempo: false,
    beatsPerChord: 4,
    enabled: ['iv', 'bVI', 'bVII'],
    mixBase: 'I-vi-IV-V',
  },
  solo: {
    source: 'preset:ii-V-I',
    custom: 'Imaj7 vi7 ii7 V7',
    tempo: 90,
    chordBeats: [],
    beatsPerChord: 4,
    sevenths: true,
    bass: true,
    drums: true,
    groove: 'jazzHop',
    backingVolume: 0.55,
    guides: true,
    backingPreset: 'ep',
    styleSounds: {},
  },
};

export interface DrillStat {
  attempts: number;
  /** solved without any wrong note on the way */
  clean: number;
  solved: number;
  totalMs: number;
  bestMs: number | null;
}

export interface SoloRecord extends LoopSummary {
  at: number;
  progression: string;
}

export interface Stats {
  drill: Record<string, DrillStat>;
  solo: SoloRecord[];
  progressions: { rounds: number; chords: number; firstTry: number };
}

export const DEFAULT_STATS: Stats = {
  drill: {},
  solo: [],
  progressions: { rounds: 0, chords: 0, firstTry: 0 },
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Validate nested fields while preserving open-ended records such as styleSounds. */
export function mergeDefaults<T>(defaults: T, stored: unknown): T {
  if (!isPlainObject(stored) || !isPlainObject(defaults)) return defaults;
  const out: Record<string, unknown> = { ...defaults };
  for (const [k, dv] of Object.entries(defaults)) {
    const sv = stored[k];
    if (sv === undefined) continue;
    if (Array.isArray(dv)) {
      if (Array.isArray(sv)) out[k] = sv;
    } else if (isPlainObject(dv)) {
      if (isPlainObject(sv)) out[k] = Object.keys(dv).length ? mergeDefaults(dv, sv) : sv;
    } else if (typeof sv === typeof dv || dv === null) out[k] = sv;
  }
  return out as T;
}

function read<T>(key: string, defaults: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? mergeDefaults(defaults, JSON.parse(raw)) : defaults;
  } catch {
    return defaults;
  }
}

/** State mirrored to localStorage (writes are debounced). */
export function usePersistentState<T>(key: string, defaults: T): [T, (updater: (prev: T) => T) => void] {
  const [value, setValue] = useState<T>(() => read(key, defaults));
  const timer = useRef<number | null>(null);
  useEffect(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* storage full or blocked: settings just won't persist */
      }
    }, 200);
  }, [key, value]);
  const update = useCallback((updater: (prev: T) => T) => setValue(updater), []);
  return [value, update];
}
