// @vitest-environment jsdom
/**
 * Integration tests: drive the app through the note bus the way a MIDI
 * keyboard (or the computer keyboard) would, and check what the player sees.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AppProvider } from './state/AppContext';
import { App } from './App';
import { DEFAULT_SETTINGS, type Settings } from './state/settings';
import { noteBus } from './input/noteBus';
import { synth } from './audio/synth';
import type { SoloBacking } from './audio/soloBacking';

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

    play(60);
    expect(document.querySelector('[data-midi="65"].outline-missing')).toBeTruthy();
    expect(document.querySelector('[data-midi="60"].outline-missing')).toBeNull();
    release(60);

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

describe('solo backing', () => {
  it('plays named and Roman chords in order and blocks an unreadable change', () => {
    renderApp({ mode: 'solo', lang: 'en' });
    fireEvent.change(screen.getByLabelText('Progression'), { target: { value: 'custom' } });
    const editor = screen.getByRole('textbox', { name: 'Chords or Roman numerals' });
    fireEvent.change(editor, { target: { value: 'C/E ii7 G7alt Cmaj9' } });
    expect([...document.querySelectorAll('.chord-card .chord-name')].map((card) => card.textContent))
      .toEqual(['C/E', 'Dm7', 'G7alt', 'Cmaj9']);
    fireEvent.change(editor, { target: { value: 'C/E oops G7alt Cmaj9' } });
    expect(screen.getByText(/Could not read.*oops/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start loop' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('switches in one click, remembers each sound and leaves piano shortcuts available', () => {
    renderApp({ mode: 'solo', lang: 'en' });
    const sound = screen.getByLabelText('Backing sound') as HTMLSelectElement;
    expect(screen.getByRole('radio', { name: 'Jazz hop', checked: true })).toBeTruthy();
    fireEvent.change(sound, { target: { value: 'organ' } });
    const dream = screen.getByRole('radio', { name: 'Dream pop' });
    fireEvent.click(dream);
    expect(sound.value).toBe('pad');
    fireEvent.keyDown(dream, { code: 'KeyA' });
    expect(noteBus.getActive()).toEqual([60]);
    fireEvent.keyUp(dream, { code: 'KeyA' });
    fireEvent.click(screen.getByRole('radio', { name: 'Disco funk' }));
    expect(sound.value).toBe('ep');
    fireEvent.click(screen.getByRole('radio', { name: 'Jazz hop' }));
    expect(sound.value).toBe('organ');
  });

  it('keeps a saved sound, counts in and changes the mix independently of the player', () => {
    vi.useFakeTimers();
    try {
      const start = Date.now();
      const band = { countIn: vi.fn(), play: vi.fn(), stop: vi.fn(), setMix: vi.fn() };
      vi.spyOn(synth, 'createSoloBacking').mockReturnValue(band as unknown as SoloBacking);
      vi.spyOn(synth, 'ensure').mockReturnValue({ currentTime: 0 } as AudioContext);
      vi.spyOn(synth, 'now').mockImplementation(() => (Date.now() - start) / 1000);
      // A returning player has no groove or per-loop volume stored yet.
      localStorage.setItem('chord-coach:settings', JSON.stringify({
        mode: 'solo', lang: 'en', volume: 0.4, solo: { backingPreset: 'pad', tempo: 120 },
      }));
      render(<AppProvider><App /></AppProvider>);
      fireEvent.click(screen.getByRole('button', { name: 'Start loop' }));
      expect(synth.createSoloBacking).toHaveBeenCalledWith(0.55);
      act(() => vi.advanceTimersByTime(2150));
      expect(band.countIn).toHaveBeenCalledTimes(4);
      expect(band.play.mock.calls[0][4]).toMatchObject({ groove: 'jazzHop', backingPreset: 'pad', drums: true });
      fireEvent.click(screen.getByRole('radio', { name: 'Dream pop' }));
      fireEvent.click(screen.getByLabelText('Drums'));
      fireEvent.change(screen.getByRole('slider', { name: 'Backing volume' }), { target: { value: '0' } });
      expect(band.setMix).toHaveBeenCalledWith(0, true);
      expect((screen.getByRole('slider', { name: 'Volume' }) as HTMLInputElement).value).toBe('0.4');
      act(() => vi.advanceTimersByTime(500));
      expect(band.play.mock.calls[1][4]).toMatchObject({ groove: 'dreamPop', tempo: 120, drums: false });
      expect(band.play.mock.calls[1][2]).toBe(band.play.mock.calls[0][2]);
      expect(band.countIn).toHaveBeenCalledTimes(4);
      expect(band.stop).not.toHaveBeenCalled();
      expect(JSON.parse(localStorage.getItem('chord-coach:settings')!).solo).toMatchObject({ backingVolume: 0, groove: 'dreamPop' });
      // Simulate the audio clock continuing while the tab's timer was suspended.
      vi.setSystemTime(start + 6590);
      act(() => vi.advanceTimersByTime(25));
      expect(band.play.mock.calls.map(([beat]) => beat)).toEqual([0, 1, 9]);
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
      expect(band.stop).toHaveBeenCalledOnce();
      act(() => vi.advanceTimersByTime(1000));
      expect(band.play).toHaveBeenCalledTimes(3);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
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
    expect(document.documentElement.lang).toBe('nb');
    expect(screen.getByText('Akkordtyper')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    expect(screen.getByText('Chord qualities')).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
    fireEvent.click(screen.getByRole('button', { name: 'NO' }));
    expect(document.documentElement.lang).toBe('nb');
  });
});

describe('practice transitions and stats', () => {
  it('clears latched keys, sustained notes and the pedal across navigation paths', () => {
    renderApp();
    act(() => {
      noteBus.noteOn(65, 90, 'screen');
      noteBus.setPedal(true);
      noteBus.noteOn(61, 90, 'computer');
      noteBus.noteOff(61);
    });
    expect(status()).toContain('Du spilte');
    fireEvent.click(screen.getByRole('button', { name: 'Progresjoner' }));
    expect(noteBus.getActive()).toEqual([]);
    expect(noteBus.isPedalDown()).toBe(false);
    expect(status()).toContain('Spill ii7');
    play(61);
    fireEvent.click(screen.getByRole('button', { name: /Toneart/ }));
    expect(noteBus.getActive()).toEqual([]);
    play(61);
    fireEvent.click(screen.getByRole('button', { name: /Øv ii-V-I/ }));
    expect(noteBus.getActive()).toEqual([]);
  });

  it('separates solved attempts, clean attempts and average solve time in both languages', () => {
    const stats = { attempts: 4, clean: 2, solved: 3, totalMs: 7500, bestMs: 2000 };
    localStorage.setItem('chord-coach:stats', JSON.stringify({ drill: { 'Cmaj7|rootlessA': stats } }));
    renderApp({ lang: 'en' });
    expect(document.documentElement.lang).toBe('en');
    const summary = document.querySelector('.drill-stats summary')!;
    expect(summary.textContent).toContain('Solved 3 / 4');
    expect(summary.textContent).toContain('Error-free attempts 50%');
    expect(summary.textContent).toContain('Avg. time to solve 2.5 s');
    fireEvent.click(screen.getByRole('button', { name: 'NO' }));
    expect(summary.textContent).toContain('Løst 3 / 4');
    expect(summary.textContent).toContain('Feilfrie forsøk 50%');
    expect(summary.textContent).toContain('Snittid per løsning 2,5 s');
  });
});
