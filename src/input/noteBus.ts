/**
 * Central note state shared by every input source (MIDI, on-screen keys,
 * computer keyboard). Tracks physically held notes, notes kept sounding by
 * the sustain pedal, and emits sound events for the synth and the modes.
 */

export type NoteSource = 'midi' | 'screen' | 'computer';

export type NoteEvent =
  | { type: 'on'; note: number; velocity: number; source: NoteSource; time: number }
  | { type: 'off'; note: number; time: number }
  | { type: 'pedal'; down: boolean; time: number };

type Listener = () => void;
type EventListener = (e: NoteEvent) => void;

export class NoteBus {
  private held = new Map<number, { velocity: number; source: NoteSource }>();
  private sustained = new Set<number>();
  private pedal = false;
  private listeners = new Set<Listener>();
  private priorityEventListeners = new Set<EventListener>();
  private eventListeners = new Set<EventListener>();
  private snapshot: number[] = [];
  private heldSnapshot: number[] = [];

  noteOn(note: number, velocity: number, source: NoteSource, time: number = performance.now()): void {
    if (this.held.has(note) || this.sustained.has(note)) {
      // Re-strike: stop the sounding copy first so the synth retriggers.
      this.sustained.delete(note);
      this.emit({ type: 'off', note, time });
    }
    this.held.set(note, { velocity, source });
    this.emit({ type: 'on', note, velocity, source, time });
    this.changed();
  }

  noteOff(note: number, time: number = performance.now()): void {
    if (!this.held.has(note)) return;
    this.held.delete(note);
    if (this.pedal) {
      this.sustained.add(note);
    } else {
      this.emit({ type: 'off', note, time });
    }
    this.changed();
  }

  setPedal(down: boolean, time: number = performance.now()): void {
    if (down === this.pedal) return;
    this.pedal = down;
    this.emit({ type: 'pedal', down, time });
    if (!down) {
      for (const note of this.sustained) this.emit({ type: 'off', note, time });
      this.sustained.clear();
    }
    this.changed();
  }

  /** Release every note from one source (e.g. when a MIDI device is unplugged). */
  releaseSource(source: NoteSource): void {
    for (const [note, info] of [...this.held]) if (info.source === source) this.noteOff(note);
  }

  /** Stop everything, including sustained notes. */
  clear(): void {
    const now = performance.now();
    for (const note of [...this.held.keys(), ...this.sustained]) this.emit({ type: 'off', note, time: now });
    this.held.clear();
    this.sustained.clear();
    this.changed();
  }

  isPedalDown(): boolean {
    return this.pedal;
  }

  isHeld(note: number): boolean {
    return this.held.has(note);
  }

  /** Sorted notes currently sounding (held + sustained). Stable reference between changes. */
  getActive = (): number[] => this.snapshot;

  /** Sorted notes physically held. */
  getHeld = (): number[] => this.heldSnapshot;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  onEvent(fn: EventListener, options?: { priority?: boolean }): () => void {
    const set = options?.priority ? this.priorityEventListeners : this.eventListeners;
    set.add(fn);
    return () => set.delete(fn);
  }

  private emit(e: NoteEvent): void {
    for (const fn of this.priorityEventListeners) fn(e);
    for (const fn of this.eventListeners) fn(e);
  }

  private changed(): void {
    this.heldSnapshot = [...this.held.keys()].sort((a, b) => a - b);
    this.snapshot = [...new Set([...this.held.keys(), ...this.sustained])].sort((a, b) => a - b);
    for (const fn of this.listeners) fn();
  }
}

export const noteBus = new NoteBus();
