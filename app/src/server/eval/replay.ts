import { guardProposal } from '@/domain/proposal/guard';
import { route } from '@/domain/routing';
import type { Thresholds } from '@/domain/types';
import type { EvalActual, EvalResult } from './report';

/** Re-runs route() and guardProposal() on stored inputs. Pure; no model calls. Null when inputs are missing. */
export function replayActual(result: EvalResult, thresholds: Thresholds, validRuleIds: Set<string>): EvalActual | null {
  const inputs = result.replayInputs;
  if (result.status === 'error' || !inputs) return null;
  const routing = route({
    caseType: inputs.caseType,
    reasonCategory: inputs.reasonCategory,
    orderProvided: inputs.orderProvided,
    rules: inputs.rules,
    image: inputs.image,
    jev: inputs.jev,
    injectionSuspected: inputs.injectionSuspected,
    thresholds,
  });
  const guarded = guardProposal({
    caseType: inputs.caseType,
    reasonCategory: inputs.reasonCategory,
    draft: inputs.draft,
    routing,
    rules: inputs.rules,
    validRuleIds,
    cardEntry: inputs.cardEntry,
  });
  return {
    decision: guarded.decision,
    route: guarded.routing.route,
    expectedDecision: routing.expectedDecision,
    reasons: guarded.routing.reasons.map((r) => r.code),
    conflicts: guarded.routing.conflicts.map((c) => c.code),
  };
}

/** Result as it would be at the given thresholds. Errored or replay-less cases stay wrong. */
export function replayResult(result: EvalResult, thresholds: Thresholds, validRuleIds: Set<string>): EvalResult {
  const actual = replayActual(result, thresholds, validRuleIds);
  if (!actual) return { ...result, actual: null, correctDecision: false, correctRoute: false };
  return {
    ...result,
    actual,
    correctDecision: actual.decision === result.expected.decision,
    correctRoute: actual.route === result.expected.route,
  };
}
