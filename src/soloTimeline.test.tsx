// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './App';
import { synth } from './audio/synth';
import type { SoloBacking } from './audio/soloBacking';
import { noteBus } from './input/noteBus';
import { AppProvider } from './state/AppContext';
import type { Settings } from './state/settings';

const storageKey = 'chord-coach:settings';
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const lengthOf = (name: string) => screen.getByRole('slider', { name: 'Length of ' + name });
const values = () => [...document.querySelectorAll('.timeline-handle')].map((el) => Number(el.getAttribute('aria-valuenow')));
const badges = () => [...document.querySelectorAll('.timeline-len')].map((el) => el.textContent);

function renderSolo(solo: Partial<Settings['solo']> = {}, lang = 'en') {
  localStorage.setItem(storageKey, JSON.stringify({ mode: 'solo', monitor: false, lang, solo }));
  return render(<AppProvider><App /></AppProvider>);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  noteBus.clear();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Solo timeline', () => {
  it('shows four bars, previews snapped lengths, persists drags and resets to uniform timing', () => {
    renderSolo({ source: 'preset:I-vi-IV-V' });
    expect(screen.getByText('4/4')).toBeTruthy();
    expect(screen.getByText('4 bars · 16 beats')).toBeTruthy();
    for (let n = 1; n <= 4; n++) expect(screen.getByText('Bar ' + n)).toBeTruthy();
    expect(screen.queryByText('Reset lengths')).toBeNull();

    // jsdom models only one mouse and doesn't implement touch pointer capture.
    const timeline = document.querySelector('.solo-timeline')!;
    const capture = vi.spyOn(timeline, 'setPointerCapture').mockImplementation(() => {});
    vi.spyOn(timeline, 'hasPointerCapture').mockReturnValue(true);
    const release = vi.spyOn(timeline, 'releasePointerCapture').mockImplementation(() => {});
    const slider = lengthOf('Cmaj7');
    const track = slider.closest('.timeline-track')!;
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 60));
    expect(slider.getAttribute('aria-valuetext')).toBe('4 beats (1 bar)');
    fireEvent.pointerDown(slider, { pointerId: 1, clientX: 200 });
    expect(screen.getByText('4 beats · 1 bar').dataset.barAligned).toBe('true');
    fireEvent.pointerMove(slider, { pointerId: 1, clientX: 299 });
    expect(values()).toEqual([6, 4, 4, 4]);
    expect(screen.getByText('6 beats · 1.5 bars').dataset.barAligned).toBe('false');
    expect(screen.getByText('4.5 bars · 18 beats').dataset.barAligned).toBe('false');
    expect(document.querySelectorAll('.timeline-row')).toHaveLength(2);
    expect(document.querySelectorAll('.chord-card .chord-name')).toHaveLength(4);
    expect(lengthOf('G7').closest('.timeline-continuation')).toBeTruthy();
    fireEvent.pointerUp(slider, { pointerId: 1 });
    expect(document.querySelector('.timeline-tooltip')).toBeNull();
    expect(badges()).toEqual(['6', '4', '4', '4']);
    advance(220);
    expect(JSON.parse(localStorage.getItem(storageKey)!).solo.chordBeats).toEqual([6, 4, 4, 4]);

    fireEvent.pointerDown(slider, { pointerId: 2, clientX: 300, pointerType: 'touch' });
    expect(capture).toHaveBeenLastCalledWith(2);
    fireEvent.pointerMove(timeline, { pointerId: 2, clientX: 200 });
    expect(slider.dataset.barAligned).toBe('true');
    fireEvent.pointerMove(slider, { pointerId: 2, clientX: 100 });
    fireEvent.pointerUp(slider, { pointerId: 2 });
    expect(release).toHaveBeenLastCalledWith(2);
    expect(screen.getByText('3.5 bars · 14 beats')).toBeTruthy();
    fireEvent.pointerDown(slider, { pointerId: 3, clientX: 100 });
    fireEvent.pointerCancel(timeline, { pointerId: 3 });
    expect(release).toHaveBeenLastCalledWith(3);
    expect(document.querySelector('.timeline-tooltip')).toBeNull();
    advance(220);
    expect(JSON.parse(localStorage.getItem(storageKey)!).solo.chordBeats).toEqual([2, 4, 4, 4]);
    fireEvent.click(screen.getByText('Reset lengths'));
    expect(values()).toEqual([4, 4, 4, 4]);
    expect(badges()).toEqual(['4', '4', '4', '4']);
    expect(screen.getByText('4 bars · 16 beats').dataset.barAligned).toBe('true');
    advance(220);
    expect(JSON.parse(localStorage.getItem(storageKey)!).solo.chordBeats).toEqual([]);
  });

  it('supports keyboard steps, bounds and focus across row breaks', () => {
    renderSolo();
    const step = (key: string, value: number, shiftKey = false) => {
      expect(fireEvent.keyDown(lengthOf('Cmaj7'), { key, shiftKey })).toBe(false);
      expect(lengthOf('Cmaj7').getAttribute('aria-valuenow')).toBe(String(value));
      expect(badges()).toEqual(['4', '4', String(value)]);
      expect(document.activeElement).toBe(lengthOf('Cmaj7'));
    };
    step('ArrowRight', 5);
    step('ArrowLeft', 4);
    step('ArrowRight', 8, true);
    step('ArrowUp', 9);
    step('ArrowDown', 8);
    step('ArrowLeft', 4, true);
    step('Home', 1);
    step('ArrowLeft', 1);
    step('End', 16);
    step('ArrowRight', 16);
    expect(values()).toEqual([4, 4, 16]);
  });

  it('keeps index lengths while editing a chart and clears them for new sources and bulk lengths', () => {
    renderSolo({ source: 'custom', custom: 'Dm7 G7 Cmaj7', chordBeats: [2, 5, 6] });
    const input = screen.getByRole('textbox', { name: 'Chords or Roman numerals' });
    fireEvent.change(input, { target: { value: 'Dm7 oops Cmaj7' } });
    fireEvent.change(input, { target: { value: 'Dm7 G9 Cmaj7 | Am7' } });
    expect(values()).toEqual([2, 5, 6, 4]);
    fireEvent.change(input, { target: { value: 'Dm7 G9' } });
    fireEvent.change(input, { target: { value: 'Dm7 G9 C' } });
    expect(values()).toEqual([2, 5, 4]);
    fireEvent.change(screen.getByLabelText('Progression'), { target: { value: 'preset:ii-V-I' } });
    expect(values()).toEqual([4, 4, 4]);
    fireEvent.keyDown(lengthOf('Dm7'), { key: 'Home' });
    fireEvent.change(screen.getByLabelText('Beats per chord'), { target: { value: '8' } });
    expect(values()).toEqual([8, 8, 8]);
    expect(screen.queryByText('Reset lengths')).toBeNull();
  });

  it('wraps every two bars on mobile and localizes fractional lengths in Norwegian', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderSolo({ chordBeats: [6, 4, 4] }, 'no');
    expect(screen.getByText('3,5 takter · 14 slag')).toBeTruthy();
    expect(screen.getByText('Takt 3').closest('.timeline-row')).toBe(document.querySelectorAll('.timeline-row')[1]);
    expect(screen.getByLabelText('Lengde på Dm7').getAttribute('aria-valuetext')).toBe('6 slag (1,5 takter)');
    expect(screen.getByText('Tilbakestill lengder')).toBeTruthy();
    expect(screen.getByLabelText('Lengde på G7').closest('.timeline-continuation')).toBeTruthy();
  });

  it('moves the repeat and unused beats together when the loop crosses a row boundary', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderSolo({ chordBeats: [2, 2, 4] });
    const timeline = document.querySelector('.solo-timeline')!;
    expect(timeline.getAttribute('data-flush')).toBe('true');
    expect(timeline.querySelector('.timeline-unused')).toBeNull();

    fireEvent.keyDown(lengthOf('Cmaj7'), { key: 'ArrowRight' });
    const rows = timeline.querySelectorAll('.timeline-row');
    expect(timeline.getAttribute('data-flush')).toBe('false');
    expect(rows[0].querySelector('.timeline-repeat, .timeline-unused')).toBeNull();
    expect(rows[1].querySelector<SVGElement>('.timeline-repeat')?.style.left).toBe('12.5%');
    expect(rows[1].querySelector<HTMLElement>('.timeline-unused')?.style.gridColumn).toBe('2 / -1');
    expect(screen.getByText('Bar 4').parentElement?.dataset.unused).toBe('true');
  });

  it('schedules uneven chords, grades anticipated changes and carries the next downbeat into pass two', () => {
    const start = Date.now();
    const now = () => (Date.now() - start) / 1000;
    const band = { countIn: vi.fn(), play: vi.fn(), stop: vi.fn(), setMix: vi.fn() };
    vi.spyOn(synth, 'createSoloBacking').mockReturnValue(band as unknown as SoloBacking);
    vi.spyOn(synth, 'ensure').mockReturnValue({ currentTime: 0 } as AudioContext);
    vi.spyOn(synth, 'now').mockImplementation(now);
    vi.spyOn(synth, 'outputTime').mockImplementation(now);
    renderSolo({ tempo: 120, beatsPerChord: 8, chordBeats: [2, 6, 4] });
    const current = () => document.querySelector('.chord-card-current .chord-name')?.textContent;
    fireEvent.click(screen.getByText('Start loop'));
    advance(2000);
    expect(document.querySelector('.timeline-playhead')).toBeNull();
    advance(1100); // Beat 1.9, just before G7
    expect(band.play.mock.calls[0][4].chordBeats).toEqual([2, 6, 4]);
    expect(current()).toBe('Dm7');
    act(() => noteBus.noteOn(71, 90, 'midi')); // B belongs to G7
    advance(100);
    expect(current()).toBe('G7');
    expect(document.querySelector('.timeline-tick[aria-current]')?.textContent).toBe('3');
    const head = document.querySelector<HTMLElement>('.timeline-playhead')!;
    expect(head.style.left).toBe('12.5%');
    const position = head.style.transform;
    advance(150);
    expect(head.style.transform).not.toBe(position);
    advance(2850);
    expect(current()).toBe('Cmaj7');
    advance(1900); // Beat 11.9, anticipating the next Dm7
    act(() => noteBus.noteOn(65, 90, 'midi'));
    expect(document.querySelector('.summaries')).toBeNull();
    advance(100);
    expect(current()).toBe('Dm7');
    expect(document.querySelector('.summaries')?.textContent).toContain('Pass 1: 100% chord tones on strong beats (1/1)');
    expect(screen.getByText('This pass: 1 notes, 100% chord tones on strong beats')).toBeTruthy();
    fireEvent.keyDown(lengthOf('Dm7'), { key: 'ArrowRight' });
    expect(band.stop).toHaveBeenCalledOnce();
    expect(document.querySelector('.timeline-playhead')).toBeNull();
  });
});
