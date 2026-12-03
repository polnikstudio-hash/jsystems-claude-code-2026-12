import { describe, expect, it } from 'vitest';
import { THRESHOLD_GRID, tune } from '@/server/eval/tune';
import { thresholds } from '../domain/routing/fixtures';
import { errored, makeResult, returnReplay, VALID_RULE_IDS } from './helpers';

// Case A: Jev is 0.95 sure the item is not damaged -> auto accept, labelled accept/auto.
const caseA = makeResult({
  id: 'A',
  expected: { decision: 'accept', route: 'auto' },
  replayInputs: returnReplay({ ucd: 0.05 }),
});
// Case B: Jev is only 0.70 sure. Labelled needs_human/human: any ucd threshold <= 0.70 would auto-accept wrongly.
const caseB = makeResult({
  id: 'B',
  expected: { decision: 'needs_human', route: 'human' },
  replayInputs: returnReplay({ ucd: 0.3 }),
});

describe('THRESHOLD_GRID', () => {
  it('is 0.50..0.95 step 0.05 with exact values', () => {
    expect(THRESHOLD_GRID).toEqual([0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]);
  });
});

describe('tune', () => {
  it('finds the optimal safe thresholds, tie-broken towards higher thresholds, and never a wrong auto', () => {
    const r = tune([caseA, caseB], VALID_RULE_IDS, thresholds);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    // B needs user_caused_damage > 0.70, A needs <= 0.95; other thresholds only need <= Jev's confidence
    expect(r.best.thresholds.user_caused_damage).toBe(0.95);
    expect(r.best.thresholds.known_issue_match).toBe(0.95);
    expect(r.best.thresholds.recommended_decision).toBe(0.9);
    expect(r.best.thresholds.next_step).toBe(0.9);
    expect(r.best.wrongAuto).toBe(0);
    expect(r.best.correctDecision).toBe(2);
    expect(r.best.correctRoute).toBe(2);
    expect(r.best.accuracy).toBe(1);
    expect(r.candidates).toBeGreaterThan(1000);
    expect(r.safeCandidates).toBeGreaterThan(0);
    expect(r.table.length).toBeGreaterThan(0);
    expect(r.table.every((row) => row.wrongAuto === 0)).toBe(true);
  });

  it('includes the current thresholds row for comparison', () => {
    const r = tune([caseA, caseB], VALID_RULE_IDS, thresholds);
    expect(r.current).toMatchObject({ thresholds, wrongAuto: 0, correctDecision: 2, correctRoute: 2 });
    const loose = tune([caseA, caseB], VALID_RULE_IDS, { ...thresholds, user_caused_damage: 0.7 });
    expect(loose.current?.wrongAuto).toBe(1);
  });

  it('reports "no safe thresholds" when every candidate yields a wrong auto', () => {
    const alwaysWrong = makeResult({
      id: 'W',
      expected: { decision: 'needs_human', route: 'human' },
      replayInputs: returnReplay({ ucd: 0.01, rec: { accept: 0.97, reject: 0.02, partial_refund: 0.01 }, next: { auto: 0.97, human: 0.02, ask_info: 0.01 } }),
    });
    const r = tune([alwaysWrong], VALID_RULE_IDS, thresholds);
    expect(r.status).toBe('no_safe_thresholds');
    expect(r.safeCandidates).toBe(0);
  });

  it('leaves errored cases wrong and does not count them as auto', () => {
    const r = tune([caseA, errored({ id: 'E' })], VALID_RULE_IDS, thresholds);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.best.correctDecision).toBe(1);
    expect(r.best.accuracy).toBeCloseTo(2 / 4);
  });

  it('prefers higher accuracy over higher thresholds', () => {
    // C is labelled accept/auto with Jev 0.6 sure: needs ucd threshold <= 0.6. B needs > 0.7 -> conflict;
    // accuracy-optimal is to give up C (human at high threshold) or B? B wrong-auto is forbidden, so C is sacrificed.
    const caseC = makeResult({ id: 'C', expected: { decision: 'accept', route: 'auto' }, replayInputs: returnReplay({ ucd: 0.4 }) });
    const r = tune([caseB, caseC], VALID_RULE_IDS, thresholds);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.best.thresholds.user_caused_damage).toBeGreaterThan(0.7);
    expect(r.best.correctDecision).toBe(1);
  });
});
