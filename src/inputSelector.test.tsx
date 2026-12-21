// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppProvider } from './state/AppContext';
import { App } from './App';
import { noteBus } from './input/noteBus';

const mount = () => render(<AppProvider><App /></AppProvider>);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const request = vi.fn<() => Promise<unknown>>();
const port = () => ({ id: 'keys', name: 'Stage Piano', state: 'connected', onmidimessage: null });
const access = () => ({
  inputs: new Map<string, ReturnType<typeof port>>(),
  onstatechange: null as null | ((event: { port: { type: string; state: string } }) => void),
});

function enableMidi() {
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: request, configurable: true });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  Reflect.deleteProperty(navigator, 'requestMIDIAccess');
  request.mockReset();
});

it('pans a narrow keyboard in whole octaves and follows changes to the shortcut octave', () => {
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: (entries: Pick<ResizeObserverEntry, 'contentRect'>[]) => void) {}
    observe(target: SVGSVGElement) {
      target.getScreenCTM = () => null;
      this.callback([{ contentRect: new DOMRect(0, 0, 360, 120) }]);
    }
    disconnect() {}
  });
  mount();
  const range = () => {
    const keys = document.querySelectorAll('.key-white');
    return [keys[0], keys[keys.length - 1]].map(key => Number(key.getAttribute('data-midi')));
  };
  const lower = screen.getByRole('button', { name: 'Vis lavere toner' });
  const higher = screen.getByRole('button', { name: 'Vis høyere toner' });
  expect(lower.closest('.dock-bar')).toBeTruthy();
  expect(range()).toEqual([60, 84]);
  fireEvent.click(higher);
  expect(range()).toEqual([72, 96]);
  expect(higher.hasAttribute('disabled')).toBe(true);
  fireEvent.keyDown(window, { code: 'KeyZ' });
  expect(range()).toEqual([48, 72]);
  fireEvent.click(lower);
  expect(range()).toEqual([36, 60]);
  expect(lower.hasAttribute('disabled')).toBe(true);
});

it('defaults to computer input, shows the mapping and remembers the selected input', async () => {
  enableMidi();
  localStorage.setItem('chord-coach:settings', JSON.stringify({ midiAuto: true }));
  request.mockResolvedValue(access());
  const app = mount();
  expect(screen.getByRole('button', { name: 'Datamaskintastatur', pressed: true })).toBeTruthy();
  expect(screen.queryByText('Koble til MIDI')).toBeNull();
  expect(request).not.toHaveBeenCalled();
  expect(screen.getByText('Mellomrom')).toBeTruthy();
  const shortcut = (n: number) => document.querySelector(`[data-midi="${n}"]`)?.parentElement?.querySelector('.shortcut')?.textContent;
  expect([60, 62, 64, 65].map(shortcut)).toEqual(['A', 'S', 'D', 'F']);
  fireEvent.keyDown(window, { code: 'KeyZ' });
  expect(shortcut(48)).toBe('A');
  fireEvent.keyDown(window, { code: 'KeyA' });
  expect(noteBus.getActive()).toEqual([48]);
  click('MIDI-tastatur');
  expect(noteBus.getActive()).toEqual([]);
  await screen.findByText('Ingen MIDI-enhet tilkoblet');
  await waitFor(() => expect(JSON.parse(localStorage.getItem('chord-coach:settings')!).inputMode).toBe('midi'));
  app.unmount();
  mount();
  expect(screen.getByRole('button', { name: 'MIDI-tastatur', pressed: true })).toBeTruthy();
  await screen.findByText('Ingen MIDI-enhet tilkoblet');
});

it('distinguishes empty access from denial, follows hot-plug and detaches MIDI when switching back', async () => {
  enableMidi();
  const midi = access();
  request.mockResolvedValue(midi);
  mount();
  click('MIDI-tastatur');
  expect(request).not.toHaveBeenCalled();
  expect(document.querySelector('.shortcut')).toBeNull();
  expect(screen.queryByText('Mellomrom')).toBeNull();
  fireEvent.keyDown(window, { code: 'KeyA' });
  fireEvent.keyDown(window, { code: 'Space' });
  expect(noteBus.isPedalDown()).toBe(false);
  expect(noteBus.getActive()).toEqual([]);
  click('Koble til MIDI');
  await screen.findByText('Ingen MIDI-enhet tilkoblet');
  expect(screen.queryByText(/avslått/)).toBeNull();
  click('EN');
  expect(screen.getByText('No MIDI device connected')).toBeTruthy();
  expect(screen.getByText('Tap the piano keys to play.')).toBeTruthy();

  const device = port();
  midi.inputs.set(device.id, device);
  act(() => midi.onstatechange!({ port: { type: 'input', state: 'connected' } }));
  expect(screen.getByRole('option', { name: 'Stage Piano' })).toBeTruthy();
  expect(screen.queryByText('No MIDI device connected')).toBeNull();
  const input = device as unknown as MIDIInput;
  act(() => input.onmidimessage!({ data: new Uint8Array([0x90, 65, 100]) } as MIDIMessageEvent));
  expect(noteBus.getActive()).toEqual([65]);
  click('Computer keyboard');
  expect(midi.onstatechange).toBeNull();
  expect(device.onmidimessage).toBeNull();
  expect(noteBus.getActive()).toEqual([]);
  fireEvent.keyDown(window, { code: 'KeyS' });
  expect(noteBus.getActive()).toEqual([62]);
});

it.each([
  ['NotAllowedError', 'MIDI-tilgang ble avslått.'],
  ['NotFoundError', 'Ingen MIDI-enhet tilkoblet'],
  ['InvalidStateError', 'Kunne ikke starte MIDI.'],
])('reports %s accurately and allows retry', async (name, message) => {
  enableMidi();
  request.mockRejectedValue(new DOMException('', name));
  mount();
  click('MIDI-tastatur');
  click('Koble til MIDI');
  await screen.findByText(message);
  expect(screen.getByText('Koble til MIDI')).toBeTruthy();
});

it('ignores a pending permission grant after switching away from MIDI', async () => {
  enableMidi();
  const midi = access();
  const device = port();
  midi.inputs.set(device.id, device);
  let grant!: (access: unknown) => void;
  request.mockReturnValue(new Promise((resolve) => { grant = resolve; }));
  mount();
  click('MIDI-tastatur');
  click('Koble til MIDI');
  click('Datamaskintastatur');
  await act(async () => grant(midi));
  expect(midi.onstatechange).toBeNull();
  expect(device.onmidimessage).toBeNull();
});

it('only listens to the selected MIDI port and ignores realtime clock messages', async () => {
  enableMidi();
  const midi = access();
  const p1 = { ...port(), id: 'keys', name: 'Stage Piano' };
  const p2 = { ...port(), id: 'daw', name: 'DAW Clock' };
  midi.inputs.set(p1.id, p1);
  midi.inputs.set(p2.id, p2);
  request.mockResolvedValue(midi);
  mount();
  click('MIDI-tastatur');
  click('Koble til MIDI');
  await screen.findByRole('option', { name: 'Stage Piano' });

  // Initially listening to all inputs.
  expect(p1.onmidimessage).not.toBeNull();
  expect(p2.onmidimessage).not.toBeNull();

  // MIDI realtime clock (0xf8) is ignored without affecting active notes.
  const input1 = p1 as unknown as MIDIInput;
  act(() => input1.onmidimessage!({ data: new Uint8Array([0xf8]), timeStamp: 50 } as MIDIMessageEvent));
  expect(noteBus.getActive()).toEqual([]);

  // Selecting only Stage Piano detaches DAW Clock so unused devices don't wake the main thread.
  fireEvent.change(screen.getByLabelText('MIDI-enhet'), { target: { value: 'keys' } });
  expect(p1.onmidimessage).not.toBeNull();
  expect(p2.onmidimessage).toBeNull();
});

it('keeps playing after toggling note names and leaves custom progression entry alone', () => {
  mount();
  const names = screen.getByRole('checkbox', { name: 'Tonenavn' });
  fireEvent.click(names);
  fireEvent.keyDown(names, { code: 'KeyF' });
  expect(noteBus.getActive()).toEqual([65]);
  fireEvent.keyUp(names, { code: 'KeyF' });
  click('Progresjoner');
  fireEvent.change(screen.getByLabelText('Progresjon'), { target: { value: 'custom' } });
  const editor = screen.getByRole('textbox');
  fireEvent.keyDown(editor, { code: 'KeyF' });
  expect(noteBus.getActive()).toEqual([]);
});
