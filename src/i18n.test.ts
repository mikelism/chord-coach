import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DICTIONARIES, translate } from './i18n';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(name) && !name.endsWith('.test.ts') ? [p] : [];
  });
}

describe('i18n', () => {
  it('has the same keys in every language', () => {
    expect(Object.keys(DICTIONARIES.en).sort()).toEqual(Object.keys(DICTIONARIES.no).sort());
  });

  it('defines every literal key used in the source', () => {
    const root = fileURLToPath(new URL('.', import.meta.url));
    const used = new Set<string>();
    for (const file of sourceFiles(root)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\bt\(\s*'([a-zA-Z]+\.[a-zA-Z0-9]+)'/g)) used.add(m[1]);
    }
    const missing = [...used].filter((k) => !(k in DICTIONARIES.no));
    expect(missing).toEqual([]);
    expect(used.size).toBeGreaterThan(50);
  });

  it('interpolates parameters and falls back to the key', () => {
    expect(translate('no', 'drill.missing', { notes: 'C og E' })).toBe('Mangler C og E.');
    expect(translate('en', 'drill.missing', { notes: 'C and E' })).toBe('Missing C and E.');
    expect(translate('en', 'no.such.key')).toBe('no.such.key');
  });

  it('formats the example feedback from the spec', () => {
    expect(
      translate('no', 'drill.wrongNotes', { played: 'F♯', chord: 'Dm7', type: 'rootless A', notes: 'F-A-C-E' }),
    ).toBe('Du spilte F♯, men Dm7 rootless A er F-A-C-E.');
  });
});
