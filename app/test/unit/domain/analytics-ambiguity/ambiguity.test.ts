import { describe, expect, it } from 'vitest';
import { CLARIFICATION_PART_TYPE, findAmbiguousPeriod, hasClarification, needsClarification } from '@/domain/analytics-ambiguity';

describe('findAmbiguousPeriod (ADR-005 3.1)', () => {
  it.each([
    ['Ile reklamacji ostatnio?', 'ostatnio'],
    ['Ile zwrotów było niedawno', 'niedawno'],
    ['Co się działo w ostatnim czasie z routerami?', 'w ostatnim czasie'],
    ['Jak wyglądały reklamacje ostatnimi czasy?', 'ostatnimi czasy'],
    ['OSTATNIO było ich więcej', 'ostatnio'],
    ['Co było w  ostatnim\nczasie?', 'w ostatnim czasie'],
    ['ostatnio, w tym roku', 'ostatnio'],
  ])('flags %j', (text, word) => {
    expect(findAmbiguousPeriod(text)).toBe(word);
  });

  it.each([
    'Ile reklamacji złożono w 2025 roku?',
    'Ile zwrotów w ostatnim kwartale?',
    'Ile reklamacji w ostatnich 30 dniach?',
    'Ile było ostatniowych zdarzeń?',
    '',
  ])('does not flag %j', (text) => {
    expect(findAmbiguousPeriod(text)).toBeNull();
  });
});

describe('hasClarification', () => {
  it('is true only when a data-clarification part is present', () => {
    expect(CLARIFICATION_PART_TYPE).toBe('data-clarification');
    expect(hasClarification([{ type: 'text' }, { type: 'data-clarification' }])).toBe(true);
    expect(hasClarification([{ type: 'text' }])).toBe(false);
    expect(hasClarification(undefined)).toBe(false);
  });
});

describe('needsClarification', () => {
  it('requires clarification for an ambiguous message when the previous assistant message did not ask', () => {
    expect(needsClarification('Ile reklamacji ostatnio?', false)).toBe(true);
  });
  it('does not require it after a clarifying exchange', () => {
    expect(needsClarification('Ile reklamacji ostatnio?', true)).toBe(false);
    expect(needsClarification('Od 1 maja do 30 czerwca 2026', true)).toBe(false);
  });
  it('does not require it for an unambiguous message', () => {
    expect(needsClarification('Ile reklamacji w 2025?', false)).toBe(false);
  });
});
