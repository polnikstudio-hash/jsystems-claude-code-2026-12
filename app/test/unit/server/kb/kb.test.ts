import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadKnownIssues } from '@/server/config';
import { KbConfigError, loadProductCards, searchProductCards } from '@/server/kb';

const kbDir = path.resolve(process.cwd(), '../course-materials/exercise-data/kb');

describe('loadProductCards (real cards and config)', () => {
  const entries = loadKnownIssues();
  const cards = loadProductCards(kbDir, entries);

  it('loads 12 cards keyed by product ID', () => {
    expect(cards.size).toBe(12);
    expect([...cards.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('resolves X15 Creator by ID to its own card, not the X15 card', () => {
    const creator = cards.get(12)!;
    expect(creator.title).toBe('Nexon X15 Creator');
    expect(creator.category).toBe('laptop');
    expect(creator.entry.classification).toBe('info');
    expect(creator.entry.cardTitle).toBe('Nexon X15 Creator');
    expect(creator.entry.quote).toContain('Creator');
    expect(cards.get(1)!.title).toBe('Nexon X15');
  });

  it('extracts quote as the first paragraph of the known-issues section', () => {
    const x15 = cards.get(1)!;
    expect(x15.entry.quote.startsWith('Znany problem')).toBe(true);
    expect(x15.knownIssuesText).toContain(x15.entry.quote);
    expect(x15.specText).toContain('Procesor');
    expect(path.basename(x15.filePath)).toBe('nexon-x15.md');
  });
});

describe('loadProductCards mismatches', () => {
  const entries = loadKnownIssues();

  it('throws naming a config product without a card', () => {
    const extra = [...entries, { productId: 99, entryId: 'ghost', classification: 'none' as const, symptom: 's' }];
    expect(() => loadProductCards(kbDir, extra)).toThrow(KbConfigError);
    expect(() => loadProductCards(kbDir, extra)).toThrow(/99/);
  });

  it('throws naming a card without a config entry', () => {
    const fewer = entries.filter((e) => e.productId !== 12);
    expect(() => loadProductCards(kbDir, fewer)).toThrow(/Nexon X15 Creator/);
  });

  it('throws for a card file without an ID or title', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-test-'));
    try {
      fs.writeFileSync(path.join(dir, 'a.md'), '# Something - karta produktu\n\n- **Kategoria:** laptop\n');
      expect(() => loadProductCards(dir, [])).toThrow(/a\.md/);
      fs.writeFileSync(path.join(dir, 'a.md'), 'no heading\n- **ID w bazie:** 3\n');
      expect(() => loadProductCards(dir, [])).toThrow(/a\.md/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('handles a card without specification or known-issues sections', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-test-'));
    try {
      fs.writeFileSync(path.join(dir, 'a.md'), '# Alpha - karta produktu\n\n- **ID w bazie:** 5\n');
      const cfg = [{ productId: 5, entryId: 'a', classification: 'none' as const, symptom: 's' }];
      const card = loadProductCards(dir, cfg).get(5)!;
      expect(card.category).toBe('');
      expect(card.specText).toBe('');
      expect(card.entry.quote).toBe('');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('searchProductCards', () => {
  const cards = loadProductCards(kbDir, loadKnownIssues());

  it('finds by title, case- and diacritics-insensitively', () => {
    const r = searchProductCards(cards, 'SONICWAVE');
    expect(r[0].productId).toBe(9);
    expect(r[0].score).toBeGreaterThan(0);
    expect(r[0].title).toBe('SonicWave ANC 700');
  });

  it('matches known-issue text ignoring diacritics', () => {
    const r = searchProductCards(cards, 'trzeszczenie sluchawki');
    expect(r[0].productId).toBe(9);
    expect(r[0].matchedText).toContain('trzeszczenie');
    const r2 = searchProductCards(cards, 'słuchawki');
    expect(r2.length).toBeGreaterThan(0);
  });

  it('matches specification text', () => {
    const r = searchProductCards(cards, 'OLED 3840x2160');
    expect(r.map((x) => x.productId)).toContain(12);
  });

  it('respects the limit, ordering and empty results', () => {
    const r = searchProductCards(cards, 'nexon', 2);
    expect(r).toHaveLength(2);
    expect(r[0].score).toBeGreaterThanOrEqual(r[1].score);
    expect(searchProductCards(cards, 'nexon')).toHaveLength(3);
    expect(searchProductCards(cards, 'zzzzqqq')).toEqual([]);
    expect(searchProductCards(cards, '  !! ')).toEqual([]);
  });

  it('falls back to title text when only the title matches', () => {
    const r = searchProductCards(cards, 'velar');
    expect(r.length).toBeGreaterThan(0);
    expect(r[0].matchedText.length).toBeGreaterThan(0);
  });
});
