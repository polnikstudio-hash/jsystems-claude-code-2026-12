/**
 * Regression for review finding T-19 #1: a chat revision must not turn `more_info` into `auto`
 * when a certain Jev recommendation contradicts the decision (ADR-001 §3.8 JEV_VS_RULES, D-103).
 */
import { describe, expect, it } from 'vitest';
import { guardProposal } from '@/domain/proposal/guard';
import { evaluateRevision } from '@/domain/proposal/revision';
import { route } from '@/domain/routing';
import { image, input, jev, rules, thresholds } from '../routing/fixtures';

function moreInfoCase(rec: Record<string, number>) {
  // Complaint, user-caused damage certain (reject row), photo without a device → more_info.
  const ri = input({ jev: jev({ ucd: 0.95, rec }), image: image({ deviceVisible: false }), rules: rules({ WARRANTY: 'pass', IMAGE_SHOWS_DEVICE: 'fail' }) });
  const r = route(ri);
  expect(r.route).toBe('more_info');
  const g = guardProposal({
    caseType: 'complaint', reasonCategory: 'battery issue', routing: r, rules: ri.rules, validRuleIds: new Set(['CMP-2']),
    draft: { decision: 'needs_info', headlinePl: '', justificationPl: 'x', citedRuleIds: [], knownIssueQuote: null, conflictsPl: [], nextStepsPl: [], missingInfoPl: [], injectionSuspected: false },
  });
  return { ri, routing: g.routing };
}

describe('evaluateRevision more_info → auto with Jev', () => {
  it('certain Jev recommending another decision keeps the route human with JEV_VS_RULES (advisory)', () => {
    const { ri, routing } = moreInfoCase({ accept: 0.95, reject: 0.03, partial_refund: 0.02 });
    const out = evaluateRevision(
      { status: 'to_decide', caseType: 'complaint', reasonCategory: 'battery issue', rules: ri.rules, routing, validRuleIds: new Set(['CMP-2']), jev: ri.jev, thresholds },
      { decision: 'reject', justificationPl: 'Klient przesłał nowe zdjęcie.', citedRuleIds: ['CMP-2'] },
    );
    expect(out.accepted).toBe(true);
    if (!out.accepted) return;
    expect(out.advisory).toBe(true);
    expect(out.guarded.routing.route).toBe('human');
    expect(out.guarded.routing.reasons.map((r) => r.code)).toContain('JEV_VS_RULES');
    expect(out.guarded.routing.conflicts.map((c) => c.code)).toContain('JEV_VS_RULES');
  });

  it('certain Jev agreeing with the decision still allows auto', () => {
    const { ri, routing } = moreInfoCase({ accept: 0.03, reject: 0.95, partial_refund: 0.02 });
    const out = evaluateRevision(
      { status: 'to_decide', caseType: 'complaint', reasonCategory: 'battery issue', rules: ri.rules, routing, validRuleIds: new Set(['CMP-2']), jev: ri.jev, thresholds },
      { decision: 'reject', justificationPl: 'Klient przesłał nowe zdjęcie.', citedRuleIds: ['CMP-2'] },
    );
    expect(out.accepted && out.guarded.routing.route).toBe('auto');
  });
});
