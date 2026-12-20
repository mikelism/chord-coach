# Chord Coach

A browser app for practising piano harmony (voicings, progressions, modal interchange and improvisation) with a real MIDI keyboard, the on-screen keyboard or your computer keyboard.

Vite + React + TypeScript. No backend and no API keys: everything runs in the browser and settings/stats live in `localStorage`. The UI is Norwegian (bokmål) by default with an English toggle (NO/EN in the top bar).

## Features

**Input**

Choose **Computer keyboard** or **MIDI keyboard** in the top toolbar. The choice is saved locally. Computer mode starts immediately and labels the corresponding piano keys. MIDI mode turns off computer shortcuts and shows the connection controls. Mouse and touch work in both modes. Switching modes releases all notes and sustain.

- Web MIDI with a device picker ("all inputs" or one device), hot-plug (devices appear and disappear live; notes from an unplugged device are released), note-on/off with velocity and the sustain pedal (CC64).
- On-screen keyboard (61 keys from C2 to C7, extended when an octave shift moves shortcuts outside that range) for mouse, pen and multi-touch, with glissando and velocity from how far down the key you press. "Latch" mode lets a mouse build chords one click at a time.
- Computer keyboard on physical key positions, so it works on Norwegian and English layouts alike: `A S D F G H J K L Ø Æ` = white keys, `W E T Y U O P` = black keys, `Z`/`X` = octave down/up, `Space` = sustain pedal.
- Held notes are shown live on the keyboard, with optional note names spelled in the current key.

**Sound**

- The built-in Web Audio synth has electric piano, pad and organ presets. Solo has its own softer instruments, bass, drums and stereo effects. All sounds are generated locally.
- "Hear my playing" (monitoring) can be switched off when your keyboard makes its own sound.

**Modes**

1. **Voicings drill.** A chord symbol and a voicing type: rootless A, rootless B, shell (1-3-7 / 1-7-3), drop-2 or close position. Covers maj7, m7, 7, m7b5, dim7, 6/9 and 7alt (6/9 and 7alt as shell and rootless). Chords cycle through all 12 keys chromatically, around the circle (in fourths or fifths) or randomly. Wrong notes turn red the moment you press them, missing notes are outlined where your hand is, and a short reason explains the problem (e.g. "Du spilte F, men Cmaj7 Rootless A er E-G-B-D."). The chord is judged when the held notes settle; octave and inversion are free wherever the voicing type allows. Per-chord success rate (clean solves) and time-to-correct are tracked.
2. **Circle of fifths.** Interactive SVG circle with major keys, relative minors and key signatures. Clicking sets the global key used by every mode. Shows the key signature, scale and the diatonic triads/seventh chords (click to hear and see them), and starts a ii-V-I walk around the circle.
3. **Progressions by scale degree.** Presets (I-vi-IV-V, ii-V-I, vi-IV-I-V, I-V-vi-IV, iii-vi-ii-V-I, minor iiø-V-i) or your own Roman numerals (`ii7 V7 Imaj7`, `I bVII IV I`, `V7/V`). Shows numerals and chord names in the current key, can add diatonic sevenths, and can walk the circle after each round. Play at your own pace, or with a metronome in tempo (chords you miss are marked). Each chord is checked (3rd, 7th and alterations required; root and fifth optional; available tensions allowed) and you get voice-leading feedback: total semitone movement from the previous chord and, when there is one, a smoother voicing you can listen to.
4. **Borrowed chords (modal interchange).** iv, bVI, bVII, bIII, ii° and v in major-key progressions, either from presets or mixed into a base progression at random. Each borrowed chord is labelled with its source mode(s), e.g. "lånt fra parallell moll / mixolydisk".
5. **Solo.** Pick a progression, tempo and style. Jazz hop has swung hats and a relaxed backbeat, Disco funk has a four-on-the-floor kick and octave bass, and Dream pop has a half-time feel and arpeggios. A soft four-beat count-in leads into the loop. The keyboard shows chord tones in green, scale tones in blue and outside notes in orange. Follow the current chord, next chord and suggested scale as you play. After each pass, check the percentage of chord tones on beats 1 and 3.

### Playing with the Solo backing

- Click a style or focus the selector and use the arrow keys. Changes land on the next scheduled beat, keeping your place and tempo. Solo remembers the **Backing sound** you choose for each style.
- Adjust **Backing volume** independently of your playing, or switch bass and drums off individually.
- Under **Progression → Custom**, enter chord names (`Dm7 G7 Cmaj7`), Roman numerals (`ii7 V7 Imaj7`) or a mix (`C/E ii7 G7alt Cmaj9`). Named chords keep their written pitches. Roman numerals follow the selected key and seventh setting.

## Running it

Requires Node.js 20 or newer.

```bash
npm install
npm run dev      # dev server at http://localhost:5173
npm run build    # type-check and build the static site into dist/
npm test         # Vitest unit and integration tests
```

`dist/` is a plain static site. On Vercel the Vite preset works as is (build command `npm run build`, output directory `dist`).

## MIDI browser support

| Browser | Web MIDI |
| --- | --- |
| Chrome / Edge (desktop) | Yes. The browser asks for permission the first time you press "Koble til MIDI". |
| Firefox | Recent versions support it behind a permission prompt (site permission add-on). |
| Safari (macOS / iPadOS / iOS) | No Web MIDI. Use the on-screen or computer keyboard. |

Web MIDI only works on `https://` or `localhost`. Audio starts after your first click or key press (browser autoplay rules).

## Testing without a MIDI device

The whole app works without MIDI:

- Turn on **Lås toner / Latch notes** (on by default with a mouse) and click keys on the on-screen keyboard to build a chord; click again to release a note, or press **Slipp alle / Release all**.
- On a tablet, play chords with several fingers. Coarse-pointer devices start with latch off and computer input selected, so you can play the on-screen piano without connecting hardware.
- Use the computer keyboard (`A`...`Æ`, `W E T Y U O P`, `Z`/`X` for octaves, `Space` for sustain).

Automated tests mock Web MIDI access, device changes and permission errors in `src/inputSelector.test.tsx`. In addition, `src/integration.test.tsx` drives the app through the shared note bus exactly like MIDI input does.

## Project structure

```
src/
  theory/        pure music theory (no DOM): notes, intervals, chords, scales,
                 diatonic/borrowed harmony, Roman numerals, voicings, recognition
  lib/           timing helpers (beats, strong beats, loop summaries), formatting
  input/         shared note bus, computer keyboard mapping, React hooks
  midi/          Web MIDI hook and message parser
  audio/         WebAudio synth and lookahead transport
  components/    on-screen keyboard
  modes/         the five practice modes
  state/         settings/stats persistence and app context
  i18n.ts        Norwegian and English dictionaries
```

### Theory conventions

- Notes are spelled (letter + accidental), so enharmonics are always correct for the key: `Db7` is Db-F-Ab-Cb, `F#m7b5` is F#-A-C-E, bVI in C is Ab.
- Roman numerals are measured from the major scale of the tonic (`bVI`, `bVII`, `iv`), upper case for major, lower case for minor, with suffixes `7`, `maj7`, `ø7`, `°`, `°7`, `+`, `6`, `6/9`, `sus4`, `7alt` and secondary chords as `V7/V`.
- Rootless A is 3-5-7-9 and B is 7-9-3-5 (dominant: 3-13-b7-9 and b7-9-3-13; 7alt: 3-b13-b7-#9 and b7-#9-3-b13).
