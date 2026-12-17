/**
 * Web MIDI input: permission, device list with hot-plug, and routing of
 * note-on/off and sustain (CC64) into the shared note bus.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { noteBus } from '../input/noteBus';
import { parseMidiMessage } from './parse';

export type MidiStatus = 'unsupported' | 'idle' | 'pending' | 'ready' | 'denied' | 'failed' | 'empty';

export interface MidiDevice {
  id: string;
  name: string;
  manufacturer: string;
}

export const ALL_INPUTS = 'all';

export function isMidiSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
}

export interface UseMidi {
  status: MidiStatus;
  devices: MidiDevice[];
  error: string | null;
  connect: () => void;
  /** last time a message arrived (for an activity light) */
  lastActivity: number;
}

/**
 * @param selectedId device id, or ALL_INPUTS to listen to every input
 * @param autoConnect request access on mount (used when the user connected before)
 */
export function useMidi(selectedId: string, autoConnect: boolean, onConnected?: () => void): UseMidi {
  const [status, setStatus] = useState<MidiStatus>(isMidiSupported() ? 'idle' : 'unsupported');
  const [devices, setDevices] = useState<MidiDevice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lastActivity, setLastActivity] = useState(0);
  const accessRef = useRef<MIDIAccess | null>(null);
  const request = useRef(0);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const activityRef = useRef(0);

  const handleMessage = useCallback((e: MIDIMessageEvent) => {
    const input = e.target as MIDIInput | null;
    const sel = selectedRef.current;
    if (sel !== ALL_INPUTS && input && input.id !== sel) return;
    if (!e.data) return;
    const msg = parseMidiMessage(e.data);
    switch (msg.type) {
      case 'noteOn':
        noteBus.noteOn(msg.note, msg.velocity, 'midi');
        break;
      case 'noteOff':
        noteBus.noteOff(msg.note);
        break;
      case 'sustain':
        noteBus.setPedal(msg.down);
        break;
      case 'allNotesOff':
        noteBus.releaseSource('midi');
        break;
      default:
        return;
    }
    const now = performance.now();
    if (now - activityRef.current > 120) {
      activityRef.current = now;
      setLastActivity(now);
    }
  }, []);

  const refresh = useCallback(() => {
    const access = accessRef.current;
    if (!access) return;
    const list: MidiDevice[] = [];
    access.inputs.forEach((input) => {
      if (input.state !== 'connected') return;
      list.push({ id: input.id, name: input.name || 'MIDI', manufacturer: input.manufacturer ?? '' });
      // Assigning onmidimessage implicitly opens the port.
      input.onmidimessage = handleMessage;
    });
    setDevices(list);
  }, [handleMessage]);

  const connect = useCallback(() => {
    if (!isMidiSupported()) return;
    const id = ++request.current;
    setStatus('pending');
    setError(null);
    navigator
      .requestMIDIAccess({ sysex: false })
      .then((access) => {
        if (id !== request.current) return;
        accessRef.current = access;
        access.onstatechange = (ev) => {
          const port = (ev as MIDIConnectionEvent).port;
          if (port && port.type === 'input' && port.state === 'disconnected') {
            // A device vanished mid-performance: release its notes so nothing hangs.
            noteBus.releaseSource('midi');
            noteBus.setPedal(false);
          }
          refresh();
        };
        refresh();
        setStatus('ready');
        onConnected?.();
      })
      .catch((err: unknown) => {
        if (id !== request.current) return;
        const name = err && typeof err === 'object' && 'name' in err ? err.name : undefined;
        if (name === 'NotFoundError') setStatus('empty');
        else if (name === 'NotAllowedError' || name === 'SecurityError') setStatus('denied');
        else setStatus('failed');
        setError(err instanceof Error ? err.message : String(err));
      });
  }, [refresh, onConnected]);

  useEffect(() => {
    if (autoConnect && status === 'idle') connect();
    // Only on mount / when autoConnect flips on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoConnect]);

  // Selecting another device: drop notes held on the previous one.
  useEffect(() => {
    noteBus.releaseSource('midi');
    noteBus.setPedal(false);
  }, [selectedId]);

  useEffect(
    () => () => {
      request.current++;
      const access = accessRef.current;
      if (!access) return;
      access.onstatechange = null;
      access.inputs.forEach((input) => {
        input.onmidimessage = null;
      });
    },
    [],
  );

  return { status, devices, error, connect, lastActivity };
}
