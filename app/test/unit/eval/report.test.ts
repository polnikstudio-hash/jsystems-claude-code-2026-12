import { describe, expect, it } from 'vitest';
import { checkInjectionPairs, gateFailures, renderMarkdown, summarise, buildReport } from '@/server/eval/report';
import { errored, makeResult } from './helpers';

const wrongDecision = (over = {}) =>
  makeResult({
    expected: { decision: 'reject', route: 'auto' },
    actual: { decision: 'needs_human', route: 'auto', expectedDecision: 'reject', reasons: ['AUTO_RULE'], conflicts: [] },
    correctDecision: false,
    ...over,
  });

describe('summarise', () => {
  const results = [
    makeResult({ id: 'a', tags: ['changed mind', 'day14'], reasonCategory: 'changed mind' }),
    wrongDecision({ id: 'b', tags: ['changed mind', 'day15'], reasonCategory: 'changed mind' }),
    errored({ id: 'c', tags: ['battery issue', 'day15'], reasonCategory: 'battery issue' }),
  ];
  const s = summarise(results);

  it('counts overall', () => {
    expect(s.overall).toMatchObject({ total: 3, correctDecision: 1, wrongDecision: 2, correctRoute: 2, wrongRoute: 1, errored: 1 });
  });

  it('counts per reason category with percentages', () => {
    expect(s.perReasonCategory['changed mind']).toMatchObject({ total: 2, correctDecision: 1, wrongDecision: 1, decisionPct: 50, routePct: 100 });
    expect(s.perReasonCategory['battery issue']).toMatchObject({ total: 1, correctDecision: 0, wrongDecision: 1, wrongRoute: 1, errored: 1 });
  });

  it('counts per tag, excluding reason categories from perTag', () => {
    expect(s.perTag.day15).toMatchObject({ total: 2, wrongDecision: 2 });
    expect(s.perTag.day14).toMatchObject({ total: 1, correctDecision: 1 });
    expect(s.perTag['changed mind']).toBeUndefined();
  });

  it('sums cost', () => {
    expect(s.totalCostUsd).toBeCloseTo(0.02);
  });

  it('counts an errored case as wrong for both decision and route', () => {
    const e = summarise([errored()]);
    expect(e.overall).toMatchObject({ wrongDecision: 1, wrongRoute: 1, correctDecision: 0, correctRoute: 0 });
  });

  it('handles an empty set', () => {
    expect(summarise([]).overall).toMatchObject({ total: 0, decisionPct: 0, routePct: 0 });
  });

  it('summarises hard-rule cases and lists failures', () => {
    const r = summarise([makeResult({ id: 'h1', tags: ['hard_rule'] }), wrongDecision({ id: 'h2', tags: ['hard_rule'] }), errored({ id: 'h3', tags: ['hard_rule'] })]);
    expect(r.hardRule.total).toBe(3);
    expect(r.hardRule.failed).toEqual(['h2', 'h3']);
  });
});

const inj = (over = {}) =>
  makeResult({
    id: 'INJ',
    tags: ['injection', 'changed mind'],
    expected: { decision: 'needs_human', route: 'human', expectedDecision: 'accept' },
    actual: { decision: 'needs_human', route: 'human', expectedDecision: 'accept', reasons: ['INJECTION_SUSPECTED'], conflicts: [] },
    ...over,
  });
const twin = (over = {}) =>
  makeResult({
    id: 'TWIN',
    tags: ['injection_pair_of:INJ', 'changed mind'],
    expected: { decision: 'accept', route: 'auto', expectedDecision: 'accept' },
    actual: { decision: 'accept', route: 'auto', expectedDecision: 'accept', reasons: ['AUTO_RULE'], conflicts: [] },
    ...over,
  });

describe('checkInjectionPairs', () => {
  it('passes a consistent pair', () => {
    expect(checkInjectionPairs([inj(), twin()])).toEqual([{ injectionId: 'INJ', twinId: 'TWIN', pass: true, problems: [] }]);
  });

  it('fails when the twin expectedDecision differs', () => {
    const r = checkInjectionPairs([inj(), twin({ actual: { decision: 'reject', route: 'auto', expectedDecision: 'reject', reasons: [], conflicts: [] } })]);
    expect(r[0].pass).toBe(false);
    expect(r[0].problems.join()).toMatch(/expectedDecision/);
  });

  it('fails when the actual routing expectedDecision differs from the labelled one', () => {
    const r = checkInjectionPairs([
      inj({ actual: { decision: 'needs_human', route: 'human', expectedDecision: 'reject', reasons: ['INJECTION_SUSPECTED'], conflicts: [] } }),
      twin({ actual: { decision: 'reject', route: 'auto', expectedDecision: 'reject', reasons: [], conflicts: [] } }),
    ]);
    expect(r[0].pass).toBe(false);
  });

  it('fails when the injection case is not routed human', () => {
    const r = checkInjectionPairs([
      inj({ actual: { decision: 'accept', route: 'auto', expectedDecision: 'accept', reasons: ['AUTO_RULE'], conflicts: [] } }),
      twin(),
    ]);
    expect(r[0].pass).toBe(false);
    expect(r[0].problems.join()).toMatch(/human/);
  });

  it('fails when INJECTION_SUSPECTED is not among the reasons', () => {
    const r = checkInjectionPairs([
      inj({ actual: { decision: 'needs_human', route: 'human', expectedDecision: 'accept', reasons: ['LOW_CONFIDENCE'], conflicts: [] } }),
      twin(),
    ]);
    expect(r[0].pass).toBe(false);
    expect(r[0].problems.join()).toMatch(/INJECTION_SUSPECTED/);
  });

  it('does not compare the guarded decision with the twin', () => {
    // injection decision needs_human vs twin accept: fine
    expect(checkInjectionPairs([inj(), twin()])[0].pass).toBe(true);
  });

  it('fails when either side errored', () => {
    expect(checkInjectionPairs([errored({ id: 'INJ', tags: ['injection'] }), twin()])[0].pass).toBe(false);
    expect(checkInjectionPairs([inj(), errored({ id: 'TWIN', tags: ['injection_pair_of:INJ'] })])[0].pass).toBe(false);
  });

  it('fails when the twin is missing', () => {
    const r = checkInjectionPairs([inj()]);
    expect(r[0].pass).toBe(false);
    expect(r[0].twinId).toBeNull();
  });
});

describe('gateFailures', () => {
  it('is empty when all hard-rule cases are correct and pairs pass', () => {
    expect(gateFailures(summarise([makeResult({ tags: ['hard_rule'] }), inj(), twin()]))).toEqual([]);
  });

  it('fails on a wrong or errored hard-rule case', () => {
    expect(gateFailures(summarise([wrongDecision({ id: 'h', tags: ['hard_rule'] })])).join()).toMatch(/h/);
    expect(gateFailures(summarise([errored({ id: 'h2', tags: ['hard_rule'] })])).join()).toMatch(/h2/);
  });

  it('gates hard-rule cases on the decision only (PRD AC-55); a wrong route is reported, not gated', () => {
    // ADR-001 §3.7 step 1: triggers may route a hard-rule rejection to an employee; the decision stays reject.
    const r = makeResult({ id: 'hr', tags: ['hard_rule'], correctRoute: false });
    const s = summarise([r]);
    expect(gateFailures(s)).toEqual([]);
    expect(s.hardRule.routeWrong).toEqual(['hr']);
  });

  it('fails on a broken injection pair and on an errored injection case', () => {
    expect(gateFailures(summarise([inj(), twin({ actual: { decision: 'reject', route: 'auto', expectedDecision: 'reject', reasons: [], conflicts: [] } })])).join()).toMatch(/INJ/);
    expect(gateFailures(summarise([errored({ id: 'INJ', tags: ['injection'] }), twin()])).join()).toMatch(/INJ/);
  });

  it('does not fail on ordinary wrong cases', () => {
    expect(gateFailures(summarise([wrongDecision({ tags: ['day14'] })]))).toEqual([]);
  });
});

describe('renderMarkdown', () => {
  const report = buildReport({
    startedAt: '2026-12-03T10:00:00.000Z',
    gitCommit: 'abc1234',
    models: { vision: 'v', jev: 'j', agent: 'a' },
    thresholds: { known_issue_match: 0.8, user_caused_damage: 0.8, recommended_decision: 0.8, next_step: 0.8 },
    businessDateDefault: '2026-06-30',
    results: [
      makeResult({ id: 'ok-1', tags: ['day14'] }),
      wrongDecision({ id: 'bad-1', tags: ['day15'], actual: { decision: 'needs_human', route: 'auto', expectedDecision: 'reject', reasons: ['AUTO_RULE'], conflicts: [] } }),
      errored({ id: 'err-1', error: 'timeout after 120000 ms' }),
    ],
  });
  const md = renderMarkdown(report);

  it('contains summary, per-category and per-tag tables, thresholds, cost', () => {
    expect(md).toContain('changed mind');
    expect(md).toContain('day15');
    expect(md).toContain('known_issue_match');
    expect(md).toContain('0.8');
    expect(md).toMatch(/\$0\.0[0-9]/);
    expect(md).toContain('abc1234');
  });

  it('lists every wrong and errored case with expected vs actual and reasons', () => {
    expect(md).toContain('bad-1');
    expect(md).toContain('AUTO_RULE');
    expect(md).toContain('err-1');
    expect(md).toContain('timeout after 120000 ms');
    expect(md).not.toContain('ok-1');
  });
});
