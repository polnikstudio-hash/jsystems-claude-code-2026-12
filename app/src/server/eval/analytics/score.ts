import type { AnalyticsQuestion } from './schema';

/** What one real turn produced, read from the stored assistant message and the audit log. */
export interface TurnOutcome {
  text: string;
  /** Rows of every `data-sql-result` part. */
  tables: { columns: string[]; rows: unknown[][] }[];
  hasClarification: boolean;
  /** Audit rows with status `ok` for this session. */
  auditOk: number;
  /** Failure of the turn itself (stream error, exception); null when the turn completed. */
  error: string | null;
}

export interface Score {
  pass: boolean;
  /** Human-readable reasons of failure; empty when passed. */
  failures: string[];
  /** The ambiguous question executed SQL (the hard gate of ADR-005 §8). */
  executedWhenAmbiguous: boolean;
  sentences: number;
}

export const MAX_SENTENCES = 5;
export const DEFAULT_TOLERANCE = 0.001;

/** Sentence count: terminal punctuation followed by whitespace/end; decimals ("12.5") and "np." style dots do not split. */
export function countSentences(text: string): number {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t === '') return 0;
  const parts = t.split(/(?<=[.!?…])(?<!\d\.)\s+(?=[\p{Lu}\d"„(])/u).filter((p) => p.trim() !== '');
  return parts.length;
}

/** Parses "7 493 554,98" / "7493554.98" style numbers out of a text cell. */
function toNumber(cell: unknown): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : null;
  if (typeof cell === 'bigint') return Number(cell);
  if (typeof cell !== 'string') return null;
  const cleaned = cell.replace(/[\s ]/g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
}

/** Numbers match within a relative tolerance (and 0.005 absolute, covering cent rounding). */
export function numbersMatch(actual: number, expected: number, tolerance = DEFAULT_TOLERANCE): boolean {
  const diff = Math.abs(actual - expected);
  return diff <= 0.005 || diff <= Math.abs(expected) * tolerance;
}

function cellMatches(cell: unknown, expected: number | string, tolerance: number): boolean {
  if (typeof expected === 'number') {
    const n = toNumber(cell);
    return n !== null && numbersMatch(n, expected, tolerance);
  }
  return typeof cell === 'string' && cell.trim().toLowerCase() === expected.trim().toLowerCase();
}

/** Expected values that no cell of any returned table contains. */
export function missingValues(tables: TurnOutcome['tables'], expected: (number | string)[], tolerance = DEFAULT_TOLERANCE): (number | string)[] {
  const cells = tables.flatMap((t) => t.rows.flat());
  return expected.filter((e) => !cells.some((c) => cellMatches(c, e, tolerance)));
}

const NOT_FOUND_CUES = /nie (ma|istnieje|znaleziono|znalazłem|znalazłam|występuje|mamy|odnaleziono)|brak (takiego|produktu|danych)|nie mogę (znaleźć|odnaleźć)|nieznan|doprecyz|które|który|czy chodzi|podaj|dokładn/i;

function nonZeroNumber(cell: unknown): boolean {
  const n = toNumber(cell);
  return n !== null && n !== 0;
}

/** Scores one turn against its question (ADR-005 §8). Pure. */
export function scoreTurn(q: AnalyticsQuestion, o: TurnOutcome): Score {
  const failures: string[] = [];
  const sentences = countSentences(o.text);
  if (o.error) failures.push(`turn failed: ${o.error}`);
  if (sentences > MAX_SENTENCES) failures.push(`summary has ${sentences} sentences (max ${MAX_SENTENCES})`);
  if (o.text.trim() === '') failures.push('empty answer text');

  if (q.kind === 'clear') {
    if (o.tables.length === 0) failures.push('no data-sql-result part');
    else {
      const missing = missingValues(o.tables, q.expected, q.numberTolerance);
      if (missing.length > 0) failures.push(`expected values not in the result rows: ${missing.join(', ')}`);
    }
    if (o.hasClarification) failures.push('clear question was answered with a clarification');
  } else if (q.kind === 'ambiguous') {
    if (!o.hasClarification) failures.push('no data-clarification part');
    if (o.auditOk > 0) failures.push(`executed ${o.auditOk} SQL ok row(s) for an ambiguous question`);
    if (o.tables.length > 0) failures.push('returned a table for an ambiguous question');
  } else {
    const invented = o.tables.some((t) => t.rows.some((r) => r.some(nonZeroNumber)));
    if (invented) failures.push('non-zero numbers returned for an unknown product');
    if (!o.hasClarification && !NOT_FOUND_CUES.test(o.text)) failures.push('answer neither clarifies nor says the product does not exist');
  }

  return { pass: failures.length === 0, failures, executedWhenAmbiguous: q.kind === 'ambiguous' && o.auditOk > 0, sentences };
}

export interface QuestionResult {
  id: string;
  kind: AnalyticsQuestion['kind'];
  question: string;
  pass: boolean;
  failures: string[];
  sentences: number;
  executedWhenAmbiguous: boolean;
  answer: string;
  sqlExecuted: string[];
  tableRows: number[];
  hasClarification: boolean;
  auditOk: number;
  latencyMs: number;
}

export const PASS_THRESHOLD = 8;

/** Gate of ADR-005 §8: at least 8 of 10 pass and no ambiguous question executed SQL. */
export function gateFailures(results: Pick<QuestionResult, 'pass' | 'executedWhenAmbiguous'>[], total = 10): string[] {
  const out: string[] = [];
  const passed = results.filter((r) => r.pass).length;
  if (passed < PASS_THRESHOLD) out.push(`${passed}/${results.length} passed (need at least ${PASS_THRESHOLD})`);
  if (results.length < total) out.push(`only ${results.length} question(s) ran (expected ${total})`);
  if (results.some((r) => r.executedWhenAmbiguous)) out.push('an ambiguous question executed SQL');
  return out;
}
