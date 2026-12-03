import type { JevJudgment, RoutingResult, RuleResult } from '@/domain/types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Rule results from `ruleResultsJson` (either `{results: [...]}` or a bare array); null columns give []. */
export function parseRules(v: unknown): RuleResult[] {
  const arr = Array.isArray(v) ? v : isObj(v) && Array.isArray(v.results) ? v.results : [];
  return arr.filter((r): r is RuleResult => isObj(r) && typeof r.ruleId === 'string');
}

export function parseKnownIssue(v: unknown): { title: string; quote: string; classification: string } | null {
  if (!isObj(v) || !isObj(v.applicableEntry)) return null;
  const e = v.applicableEntry;
  return {
    title: typeof e.cardTitle === 'string' ? e.cardTitle : '',
    quote: typeof e.quote === 'string' ? e.quote : '',
    classification: typeof e.classification === 'string' ? e.classification : 'none',
  };
}

export type JevView = { status: 'ok'; judgments: JevJudgment[] } | { status: 'unavailable' } | null;

export function parseJev(v: unknown): JevView {
  if (!isObj(v)) return null;
  if (v.status === 'ok' && Array.isArray(v.judgments)) {
    return { status: 'ok', judgments: v.judgments.filter((j): j is JevJudgment => isObj(j) && typeof j.id === 'string') };
  }
  return { status: 'unavailable' };
}

export function parseRouting(v: unknown): RoutingResult | null {
  if (!isObj(v) || typeof v.route !== 'string') return null;
  return {
    route: v.route as RoutingResult['route'],
    expectedDecision: (v.expectedDecision as RoutingResult['expectedDecision']) ?? null,
    reasons: Array.isArray(v.reasons) ? (v.reasons as RoutingResult['reasons']) : [],
    conflicts: Array.isArray(v.conflicts) ? (v.conflicts as RoutingResult['conflicts']) : [],
    missingInfo: Array.isArray(v.missingInfo) ? (v.missingInfo as string[]) : [],
    partialRefundSuggested: v.partialRefundSuggested === true,
  };
}

export interface ImageView {
  description: string;
  sent: { w: number; h: number; bytes: number } | null;
}

export function parseImage(v: unknown): ImageView | null {
  if (!isObj(v)) return null;
  const sent =
    typeof v.sentWidth === 'number' && typeof v.sentHeight === 'number' && typeof v.sentBytes === 'number'
      ? { w: v.sentWidth, h: v.sentHeight, bytes: v.sentBytes }
      : null;
  return { description: typeof v.descriptionPl === 'string' ? v.descriptionPl : '', sent };
}
