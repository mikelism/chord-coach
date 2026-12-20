/**
 * Computer-keyboard piano mapping. Uses physical key codes so it works the
 * same on Norwegian, English and other layouts:
 *
 *   W E   T Y U   O P        (black keys)
 *  A S D F G H J K L Ø Æ     (white keys, Ø/Æ are Semicolon/Quote positions)
 *
 * Z / X shift the octave, Space holds the sustain pedal.
 */
import { noteBus } from './noteBus';

/** Semitone offset from the base C for each physical key. */
export const KEY_OFFSETS: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
  Quote: 17,
  BracketRight: 18,
  Backslash: 19,
};

/** Printed legends for the physical positions on Norwegian and US keyboards. */
export function computerLabels(base: number, lang: 'no' | 'en'): Record<number, string> {
  const punctuation: Record<string, string> = lang === 'no'
    ? { Semicolon: 'Ø', Quote: 'Æ', BracketRight: '¨', Backslash: "'" }
    : { Semicolon: ';', Quote: "'", BracketRight: ']', Backslash: '\\' };
  return Object.fromEntries(Object.entries(KEY_OFFSETS).map(([code, offset]) => [
    base + offset, punctuation[code] ?? code.slice(3),
  ]));
}

export const MIN_BASE = 24;
export const MAX_BASE = 96;

export function noteForCode(code: string, base: number): number | null {
  const off = KEY_OFFSETS[code];
  return off === undefined ? null : base + off;
}

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLInputElement && ['checkbox', 'range', 'radio'].includes(t.type)) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

export interface ComputerKeyboardOptions {
  getBase: () => number;
  setBase: (base: number) => void;
  velocity?: number;
}

/** Install global listeners; returns a cleanup function. */
export function installComputerKeyboard(opts: ComputerKeyboardOptions): () => void {
  const down = new Map<string, number>();

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
    if (e.code === 'Space') {
      if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') return;
      e.preventDefault();
      if (e.repeat) return;
      noteBus.setPedal(true);
      return;
    }
    if (e.repeat) {
      if (KEY_OFFSETS[e.code] !== undefined) e.preventDefault();
      return;
    }
    if (e.code === 'KeyZ' || e.code === 'KeyX') {
      const next = opts.getBase() + (e.code === 'KeyZ' ? -12 : 12);
      if (next >= MIN_BASE && next <= MAX_BASE) opts.setBase(next);
      return;
    }
    const note = noteForCode(e.code, opts.getBase());
    if (note === null) return;
    e.preventDefault();
    down.set(e.code, note);
    noteBus.noteOn(note, opts.velocity ?? 90, 'computer');
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space') {
      noteBus.setPedal(false);
      return;
    }
    const note = down.get(e.code);
    if (note === undefined) return;
    down.delete(e.code);
    noteBus.noteOff(note);
  };

  const onBlur = () => {
    for (const note of down.values()) noteBus.noteOff(note);
    down.clear();
    noteBus.setPedal(false);
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    onBlur();
  };
}
