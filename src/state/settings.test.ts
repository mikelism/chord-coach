import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeDefaults } from './settings';

describe('saved solo timing', () => {
  it('keeps saved lengths and per-style instruments', () => {
    const solo = { chordBeats: [2, 6, 4], styleSounds: { disco: 'organ' } };
    expect(mergeDefaults(DEFAULT_SETTINGS, { solo }).solo).toMatchObject(solo);
  });

  it('starts uniform for old settings and ignores corrupt non-array lengths', () => {
    for (const chordBeats of [undefined, null, {}, '4', 42]) {
      expect(mergeDefaults(DEFAULT_SETTINGS, { solo: { chordBeats } }).solo.chordBeats).toEqual([]);
    }
  });
});
