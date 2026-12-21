/**
 * Web MIDI input: permission, device list with hot-plug, and routing of
 * note-on/off and sustain (CC64) into the shared note bus.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { synth } from '../audio/synth';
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
}

/**
 * @param selectedId device id, or ALL_INPUTS to listen to every input
 * @param autoConnect request access on mount (used when the user connected before)
 * @param onConnected called once access is granted
 * @param onActivity throttled callback for visual activity indicators (avoids React re-renders)
 */
export function useMidi(
  selectedId: string,
  autoConnect: boolean,
  onConnected?: () => void,
  onActivity?: () => void,
): UseMidi {
  const [status, setStatus] = useState<MidiStatus>(isMidiSupported() ? 'idle' : 'unsupported');
  const [devices, setDevices] = useState<MidiDevice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const accessRef = useRef<MIDIAccess | null>(null);
  const request = useRef(0);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const activityRef = useRef(0);
  const onActivityRef = useRef(onActivity);
  onActivityRef.current = onActivity;

  const handleMessage = useCallback((e: MIDIMessageEvent) => {
    const data = e.data;
    // Fast-path skip MIDI clock (0xf8), active sensing (0xfe) and other system messages.
    if (!data || data.length < 2 || data[0] >= 0xf0) return;
    const input = e.target as MIDIInput | null;
    const sel = selectedRef.current;
    if (sel !== ALL_INPUTS && input && input.id !== sel) return;
    const msg = parseMidiMessage(data);
    const time = e.timeStamp > 0 ? e.timeStamp : performance.now();
    switch (msg.type) {
      case 'noteOn':
        noteBus.noteOn(msg.note, msg.velocity, 'midi', time);
        break;
      case 'noteOff':
        noteBus.noteOff(msg.note, time);
        break;
      case 'sustain':
        noteBus.setPedal(msg.down, time);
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
      onActivityRef.current?.();
    }
  }, []);

  const refresh = useCallback(() => {
    const access = accessRef.current;
    if (!access) return;
    const sel = selectedRef.current;
    const list: MidiDevice[] = [];
    access.inputs.forEach((input) => {
      if (input.state !== 'connected') {
        input.onmidimessage = null;
        return;
      }
      list.push({ id: input.id, name: input.name || 'MIDI', manufacturer: input.manufacturer ?? '' });
      // Only bind active ports so unused devices (e.g. DAW clocks) don't wake the main thread.
      input.onmidimessage = sel === ALL_INPUTS || input.id === sel ? handleMessage : null;
    });
    setDevices(list);
  }, [handleMessage]);

  const connect = useCallback(() => {
    if (!isMidiSupported()) return;
    // Pre-warm AudioContext inside the Connect button gesture so the first MIDI note never cold-starts audio.
    synth.ensure();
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
        synth.ensure();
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

  // Selecting another device: drop held notes and detach listeners from unselected ports.
  useEffect(() => {
    noteBus.releaseSource('midi');
    noteBus.setPedal(false);
    refresh();
  }, [selectedId, refresh]);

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

  return { status, devices, error, connect };
}
