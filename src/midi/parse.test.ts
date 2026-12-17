import { describe, expect, it } from 'vitest';
import { parseMidiMessage } from './parse';

describe('parseMidiMessage', () => {
  it('decodes note on/off on any channel', () => {
    expect(parseMidiMessage([0x90, 60, 100])).toEqual({ type: 'noteOn', note: 60, velocity: 100, channel: 0 });
    expect(parseMidiMessage([0x93, 62, 1])).toEqual({ type: 'noteOn', note: 62, velocity: 1, channel: 3 });
    expect(parseMidiMessage([0x80, 60, 64])).toEqual({ type: 'noteOff', note: 60, channel: 0 });
  });

  it('treats note-on with velocity 0 as note-off', () => {
    expect(parseMidiMessage([0x90, 60, 0])).toEqual({ type: 'noteOff', note: 60, channel: 0 });
  });

  it('decodes the sustain pedal (CC64)', () => {
    expect(parseMidiMessage([0xb0, 64, 127])).toEqual({ type: 'sustain', down: true, channel: 0 });
    expect(parseMidiMessage([0xb0, 64, 63])).toEqual({ type: 'sustain', down: false, channel: 0 });
    expect(parseMidiMessage([0xb0, 123, 0])).toEqual({ type: 'allNotesOff', channel: 0 });
  });

  it('ignores other messages', () => {
    expect(parseMidiMessage([0xb0, 1, 50])).toEqual({ type: 'other' });
    expect(parseMidiMessage([0xf8])).toEqual({ type: 'other' });
    expect(parseMidiMessage([0xe0, 0, 64])).toEqual({ type: 'other' });
  });
});
