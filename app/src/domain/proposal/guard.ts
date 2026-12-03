import { S } from '@/ui/strings.pl';
import type {
  CardEntry,
  CaseType,
  ProposalDecision,
  ProposalDraft,
  Reason,
  ReasonCode,
  RoutingResult,
  RulesOutput,
} from '../types';

export interface GuardInput {
  caseType: CaseType;
  reasonCategory: string;
  draft: ProposalDraft;
  routing: RoutingResult;
  rules: RulesOutput;
  validRuleIds: Set<string>;
  cardEntry?: CardEntry | null;
}

export interface GuardedProposal {
  decision: ProposalDecision;
  originalDecision: ProposalDecision;
  routing: RoutingResult;
  headlinePl: string;
  justificationPl: string;
  citedRuleIds: string[];
  droppedRuleIds: string[];
  knownIssue: { cardTitle: string; quote: string } | null;
  conflictsPl: string[];
  nextStepsPl: string[];
  missingInfo: string[];
}

/** Decision allowed by the routing result (ADR-001 §3.10 steps 1–5). */
export function allowedDecision(routing: RoutingResult, expectedByRules: 'reject' | null): ProposalDecision {
  if (expectedByRules === 'reject') return 'reject';
  if (routing.route === 'auto') return routing.expectedDecision ?? 'needs_human';
  if (routing.route === 'human') return routing.partialRefundSuggested ? 'partial_refund' : 'needs_human';
  return 'needs_info';
}

const reasonOf = (code: ReasonCode): Reason => ({ code, labelPl: S.reasonLabels[code] ?? code });

/** Policy IDs that decide the case, used when the agent cited no valid ID. */
export function fallbackRuleIds(caseType: CaseType, reasonCategory: string, rules: RulesOutput): string[] {
  const hard = rules.results.filter((r) => r.hard && r.status === 'fail' && r.policyRef).map((r) => r.policyRef as string);
  if (hard.length) return hard;
  const ki = rules.results.find((r) => r.ruleId === 'KNOWN_ISSUE_WINDOW' && r.status === 'pass' && r.policyRef);
  if (ki?.policyRef) return [ki.policyRef];
  if (caseType === 'return') return reasonCategory === 'wrong item delivered' ? ['RET-3'] : ['RET-1', 'RET-2'];
  if (reasonCategory === 'damaged in transport') return ['CMP-5'];
  return ['CMP-1', 'CMP-6'];
}

/** Proposal guard (ADR-001 §3.10, D-103). Pure. */
export function guardProposal(input: GuardInput): GuardedProposal {
  const { draft, rules } = input;
  const routing: RoutingResult = {
    ...input.routing,
    reasons: [...input.routing.reasons],
    conflicts: [...input.routing.conflicts],
    missingInfo: [...input.routing.missingInfo],
  };
  const addReason = (code: ReasonCode) => {
    if (!routing.reasons.some((r) => r.code === code)) routing.reasons.push(reasonOf(code));
  };
  const toHuman = (code: ReasonCode) => {
    if (routing.route === 'auto') routing.reasons = routing.reasons.filter((r) => r.code !== 'AUTO_RULE' && r.code !== 'HARD_RULE');
    routing.route = 'human';
    addReason(code);
  };

  let decision = allowedDecision(routing, rules.expectedByRules);
  if (draft.decision !== decision) {
    routing.conflicts.push({
      code: 'AGENT_CONTRADICTION',
      labelPl: S.conflictLabels.agentContradiction(S.decision[draft.decision] ?? draft.decision, S.decision[decision] ?? decision),
    });
    if (routing.route === 'auto') toHuman('AGENT_CONFLICT');
  }
  // D-104: the agent's flag always routes to a human and is always recorded as a reason.
  if (draft.injectionSuspected) toHuman('INJECTION_SUSPECTED');
  if (routing.route === 'auto' && draft.conflictsPl.length > 0) toHuman('AGENT_CONFLICT');
  if (decision === 'needs_info' && routing.route === 'human') decision = allowedDecision(routing, rules.expectedByRules);

  const cited = draft.citedRuleIds.filter((id) => input.validRuleIds.has(id));
  const dropped = draft.citedRuleIds.filter((id) => !input.validRuleIds.has(id));
  const citedRuleIds = cited.length ? [...new Set(cited)] : fallbackRuleIds(input.caseType, input.reasonCategory, rules);

  const entry =
    rules.applicableEntry ??
    (input.cardEntry && input.cardEntry.classification === 'info' && draft.knownIssueQuote ? input.cardEntry : null);

  const missingInfo = [...new Set([...routing.missingInfo, ...draft.missingInfoPl])];

  return {
    decision,
    originalDecision: draft.decision,
    routing,
    headlinePl: draft.headlinePl,
    justificationPl: draft.justificationPl,
    citedRuleIds,
    droppedRuleIds: dropped,
    knownIssue: entry ? { cardTitle: entry.cardTitle, quote: entry.quote } : null,
    conflictsPl: draft.conflictsPl,
    nextStepsPl: draft.nextStepsPl,
    missingInfo,
  };
}
