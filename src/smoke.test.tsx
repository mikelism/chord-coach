import { describe, expect, it, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { AppProvider } from './state/AppContext';
import { App } from './App';
import { DEFAULT_SETTINGS, type ModeId } from './state/settings';

const store = new Map<string, string>();
const localStorageStub = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};

beforeEach(() => {
  store.clear();
  Object.defineProperty(globalThis, 'localStorage', { value: localStorageStub, configurable: true });
});

function render(mode: ModeId, lang: 'no' | 'en', extra: Record<string, unknown> = {}): string {
  store.set('chord-coach:settings', JSON.stringify({ ...DEFAULT_SETTINGS, mode, lang, ...extra }));
  return renderToString(
    <AppProvider>
      <App />
    </AppProvider>,
  );
}

describe('app smoke test (server render)', () => {
  const modes: ModeId[] = ['voicings', 'circle', 'progressions', 'borrowed', 'solo'];
  for (const mode of modes) {
    for (const lang of ['no', 'en'] as const) {
      it(`renders ${mode} in ${lang}`, () => {
        const html = render(mode, lang);
        expect(html).toContain('Chord Coach');
        expect(html).toContain('class="keyboard"');
      });
    }
  }

  it('shows the drill target and Norwegian UI by default', () => {
    const html = render('voicings', 'no');
    expect(html).toContain('Rootless');
    expect(html).toContain('Akkordtyper');
  });

  it('renders a custom progression and a borrowed-chord label', () => {
    const html = render('borrowed', 'no', {
      borrowed: { ...DEFAULT_SETTINGS.borrowed, source: 'custom', custom: 'I bVI bVII I' },
    });
    expect(html).toContain('lånt fra parallell moll');
    expect(html).toContain('A\u266D');
  });

  it('reports unparseable custom numerals', () => {
    const html = render('progressions', 'en', {
      prog: { ...DEFAULT_SETTINGS.prog, source: 'custom', custom: 'I foo V' },
    });
    expect(html).toContain('Could not read: foo');
  });

  it('renders the circle in another key', () => {
    const html = render('circle', 'en', { keyTonic: 'Eb', keyMode: 'major' });
    expect(html).toContain('E\u266D major');
    expect(html).toContain('B\u266D E\u266D A\u266D');
  });
});
