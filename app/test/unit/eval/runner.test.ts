import { describe, expect, it } from 'vitest';
import { runEval, type CaseRunOutput } from '@/server/eval/runner';
import { makeCase } from './helpers';

const ok = (decision = 'accept' as const, route = 'auto' as const): CaseRunOutput => ({
  actual: { decision, route, expectedDecision: 'accept', reasons: ['AUTO_RULE'], conflicts: [] },
  replayInputs: null,
  costUsd: 0.5,
  latencyMs: 10,
});

const cases = (n: number) => Array.from({ length: n }, (_, i) => makeCase({ id: `C${i}`, tags: ['changed mind', i % 2 ? 'day15' : 'day14'] }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('runEval', () => {
  it('compares actual with expected and keeps case order', async () => {
    const list = cases(3);
    list[1] = makeCase({ id: 'C1', expected: { decision: 'reject', route: 'human' } });
    const results = await runEval({ cases: list, runCase: async () => ok() });
    expect(results.map((r) => r.id)).toEqual(['C0', 'C1', 'C2']);
    expect(results[0]).toMatchObject({ correctDecision: true, correctRoute: true, status: 'ok', costUsd: 0.5, reasonCategory: 'changed mind' });
    expect(results[1]).toMatchObject({ correctDecision: false, correctRoute: false });
    expect(results[0].tags).toEqual(['changed mind', 'day14']);
  });

  it('runs at most 3 cases at once by default', async () => {
    let active = 0;
    let peak = 0;
    await runEval({
      cases: cases(10),
      runCase: async () => {
        active++;
        peak = Math.max(peak, active);
        await sleep(15);
        active--;
        return ok();
      },
    });
    expect(peak).toBe(3);
  });

  it('honours an explicit concurrency', async () => {
    let active = 0;
    let peak = 0;
    await runEval({
      cases: cases(6),
      concurrency: 1,
      runCase: async () => {
        active++;
        peak = Math.max(peak, active);
        await sleep(5);
        active--;
        return ok();
      },
    });
    expect(peak).toBe(1);
  });

  it('records a thrown error as status error, wrong in both counts, and continues', async () => {
    const results = await runEval({
      cases: cases(3),
      runCase: async (c) => {
        if (c.id === 'C1') throw new Error('boom');
        return ok();
      },
    });
    expect(results[1]).toMatchObject({ status: 'error', error: 'boom', correctDecision: false, correctRoute: false, actual: null, replayInputs: null });
    expect(results[2].status).toBe('ok');
  });

  it('records a timeout as an error', async () => {
    const results = await runEval({
      cases: cases(2),
      timeoutMs: 20,
      runCase: async (c) => {
        if (c.id === 'C0') await sleep(200);
        return ok();
      },
    });
    expect(results[0].status).toBe('error');
    expect(results[0].error).toMatch(/timeout/i);
    expect(results[0].correctDecision).toBe(false);
    expect(results[1].status).toBe('ok');
  });

  it('records non-Error throws', async () => {
    const results = await runEval({ cases: cases(1), runCase: async () => Promise.reject('plain') });
    expect(results[0].error).toBe('plain');
  });
});
