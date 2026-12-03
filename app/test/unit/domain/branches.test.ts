import { describe, expect, it } from 'vitest';
import { fallbackRuleIds, guardProposal } from '@/domain/proposal/guard';
import { evaluateRevision } from '@/domain/proposal/revision';
import { JevAnswerError, normaliseAnswers } from '@/domain/routing/jev';
import { reasonsFor, type ProposalDraft, type RoutingResult } from '@/domain/types';
import { entry, rules, thresholds } from './routing/fixtures';

const routing = (over: Partial<RoutingResult> = {}): RoutingResult => ({
  route: 'human', expectedDecision: null, reasons: [], conflicts: [], missingInfo: [], partialRefundSuggested: false, ...over,
});
const draft = (over: Partial<ProposalDraft> = {}): ProposalDraft => ({
  decision: 'needs_human', headlinePl: 'h', justificationPl: 'j', citedRuleIds: [], knownIssueQuote: null,
  conflictsPl: [], nextStepsPl: [], missingInfoPl: [], injectionSuspected: false, ...over,
});

describe('fallbackRuleIds (ADR-001 §3.10: deciding policy IDs when none cited)', () => {
  it('return reasons, transport and other complaints', () => {
    expect(fallbackRuleIds('return', 'wrong item delivered', rules({}))).toEqual(['RET-3']);
    expect(fallbackRuleIds('return', 'changed mind', rules({}))).toEqual(['RET-1', 'RET-2']);
    expect(fallbackRuleIds('complaint', 'damaged in transport', rules({}))).toEqual(['CMP-5']);
    expect(fallbackRuleIds('complaint', 'screen defect', rules({}))).toEqual(['CMP-1', 'CMP-6']);
  });
});

describe('guardProposal knownIssue source', () => {
  it('quotes an info-only card entry only when the agent quoted it', () => {
    const info = entry('info');
    const base = { caseType: 'complaint' as const, reasonCategory: 'battery issue', routing: routing(), rules: rules({}), validRuleIds: new Set(['CMP-6']), cardEntry: info };
    expect(guardProposal({ ...base, draft: draft({ knownIssueQuote: 'cytat' }) }).knownIssue).toEqual({ cardTitle: info.cardTitle, quote: info.quote });
    expect(guardProposal({ ...base, draft: draft() }).knownIssue).toBeNull();
    expect(guardProposal({ ...base, cardEntry: entry('excluding'), draft: draft({ knownIssueQuote: 'cytat' }) }).knownIssue).toBeNull();
  });
});

describe('normaliseAnswers choice edge cases', () => {
  const ok = {
    known_issue_match: { type: 'boolean' as const, probability: 0.1 },
    user_caused_damage: { type: 'boolean' as const, probability: 0.1 },
    next_step: { type: 'choice' as const, choice: 'auto', probabilities: { auto: 0.9, human: 0.05, ask_info: 0.05 } },
  };
  it('a choice answered as boolean is rejected', () => {
    expect(() => normaliseAnswers({ ...ok, recommended_decision: { type: 'boolean', probability: 0.9 } }, thresholds, {})).toThrow(JevAnswerError);
  });
  it('missing options count as probability 0 and the best present option wins', () => {
    const j = normaliseAnswers({ ...ok, recommended_decision: { type: 'choice', choice: 'reject', probabilities: { reject: 0.7 } } }, thresholds, {});
    const rec = j.find((x) => x.id === 'recommended_decision')!;
    expect(rec.value).toBe('reject');
    expect(rec.distribution).toEqual({ accept: 0, reject: 0.7, partial_refund: 0 });
    expect(rec.certain).toBe(false);
  });
});

describe('reasonsFor', () => {
  it('lists reasons per case type', () => {
    expect(reasonsFor('return')).toContain('changed mind');
    expect(reasonsFor('complaint')).toContain('battery issue');
  });
});

describe('evaluateRevision on route auto without an expected decision', () => {
  it('is rejected with an empty decision label', () => {
    const out = evaluateRevision(
      { status: 'to_decide', caseType: 'return', reasonCategory: 'changed mind', rules: rules({}), routing: routing({ route: 'auto', expectedDecision: null }), validRuleIds: new Set(['RET-1']) },
      { decision: 'accept', justificationPl: 'ok', citedRuleIds: ['RET-1'] },
    );
    expect(out.accepted).toBe(false);
  });
});
