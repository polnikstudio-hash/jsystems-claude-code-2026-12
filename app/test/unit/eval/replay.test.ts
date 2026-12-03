import { describe, expect, it } from 'vitest';
import { guardProposal } from '@/domain/proposal/guard';
import { route } from '@/domain/routing';
import { replayResult } from '@/server/eval/replay';
import { entry, rules, thresholds } from '../domain/routing/fixtures';
import { draftOf, errored, makeResult, returnReplay, VALID_RULE_IDS } from './helpers';
import type { ReplayInputs } from '@/server/eval/report';

describe('replayResult', () => {
  it('reproduces the stored actual result at the stored thresholds', () => {
    const replayInputs = returnReplay();
    const stored = makeResult({
      expected: { decision: 'accept', route: 'auto' },
      actual: { decision: 'accept', route: 'auto', expectedDecision: 'accept', reasons: ['AUTO_RULE'], conflicts: [] },
      replayInputs,
    });
    const r = replayResult(stored, thresholds, VALID_RULE_IDS);
    expect(r.actual).toEqual(stored.actual);
    expect(r.correctDecision).toBe(true);
    expect(r.correctRoute).toBe(true);
    expect(r.status).toBe('ok');
  });

  it('matches route()+guardProposal() computed directly, including a guard route change', () => {
    const replayInputs: ReplayInputs = returnReplay({}, { draft: draftOf('reject') });
    const stored = makeResult({ expected: { decision: 'needs_human', route: 'human' }, replayInputs });
    const r = replayResult(stored, thresholds, VALID_RULE_IDS);
    const routing = route({ ...replayInputs, thresholds });
    const guarded = guardProposal({ ...replayInputs, routing, validRuleIds: VALID_RULE_IDS });
    expect(r.actual?.route).toBe(guarded.routing.route);
    expect(r.actual?.decision).toBe(guarded.decision);
    expect(r.actual?.reasons).toEqual(guarded.routing.reasons.map((x) => x.code));
    expect(r.actual?.conflicts).toEqual(['AGENT_CONTRADICTION']);
    expect(r.actual?.reasons).toContain('AGENT_CONFLICT');
    expect(r.actual?.route).toBe('human');
    expect(r.actual?.expectedDecision).toBe('accept');
  });

  it('recomputes certainty from the thresholds passed in', () => {
    // ucd confidence 0.7: certain at 0.7, uncertain at 0.8
    const replayInputs = returnReplay({ ucd: 0.3 });
    const stored = makeResult({ expected: { decision: 'accept', route: 'auto' }, replayInputs });
    expect(replayResult(stored, { ...thresholds, user_caused_damage: 0.7 }, VALID_RULE_IDS).actual).toMatchObject({ route: 'auto', decision: 'accept' });
    const strict = replayResult(stored, thresholds, VALID_RULE_IDS);
    expect(strict.actual).toMatchObject({ route: 'human', decision: 'needs_human' });
    expect(strict.actual?.reasons).toContain('LOW_CONFIDENCE');
    expect(strict.correctDecision).toBe(false);
    expect(strict.correctRoute).toBe(false);
  });

  it('passes the card entry to the guard', () => {
    const replayInputs = returnReplay({}, { cardEntry: entry('info') });
    const r = replayResult(makeResult({ replayInputs }), thresholds, VALID_RULE_IDS);
    expect(r.status).toBe('ok');
  });

  it('keeps an errored case wrong, without replay inputs', () => {
    const r = replayResult(errored(), thresholds, VALID_RULE_IDS);
    expect(r.status).toBe('error');
    expect(r.correctDecision).toBe(false);
    expect(r.correctRoute).toBe(false);
    expect(r.actual).toBeNull();
  });

  it('treats a missing replayInputs on an ok case as wrong (skipped)', () => {
    const r = replayResult(makeResult({ replayInputs: null }), thresholds, VALID_RULE_IDS);
    expect(r.correctDecision).toBe(false);
    expect(r.correctRoute).toBe(false);
  });

  it('works on hard-rule replay inputs', () => {
    const replayInputs = returnReplay({}, { rules: rules({ RETURN_WINDOW: 'fail' }), draft: draftOf('reject') });
    const r = replayResult(makeResult({ expected: { decision: 'reject', route: 'auto' }, replayInputs }), thresholds, VALID_RULE_IDS);
    expect(r.actual).toMatchObject({ decision: 'reject', route: 'auto', expectedDecision: 'reject' });
    expect(r.correctDecision && r.correctRoute).toBe(true);
  });
});
