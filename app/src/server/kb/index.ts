import fs from 'node:fs';
import path from 'node:path';
import type { CardEntry, KnownIssueConfigEntry } from '@/domain/types';

export class KbConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KbConfigError';
  }
}

export interface ProductCard {
  productId: number;
  title: string;
  category: string;
  filePath: string;
  specText: string;
  knownIssuesText: string;
  entry: CardEntry;
}

/** Text of the `## <heading starting with name>` section, up to the next `## ` heading. */
function section(text: string, name: string): string {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).trim().startsWith(name));
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n').trim();
}

function parseCard(filePath: string): Omit<ProductCard, 'entry'> {
  const text = fs.readFileSync(filePath, 'utf8');
  const heading = /^#\s+(.+?)\s*$/m.exec(text);
  const id = /\*\*ID w bazie:\*\*\s*(\d+)/.exec(text);
  if (!heading || !id) {
    throw new KbConfigError(`Product card ${filePath} has no "# … - karta produktu" title or "**ID w bazie:**" line`);
  }
  return {
    productId: Number(id[1]),
    title: heading[1].replace(/\s*-\s*karta produktu\s*$/i, '').trim(),
    category: /\*\*Kategoria:\*\*\s*(.+)/.exec(text)?.[1].trim() ?? '',
    filePath,
    specText: section(text, 'Specyfikacja'),
    knownIssuesText: section(text, 'Znane problemy'),
  };
}

/** Loads all cards in kbDir; config and cards must match 1:1 by product ID. */
export function loadProductCards(kbDir: string, configEntries: KnownIssueConfigEntry[]): Map<number, ProductCard> {
  const files = fs.readdirSync(kbDir).filter((f) => f.endsWith('.md')).sort();
  const parsed = files.map((f) => parseCard(path.join(kbDir, f)));
  const config = new Map(configEntries.map((e) => [e.productId, e]));
  const cards = new Map<number, ProductCard>();

  for (const p of parsed) {
    const cfg = config.get(p.productId);
    if (!cfg) throw new KbConfigError(`Product card "${p.title}" (product ${p.productId}) has no entry in known-issues config`);
    const quote = p.knownIssuesText.split(/\r?\n\s*\r?\n/)[0].trim();
    cards.set(p.productId, { ...p, entry: { ...cfg, cardTitle: p.title, quote } });
  }
  for (const e of configEntries) {
    if (!cards.has(e.productId)) {
      throw new KbConfigError(`Known-issues config entry ${e.entryId} (product ${e.productId}) has no product card in ${kbDir}`);
    }
  }
  return cards;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/gi, 'l')
    .toLowerCase();

export interface CardSearchHit {
  productId: number;
  title: string;
  matchedText: string;
  score: number;
}

/** Case- and diacritics-insensitive token match over title, specification and known issues. */
export function searchProductCards(cards: Map<number, ProductCard>, query: string, limit = 3): CardSearchHit[] {
  const tokens = fold(query)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return [];
  const hits: CardSearchHit[] = [];
  for (const card of cards.values()) {
    const title = fold(card.title);
    const spec = fold(card.specText);
    const issues = fold(card.knownIssuesText);
    let score = 0;
    let specHits = 0;
    let issueHits = 0;
    for (const t of tokens) {
      if (title.includes(t)) score += 3;
      if (spec.includes(t)) {
        score += 1;
        specHits++;
      }
      if (issues.includes(t)) {
        score += 2;
        issueHits++;
      }
    }
    if (score === 0) continue;
    const matchedText = issueHits > 0 && issueHits >= specHits ? card.knownIssuesText : specHits > 0 ? card.specText : card.title;
    hits.push({ productId: card.productId, title: card.title, matchedText, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.productId - b.productId).slice(0, limit);
}
