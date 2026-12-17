/** Decoded MIDI channel message (only what the app needs). */
export type MidiMessage =
  | { type: 'noteOn'; note: number; velocity: number; channel: number }
  | { type: 'noteOff'; note: number; channel: number }
  | { type: 'sustain'; down: boolean; channel: number }
  | { type: 'allNotesOff'; channel: number }
  | { type: 'other' };

/** Decode a raw MIDI message. Note-on with velocity 0 is a note-off; CC64 >= 64 is pedal down. */
export function parseMidiMessage(data: ArrayLike<number>): MidiMessage {
  if (data.length < 2) return { type: 'other' };
  const status = data[0] & 0xf0;
  const channel = data[0] & 0x0f;
  const d1 = data[1];
  const d2 = data.length > 2 ? data[2] : 0;
  switch (status) {
    case 0x90:
      return d2 > 0 ? { type: 'noteOn', note: d1, velocity: d2, channel } : { type: 'noteOff', note: d1, channel };
    case 0x80:
      return { type: 'noteOff', note: d1, channel };
    case 0xb0:
      if (d1 === 64) return { type: 'sustain', down: d2 >= 64, channel };
      if (d1 === 123 || d1 === 120) return { type: 'allNotesOff', channel };
      return { type: 'other' };
    default:
      return { type: 'other' };
  }
}
