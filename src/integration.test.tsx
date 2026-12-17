// @vitest-environment jsdom
/**
 * Integration tests: drive the app through the note bus the way a MIDI
 * keyboard (or the computer keyboard) would, and check what the player sees.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppProvider } from './state/AppContext';
import { App } from './App';
import { DEFAULT_SETTINGS, type Settings } from './state/settings';
import { noteBus } from './input/noteBus';

function renderApp(patch: Partial<Settings> = {}) {
  localStorage.setItem('chord-coach:settings', JSON.stringify({ ...DEFAULT_SETTINGS, ...patch }));
  return render(
    <AppProvider>
      <App />
    </AppProvider>,
  );
}

const play = (...notes: number[]) => act(() => notes.forEach((n) => noteBus.noteOn(n, 90, 'midi')));
const release = (...notes: number[]) => act(() => notes.forEach((n) => noteBus.noteOff(n)));
const status = () => screen.getAllByRole('status')[0].textContent ?? '';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  act(() => noteBus.clear());
  act(() => noteBus.setPedal(false));
});

describe('voicings drill', () => {
  it('flags wrong notes at once, accepts the voicing and advances', async () => {
    renderApp({ mode: 'voicings', lang: 'no' });
    // Default drill: maj7/m7/7, rootless A/B, cycle of fourths from C -> first target Cmaj7 rootless A.
    expect(screen.getByText('Cmaj7')).toBeTruthy();
    expect(status()).toContain('Spill Cmaj7 som Rootless A');

    play(65); // F is not in E-G-B-D
    expect(status()).toBe('Du spilte F, men Cmaj7 Rootless A er E-G-B-D.');
    await act(() => new Promise((r) => setTimeout(r, 300))); // hold it long enough to count
    release(65);

    play(64, 67);
    expect(status()).toContain('Mangler');

    play(71, 74); // E G B D
    await waitFor(() => expect(status()).toContain('Riktig!'));
    await waitFor(() => expect(status()).toContain('Slipp tangentene'), { timeout: 2000 });
    expect(document.querySelector('.target-type')?.textContent).toContain('Rootless B');

    release(64, 67, 71, 74);
    expect(status()).toContain('Spill Cmaj7 som Rootless B');

    // Stats are persisted (debounced): one attempt, solved, not clean because of the F.
    await waitFor(() => {
      const stats = JSON.parse(localStorage.getItem('chord-coach:stats') ?? '{}');
      expect(stats.drill['Cmaj7|rootlessA']).toMatchObject({ attempts: 1, solved: 1, clean: 0 });
    });
  });

  it('explains order mistakes in English', async () => {
    renderApp({ mode: 'voicings', lang: 'en' });
    play(67, 71, 74, 76); // G B D E: right notes, not rootless A order
    await waitFor(() => expect(status()).toBe('Right notes, but Rootless A is E-G-B-D from the bottom.'));
  });
});

describe('progressions', () => {
  it('checks each chord and reports voice-leading movement', async () => {
    renderApp({ mode: 'progressions', lang: 'no' });
    expect(status()).toContain('Spill ii7: Dm7');

    play(65, 69, 72, 76); // Dm7: F A C E
    await waitFor(() => expect(status()).toContain('Spill V7: G7'));

    release(72);
    play(71); // G7: F A B E, one semitone of movement
    await waitFor(() => expect(status()).toContain('Spill Imaj7: Cmaj7'));
    expect(screen.getByText(/Dm7 til G7: 1 halvtoner/)).toBeTruthy();
    expect(screen.getByText(/Glatt stemmeføring/)).toBeTruthy();

    play(64);
    release(65); // Cmaj7: E A B E (the brief F+E overlap is a legato move, not a mistake)
    await waitFor(() => expect(status()).toContain('Runde ferdig! 3 av 3'));
  });

  it('flags notes outside the chord', () => {
    renderApp({ mode: 'progressions', lang: 'en' });
    play(65, 69, 73); // C# is not in Dm7
    expect(status()).toContain('You played C\u266F, but Dm7 is D-F-A-C.');
  });
});

describe('circle of fifths', () => {
  it('sets the global key when a wedge is clicked', () => {
    renderApp({ mode: 'circle', lang: 'no' });
    fireEvent.click(screen.getByRole('button', { name: 'G-dur' }));
    expect(screen.getByRole('heading', { name: 'G-dur' })).toBeTruthy();
    expect(screen.getAllByText('F\u266F').length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'E-moll' })[0]);
    expect(screen.getByRole('heading', { name: 'E-moll' })).toBeTruthy();
  });
});

describe('computer keyboard and sustain', () => {
  it('plays notes from physical key codes and holds them with Space', () => {
    renderApp({ mode: 'voicings' });
    fireEvent.keyDown(window, { code: 'KeyA' });
    expect(noteBus.getActive()).toEqual([60]);
    fireEvent.keyDown(window, { code: 'Space' });
    fireEvent.keyUp(window, { code: 'KeyA' });
    expect(noteBus.getActive()).toEqual([60]); // sustained
    expect(noteBus.getHeld()).toEqual([]);
    fireEvent.keyUp(window, { code: 'Space' });
    expect(noteBus.getActive()).toEqual([]);

    fireEvent.keyDown(window, { code: 'KeyX' }); // octave up
    fireEvent.keyDown(window, { code: 'KeyW' });
    expect(noteBus.getActive()).toEqual([73]);
    fireEvent.keyUp(window, { code: 'KeyW' });
  });

  it('switches the UI language', () => {
    renderApp({ mode: 'voicings', lang: 'no' });
    expect(screen.getByText('Akkordtyper')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByText('Chord qualities')).toBeTruthy();
  });
});
