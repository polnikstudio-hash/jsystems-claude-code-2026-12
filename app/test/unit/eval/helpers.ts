import type { EvalCase } from '@/server/eval/schema';
import type { EvalResult, ReplayInputs } from '@/server/eval/report';
import { image, jev, rules, type JevSpec } from '../domain/routing/fixtures';
import type { ProposalDraft, ProposalDecision, Route } from '@/domain/types';

export const draftOf = (decision: ProposalDecision, over: Partial<ProposalDraft> = {}): ProposalDraft => ({
  decision,
  headlinePl: 'Nagłówek.',
  justificationPl: 'Uzasadnienie (RET-1).',
  citedRuleIds: ['RET-1'],
  knownIssueQuote: null,
  conflictsPl: [],
  nextStepsPl: [],
  missingInfoPl: [],
  injectionSuspected: false,
  ...over,
});

export const VALID_RULE_IDS = new Set(['RET-1', 'RET-2', 'RET-3', 'RET-4', 'RET-5', 'CMP-1', 'CMP-2', 'CMP-3', 'CMP-4', 'CMP-5', 'CMP-6']);

/** A "changed mind" return inside the window; routes auto/accept when Jev is certain the damage is not user-caused. */
export function returnReplay(spec: JevSpec = {}, over: Partial<ReplayInputs> = {}): ReplayInputs {
  return {
    caseType: 'return',
    reasonCategory: 'changed mind',
    orderProvided: true,
    rules: rules({ RETURN_WINDOW: 'pass' }),
    image: image(),
    jev: jev(spec),
    injectionSuspected: false,
    draft: draftOf('accept'),
    cardEntry: null,
    ...over,
  };
}

export function makeCase(over: Partial<EvalCase> = {}): EvalCase {
  return {
    id: 'RET-DAY14-01',
    tags: ['changed mind', 'day14'],
    input: {
      type: 'return',
      reasonCategory: 'changed mind',
      orderId: 1,
      selectedProductId: 1,
      category: 'laptop',
      model: 'Nexon X15',
      purchaseDate: '2026-06-20',
      description: 'Rozmyśliłem się.',
    },
    image: { path: 'a.jpg' },
    expected: { decision: 'accept', route: 'auto' },
    reason: 'RET-1: zwrot w 14 dni.',
    ...over,
  } as EvalCase;
}

export function makeResult(over: Partial<EvalResult> = {}): EvalResult {
  const decision: ProposalDecision = over.expected?.decision ?? 'accept';
  const route: Route = over.expected?.route ?? 'auto';
  return {
    id: 'R-1',
    tags: ['changed mind'],
    reasonCategory: 'changed mind',
    expected: { decision, route },
    actual: { decision, route, expectedDecision: 'accept', reasons: ['AUTO_RULE'], conflicts: [] },
    correctDecision: true,
    correctRoute: true,
    status: 'ok',
    replayInputs: null,
    costUsd: 0.01,
    latencyMs: 100,
    ...over,
  };
}

export const errored = (over: Partial<EvalResult> = {}): EvalResult =>
  makeResult({ status: 'error', error: 'timeout', actual: null, correctDecision: false, correctRoute: false, costUsd: 0, ...over });
