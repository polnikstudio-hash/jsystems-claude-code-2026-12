import { S } from '@/ui/strings.pl';
import type { CaseStatus, CaseType, JevResult, ProposalDecision, Reason, ReasonCode, RoutingResult, RulesOutput, Thresholds } from '../types';
import { formatPercent } from '@/ui/strings.pl';
import { fallbackRuleIds, type GuardedProposal } from './guard';

export interface RevisionContext {
  status: CaseStatus;
  caseType: CaseType;
  reasonCategory: string;
  rules: RulesOutput;
  /** Current routing of the case (the latest accepted route). */
  routing: RoutingResult;
  validRuleIds: ReadonlySet<string>;
  /** Stored Jev result and thresholds: a certain contradicting recommendation blocks more_info → auto (§3.8). */
  jev?: JevResult | null;
  thresholds?: Thresholds;
}

export interface RevisionRequest {
  decision: ProposalDecision;
  justificationPl: string;
  citedRuleIds: string[];
}

export type RevisionRejection = 'closed' | 'empty' | 'hard_rule' | 'partial_refund' | 'auto_locked' | 'no_automatic_row';

export type RevisionOutcome =
  | {
      accepted: true;
      /** True when the route stays `human` / `more_info`: shown, but "Potwierdź" is not enabled by it. */
      advisory: boolean;
      guarded: GuardedProposal;
    }
  | { accepted: false; code: RevisionRejection; reasonPl: string };

const reject = (code: RevisionRejection, reasonPl: string): RevisionOutcome => ({ accepted: false, code, reasonPl });
const reasonOf = (code: ReasonCode): Reason => ({ code, labelPl: S.reasonLabels[code] ?? code });

/**
 * Revision rules of the chat agent (ADR-001 §3.11), enforced in code. Pure: returns the outcome and,
 * when accepted, the guarded proposal to render and store.
 */
export function evaluateRevision(ctx: RevisionContext, req: RevisionRequest): RevisionOutcome {
  if (ctx.status !== 'to_decide') return reject('closed', S.chatRevision.closed);
  if (req.justificationPl.trim() === '') return reject('empty', S.chatRevision.emptyJustification);

  const hardReject = ctx.rules.expectedByRules === 'reject';
  if (hardReject && req.decision !== 'reject') return reject('hard_rule', S.chatRevision.hardRule);
  if (req.decision === 'partial_refund') return reject('partial_refund', S.chatRevision.partialRefund);

  const current = ctx.routing;
  let routing: RoutingResult = { ...current, reasons: [...current.reasons], conflicts: [...current.conflicts], missingInfo: [...current.missingInfo] };
  let advisory = true;

  if (current.route === 'auto') {
    if (req.decision !== current.expectedDecision) {
      const label = current.expectedDecision ? (S.decision[current.expectedDecision] ?? current.expectedDecision) : '';
      return reject('auto_locked', S.chatRevision.autoLocked(label));
    }
    advisory = false;
  } else if (current.route === 'more_info') {
    if (req.decision === 'accept' || req.decision === 'reject') {
      if (req.decision !== current.expectedDecision) return reject('no_automatic_row', S.chatRevision.noAutomaticRow);
      const rec = ctx.jev?.status === 'ok' ? ctx.jev.judgments.find((j) => j.id === 'recommended_decision') : undefined;
      const recThreshold = ctx.thresholds?.recommended_decision ?? 1;
      if (!hardReject && rec && rec.confidence >= recThreshold && rec.value !== req.decision) {
        const pl = (d: string) => S.decision[d] ?? d;
        routing = {
          ...routing,
          route: 'human',
          reasons: [reasonOf('JEV_VS_RULES')],
          conflicts: [...routing.conflicts, { code: 'JEV_VS_RULES', labelPl: S.conflictLabels.jevVsRules(pl(String(rec.value)), formatPercent(rec.probability), pl(req.decision)) }],
          missingInfo: [],
        };
      } else {
        routing = { ...routing, route: 'auto', reasons: [reasonOf(hardReject ? 'HARD_RULE' : 'AUTO_RULE')], missingInfo: [] };
        advisory = false;
      }
    }
  }

  const cited = req.citedRuleIds.filter((id) => ctx.validRuleIds.has(id));
  const dropped = req.citedRuleIds.filter((id) => !ctx.validRuleIds.has(id));
  const citedRuleIds = cited.length ? [...new Set(cited)] : fallbackRuleIds(ctx.caseType, ctx.reasonCategory, ctx.rules);
  const entry = ctx.rules.applicableEntry;

  return {
    accepted: true,
    advisory,
    guarded: {
      decision: req.decision,
      originalDecision: req.decision,
      routing,
      headlinePl: '',
      justificationPl: req.justificationPl.trim(),
      citedRuleIds,
      droppedRuleIds: dropped,
      knownIssue: entry ? { cardTitle: entry.cardTitle, quote: entry.quote } : null,
      conflictsPl: [],
      nextStepsPl: [],
      missingInfo: routing.missingInfo,
    },
  };
}
