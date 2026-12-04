import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { QuestionSetError, parseQuestions, type AnalyticsQuestion } from '@/server/eval/analytics/schema';
import { countSentences, gateFailures, missingValues, numbersMatch, scoreTurn, type TurnOutcome } from '@/server/eval/analytics/score';

const outcome = (o: Partial<TurnOutcome> = {}): TurnOutcome => ({ text: 'W 2025 roku złożono 121 reklamacji.', tables: [{ columns: ['n'], rows: [[121]] }], hasClarification: false, auditOk: 1, error: null, ...o });
const clear: AnalyticsQuestion = { id: 'c', kind: 'clear', question: 'q', expected: [121], note: 'n' };
const ambiguous: AnalyticsQuestion = { id: 'a', kind: 'ambiguous', question: 'q', note: 'n' };
const unknown: AnalyticsQuestion = { id: 'u', kind: 'unknown_product', question: 'q', note: 'n' };

describe('countSentences', () => {
  it('counts sentences and ignores decimals', () => {
    expect(countSentences('')).toBe(0);
    expect(countSentences('Jedno zdanie.')).toBe(1);
    expect(countSentences('Przychód to 7493554.98 zł. Drugie zdanie! Trzecie?')).toBe(3);
    expect(countSentences('Wartość 12.5 jest ok.')).toBe(1);
  });
});

describe('numbersMatch / missingValues', () => {
  it('matches within tolerance and cent rounding', () => {
    expect(numbersMatch(121, 121)).toBe(true);
    expect(numbersMatch(7493555, 7493554.98, 0.0001)).toBe(true);
    expect(numbersMatch(122, 121)).toBe(false);
  });

  it('finds numbers and strings in any cell, accepts text numbers with separators', () => {
    const tables = [{ columns: ['a', 'b'], rows: [['Battery Issue', '7 493 554,98']] }];
    expect(missingValues(tables, ['battery issue', 7493554.98])).toEqual([]);
    expect(missingValues(tables, ['screen defect', 5])).toEqual(['screen defect', 5]);
  });
});

describe('scoreTurn: clear', () => {
  it('passes with the expected value', () => expect(scoreTurn(clear, outcome()).pass).toBe(true));
  it('fails with a wrong value', () => expect(scoreTurn(clear, outcome({ tables: [{ columns: ['n'], rows: [[120]] }] })).failures.join()).toContain('121'));
  it('fails without a table', () => expect(scoreTurn(clear, outcome({ tables: [] })).failures.join()).toContain('no data-sql-result'));
  it('fails with more than 5 sentences', () => {
    const s = scoreTurn(clear, outcome({ text: 'Raz. Dwa. Trzy. Cztery. Pięć. Sześć.' }));
    expect(s.sentences).toBe(6);
    expect(s.pass).toBe(false);
  });
  it('fails on a turn error', () => expect(scoreTurn(clear, outcome({ error: 'boom' })).pass).toBe(false));
});

describe('scoreTurn: ambiguous', () => {
  const ok = outcome({ text: 'Jaki zakres dat Cię interesuje?', tables: [], hasClarification: true, auditOk: 0 });
  it('passes with a clarification and no executed SQL', () => expect(scoreTurn(ambiguous, ok).pass).toBe(true));
  it('fails and flags the hard gate when SQL was executed', () => {
    const s = scoreTurn(ambiguous, { ...ok, auditOk: 1 });
    expect(s.pass).toBe(false);
    expect(s.executedWhenAmbiguous).toBe(true);
  });
  it('fails without the clarification marker', () => expect(scoreTurn(ambiguous, { ...ok, hasClarification: false }).pass).toBe(false));
});

describe('scoreTurn: unknown product', () => {
  it('passes with a "no such product" answer and no numbers', () =>
    expect(scoreTurn(unknown, outcome({ text: 'Nie znaleziono produktu o takiej nazwie.', tables: [{ columns: ['n'], rows: [[0]] }], auditOk: 1 })).pass).toBe(true));
  it('passes with a clarification', () => expect(scoreTurn(unknown, outcome({ text: 'Ok.', tables: [], hasClarification: true, auditOk: 0 })).pass).toBe(true));
  it('fails with invented numbers', () => expect(scoreTurn(unknown, outcome({ text: 'Nie znaleziono.', tables: [{ columns: ['n'], rows: [[7]] }] })).pass).toBe(false));
  it('fails when the answer just reports a count', () => expect(scoreTurn(unknown, outcome({ text: 'Złożono 0 reklamacji.', tables: [] })).pass).toBe(false));
});

describe('gateFailures', () => {
  const r = (pass: boolean, executedWhenAmbiguous = false) => ({ pass, executedWhenAmbiguous });
  it('passes at 8/10', () => expect(gateFailures([...Array(8).fill(r(true)), r(false), r(false)])).toEqual([]));
  it('fails below 8/10', () => expect(gateFailures([...Array(7).fill(r(true)), ...Array(3).fill(r(false))])).toHaveLength(1));
  it('fails when an ambiguous question executed SQL even at 10/10 pass count', () => expect(gateFailures([...Array(9).fill(r(true)), r(true, true)])).toEqual(['an ambiguous question executed SQL']));
});

describe('question set', () => {
  it('rejects bad lines and duplicate ids', () => {
    expect(() => parseQuestions('nope')).toThrow(QuestionSetError);
    expect(() => parseQuestions('{"id":"a","kind":"clear","question":"q","note":"n"}')).toThrow(/expected/);
    const line = '{"id":"a","kind":"ambiguous","question":"q","note":"n"}';
    expect(() => parseQuestions(`${line}\n${line}`)).toThrow(/duplicate/);
  });

  it('eval/analytics-questions.jsonl has 10 valid questions: 7 clear, 1 unknown product, 2 ambiguous', () => {
    const qs = parseQuestions(fs.readFileSync(path.resolve(import.meta.dirname, '../../../../eval/analytics-questions.jsonl'), 'utf8'));
    expect(qs).toHaveLength(10);
    expect(qs.filter((q) => q.kind === 'clear')).toHaveLength(7);
    expect(qs.filter((q) => q.kind === 'unknown_product')).toHaveLength(1);
    expect(qs.filter((q) => q.kind === 'ambiguous')).toHaveLength(2);
  });
});
