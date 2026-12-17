import { useEffect, useSyncExternalStore } from 'react';
import { noteBus, type NoteEvent } from './noteBus';

/** Notes currently sounding (held or sustained), sorted. */
export function useActiveNotes(): number[] {
  return useSyncExternalStore(noteBus.subscribe, noteBus.getActive, noteBus.getActive);
}

/** Subscribe to raw note events for the lifetime of the component. */
export function useNoteEvents(handler: (e: NoteEvent) => void, deps: unknown[] = []): void {
  useEffect(() => noteBus.onEvent(handler), deps);
}
