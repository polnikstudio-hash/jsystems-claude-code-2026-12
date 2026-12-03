import { JEV_QUESTION_IDS, type Thresholds } from '@/domain/types';
import { replayActual } from './replay';
import type { EvalResult } from './report';

/** 0.50 .. 0.95 step 0.05, exact two-decimal values. */
export const THRESHOLD_GRID: readonly number[] = Array.from({ length: 10 }, (_, i) => (50 + i * 5) / 100);

export interface TuneRow {
  thresholds: Thresholds;
  correctDecision: number;
  correctRoute: number;
  /** (correctDecision + correctRoute) / (2 * total). */
  accuracy: number;
  /** Cases routed auto whose decision differs from expected.decision. */
  wrongAuto: number;
}

interface TuneBase {
  total: number;
  /** Grid size. */
  candidates: number;
  /** Candidates with wrongAuto = 0. */
  safeCandidates: number;
  /** Stored/current thresholds evaluated the same way, for comparison. */
  current: TuneRow | null;
  /** Best safe candidates, best first (at most TABLE_SIZE). */
  table: TuneRow[];
}
export type TuneResult = (TuneBase & { status: 'ok'; best: TuneRow }) | (TuneBase & { status: 'no_safe_thresholds' });

const TABLE_SIZE = 10;

function evaluate(results: readonly EvalResult[], thresholds: Thresholds, validRuleIds: Set<string>): TuneRow {
  let correctDecision = 0;
  let correctRoute = 0;
  let wrongAuto = 0;
  for (const r of results) {
    const a = replayActual(r, thresholds, validRuleIds);
    if (!a) continue; // errored or no inputs: stays wrong, never auto
    const okDecision = a.decision === r.expected.decision;
    if (okDecision) correctDecision++;
    if (a.route === r.expected.route) correctRoute++;
    if (a.route === 'auto' && !okDecision) wrongAuto++;
  }
  const denom = results.length * 2;
  return { thresholds, correctDecision, correctRoute, accuracy: denom === 0 ? 0 : (correctDecision + correctRoute) / denom, wrongAuto };
}

const sum = (t: Thresholds) => JEV_QUESTION_IDS.reduce((s, id) => s + Math.round(t[id] * 100), 0);

/** Better = more correct answers; ties go to higher thresholds (sum, then question order). */
function compare(a: TuneRow, b: TuneRow): number {
  const score = (r: TuneRow) => r.correctDecision + r.correctRoute;
  if (score(a) !== score(b)) return score(b) - score(a);
  if (sum(a.thresholds) !== sum(b.thresholds)) return sum(b.thresholds) - sum(a.thresholds);
  for (const id of JEV_QUESTION_IDS) if (a.thresholds[id] !== b.thresholds[id]) return b.thresholds[id] - a.thresholds[id];
  return 0;
}

/** ADR-004 §3.4: exhaustive grid replay; maximise accuracy subject to no wrong automatic decision. */
export function tune(results: readonly EvalResult[], validRuleIds: Set<string>, currentThresholds: Thresholds | null = null): TuneResult {
  const safe: TuneRow[] = [];
  let candidates = 0;
  const [q0, q1, q2, q3] = JEV_QUESTION_IDS;
  for (const a of THRESHOLD_GRID)
    for (const b of THRESHOLD_GRID)
      for (const c of THRESHOLD_GRID)
        for (const d of THRESHOLD_GRID) {
          candidates++;
          const row = evaluate(results, { [q0]: a, [q1]: b, [q2]: c, [q3]: d } as Thresholds, validRuleIds);
          if (row.wrongAuto === 0) safe.push(row);
        }
  safe.sort(compare);
  const base: TuneBase = {
    total: results.length,
    candidates,
    safeCandidates: safe.length,
    current: currentThresholds ? evaluate(results, currentThresholds, validRuleIds) : null,
    table: safe.slice(0, TABLE_SIZE),
  };
  return safe.length === 0 ? { ...base, status: 'no_safe_thresholds' } : { ...base, status: 'ok', best: safe[0] };
}

export function renderTuneTable(r: TuneResult): string {
  const fmt = (row: TuneRow) =>
    `| ${JEV_QUESTION_IDS.map((id) => row.thresholds[id].toFixed(2)).join(' | ')} | ${row.correctDecision} | ${row.correctRoute} | ${(row.accuracy * 100).toFixed(1)}% | ${row.wrongAuto} |`;
  const head = `| ${JEV_QUESTION_IDS.join(' | ')} | decisions correct | routes correct | accuracy | wrong auto |\n|${'---|'.repeat(JEV_QUESTION_IDS.length + 4)}`;
  const lines = [`Cases: ${r.total}; candidates: ${r.candidates}; safe (no wrong auto): ${r.safeCandidates}`, ''];
  if (r.current) lines.push('Current thresholds:', head, fmt(r.current), '');
  if (r.status === 'no_safe_thresholds') lines.push('No safe thresholds: every candidate produces a wrong automatic decision. Fix the rules, prompts or labels instead.');
  else lines.push('Best safe candidates:', head, ...r.table.map(fmt));
  return lines.join('\n');
}
