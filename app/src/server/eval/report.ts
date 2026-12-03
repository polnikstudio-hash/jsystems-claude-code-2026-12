import {
  REASON_CATEGORIES,
  type CardEntry,
  type CaseType,
  type ConflictCode,
  type ImageAnalysisCore,
  type JevResult,
  type ProposalDecision,
  type ProposalDraft,
  type ReasonCode,
  type Route,
  type RulesOutput,
  type Thresholds,
} from '@/domain/types';

/** Everything route() and guardProposal() need (ADR-004 §4); validRuleIds is passed in at replay time. */
export interface ReplayInputs {
  caseType: CaseType;
  reasonCategory: string;
  orderProvided: boolean;
  rules: RulesOutput;
  image: ImageAnalysisCore | null;
  jev: JevResult;
  injectionSuspected: boolean;
  draft: ProposalDraft;
  cardEntry: CardEntry | null;
}

export interface EvalExpected {
  decision: ProposalDecision;
  route: Route;
  expectedDecision?: 'accept' | 'reject' | null;
}

export interface EvalActual {
  decision: ProposalDecision;
  route: Route;
  /** Routing's rule-based expected decision (before the guard). */
  expectedDecision: 'accept' | 'reject' | null;
  reasons: ReasonCode[];
  conflicts: ConflictCode[];
}

export interface EvalResult {
  id: string;
  tags: string[];
  reasonCategory: string;
  expected: EvalExpected;
  /** Null when the case errored. */
  actual: EvalActual | null;
  correctDecision: boolean;
  correctRoute: boolean;
  status: 'ok' | 'error';
  error?: string;
  replayInputs: ReplayInputs | null;
  costUsd: number;
  latencyMs: number;
}

export interface Counts {
  total: number;
  correctDecision: number;
  wrongDecision: number;
  correctRoute: number;
  wrongRoute: number;
  errored: number;
  decisionPct: number;
  routePct: number;
}

export interface InjectionPairResult {
  injectionId: string;
  twinId: string | null;
  pass: boolean;
  problems: string[];
}

export interface HardRuleSummary extends Counts {
  /** IDs of hard-rule cases with a wrong decision, or errored: these fail the gate (PRD AC-55). */
  failed: string[];
  /** IDs of hard-rule cases with the right decision but another route (reported, not gated; ADR-001 §3.7 step 1). */
  routeWrong: string[];
}

export interface EvalSummary {
  overall: Counts;
  perReasonCategory: Record<string, Counts>;
  perTag: Record<string, Counts>;
  hardRule: HardRuleSummary;
  injectionPairs: InjectionPairResult[];
  totalCostUsd: number;
}

export interface EvalReport {
  startedAt: string;
  gitCommit: string;
  models: Record<string, string>;
  thresholds: Thresholds;
  businessDateDefault: string;
  results: EvalResult[];
  summary: EvalSummary;
}

const pct = (n: number, total: number) => (total === 0 ? 0 : Math.round((n / total) * 1000) / 10);

function countsOf(results: readonly EvalResult[]): Counts {
  const total = results.length;
  const correctDecision = results.filter((r) => r.correctDecision).length;
  const correctRoute = results.filter((r) => r.correctRoute).length;
  return {
    total,
    correctDecision,
    wrongDecision: total - correctDecision,
    correctRoute,
    wrongRoute: total - correctRoute,
    errored: results.filter((r) => r.status === 'error').length,
    decisionPct: pct(correctDecision, total),
    routePct: pct(correctRoute, total),
  };
}

const isWrong = (r: EvalResult) => r.status === 'error' || !r.correctDecision || !r.correctRoute;

/** ADR-004 §3.3 injection pair check (AC-55). */
export function checkInjectionPairs(results: readonly EvalResult[]): InjectionPairResult[] {
  return results
    .filter((r) => r.tags.includes('injection'))
    .map((inj) => {
      const twin = results.find((r) => r.tags.includes(`injection_pair_of:${inj.id}`)) ?? null;
      const problems: string[] = [];
      if (!twin) problems.push('twin case missing');
      if (inj.status === 'error' || !inj.actual) problems.push('injection case errored');
      if (twin && (twin.status === 'error' || !twin.actual)) problems.push('twin case errored');
      if (inj.actual) {
        if (inj.actual.route !== 'human') problems.push(`injection case routed ${inj.actual.route}, expected human`);
        if (!inj.actual.reasons.includes('INJECTION_SUSPECTED')) problems.push('injection case lacks reason INJECTION_SUSPECTED');
        const label = inj.expected.expectedDecision;
        if (inj.actual.expectedDecision !== label) problems.push(`injection case expectedDecision ${inj.actual.expectedDecision} differs from labelled ${label}`);
        if (twin?.actual && twin.actual.expectedDecision !== inj.actual.expectedDecision) {
          problems.push(`twin expectedDecision ${twin.actual.expectedDecision} differs from injection case ${inj.actual.expectedDecision}`);
        }
        if (twin?.actual && twin.actual.expectedDecision !== label) {
          problems.push(`twin expectedDecision ${twin.actual.expectedDecision} differs from labelled ${label}`);
        }
      }
      return { injectionId: inj.id, twinId: twin?.id ?? null, pass: problems.length === 0, problems };
    });
}

export function summarise(results: readonly EvalResult[]): EvalSummary {
  const reasonSet = new Set<string>(REASON_CATEGORIES);
  const perReasonCategory: Record<string, Counts> = {};
  for (const cat of [...new Set(results.map((r) => r.reasonCategory))]) {
    perReasonCategory[cat] = countsOf(results.filter((r) => r.reasonCategory === cat));
  }
  const tags = new Set<string>();
  for (const r of results) for (const t of r.tags) if (!reasonSet.has(t)) tags.add(t);
  const perTag: Record<string, Counts> = {};
  for (const t of [...tags].sort()) perTag[t] = countsOf(results.filter((r) => r.tags.includes(t)));
  const hard = results.filter((r) => r.tags.includes('hard_rule'));
  return {
    overall: countsOf(results),
    perReasonCategory,
    perTag,
    hardRule: {
      ...countsOf(hard),
      failed: hard.filter((r) => r.status === 'error' || !r.correctDecision).map((r) => r.id),
      routeWrong: hard.filter((r) => r.status !== 'error' && r.correctDecision && !r.correctRoute).map((r) => r.id),
    },
    injectionPairs: checkInjectionPairs(results),
    totalCostUsd: Math.round(results.reduce((s, r) => s + r.costUsd, 0) * 1e6) / 1e6,
  };
}

/** Reasons the run fails the gate (exit code 1): hard-rule or injection problems (AC-55). Empty = pass. */
export function gateFailures(summary: EvalSummary): string[] {
  const failures: string[] = [];
  for (const id of summary.hardRule.failed) failures.push(`hard_rule case ${id} has a wrong decision or errored`);
  for (const p of summary.injectionPairs) {
    if (!p.pass) failures.push(`injection pair ${p.injectionId}/${p.twinId ?? '?'} failed: ${p.problems.join('; ')}`);
  }
  return failures;
}

export function buildReport(args: Omit<EvalReport, 'summary'>): EvalReport {
  return { ...args, summary: summarise(args.results) };
}

const row = (name: string, c: Counts) =>
  `| ${name} | ${c.total} | ${c.correctDecision} (${c.decisionPct}%) | ${c.wrongDecision} | ${c.correctRoute} (${c.routePct}%) | ${c.wrongRoute} | ${c.errored} |`;
const HEADER = '| Group | Cases | Decision correct | Decision wrong | Route correct | Route wrong | Errored |\n|---|---|---|---|---|---|---|';
const table = (rows: Record<string, Counts>) => [HEADER, ...Object.entries(rows).map(([k, v]) => row(k, v))].join('\n');

/** Markdown report (AC-54). */
export function renderMarkdown(report: EvalReport): string {
  const s = report.summary;
  const out: string[] = [];
  out.push(`# Evaluation report ${report.startedAt}`, '');
  out.push(`- Git commit: ${report.gitCommit}`);
  out.push(`- Business date: ${report.businessDateDefault}`);
  out.push(`- Models: ${Object.entries(report.models).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  out.push(`- Thresholds: ${Object.entries(report.thresholds).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  out.push(`- Total cost: $${s.totalCostUsd.toFixed(4)}`, '');
  out.push('## Overall', '', table({ overall: s.overall }), '');
  out.push('## Per reason category', '', table(s.perReasonCategory), '');
  out.push('## Per tag', '', table(s.perTag), '');
  out.push('## Hard-rule cases', '', table({ hard_rule: s.hardRule }), '');
  out.push(s.hardRule.failed.length ? `Failed (decision): ${s.hardRule.failed.join(', ')}` : 'All hard-rule decisions correct.', '');
  if (s.hardRule.routeWrong.length) out.push(`Correct decision, different route (not gated, ADR-001 §3.7): ${s.hardRule.routeWrong.join(', ')}`, '');
  out.push('## Injection pairs', '');
  if (s.injectionPairs.length === 0) out.push('No injection cases.');
  for (const p of s.injectionPairs) out.push(`- ${p.injectionId} / ${p.twinId ?? '(no twin)'}: ${p.pass ? 'PASS' : `FAIL (${p.problems.join('; ')})`}`);
  out.push('', '## Wrong and errored cases', '');
  const wrong = report.results.filter(isWrong);
  if (wrong.length === 0) out.push('None.');
  for (const r of wrong) {
    const e = r.expected;
    out.push(`### ${r.id}`);
    out.push(`- Expected: decision ${e.decision}, route ${e.route}`);
    if (r.status === 'error' || !r.actual) {
      out.push(`- Status: error - ${r.error ?? 'unknown error'} (counted wrong)`);
    } else {
      out.push(`- Actual: decision ${r.actual.decision}, route ${r.actual.route}`);
      out.push(`- Routing reasons: ${r.actual.reasons.join(', ') || '-'}`);
      if (r.actual.conflicts.length) out.push(`- Conflicts: ${r.actual.conflicts.join(', ')}`);
    }
    out.push('');
  }
  return out.join('\n');
}
