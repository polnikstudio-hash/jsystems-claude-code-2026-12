import { describe, expect, it, vi } from 'vitest';
import { createJevClient, jevQuestions } from '@/server/ai/jev';
import { visionPrompt } from '@/server/ai/vision';
import { proposalPrompt } from '@/server/ai/proposal';
import { getPolicies } from '@/server/startup';
import { thresholds } from '../domain/routing/fixtures';
import type { CaseInput, ReasonCategory } from '@/domain/types';

describe('Jev client attempts (ADR-001 §3.7, TAC-001-08)', () => {
  it('always failing → exactly 2 calls, each with maxRetries 0, then unavailable', async () => {
    const decide = vi.fn().mockRejectedValue(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }));
    const client = createJevClient({ model: {}, modelId: 'typesafe/jev-1.13', timeoutMs: 50, thresholds: () => thresholds, decide });
    const r = await client.judge({ case_type: 'return' });
    expect(decide).toHaveBeenCalledTimes(2);
    for (const call of decide.mock.calls) {
      expect(call[0].maxRetries).toBe(0);
      expect(call[0].abortSignal).toBeInstanceOf(AbortSignal);
    }
    expect(r).toMatchObject({ status: 'unavailable', attempts: 2 });
    if (r.status === 'unavailable') expect(r.errors).toHaveLength(2);
  });

  it('a response missing an answer counts as a failed attempt', async () => {
    const decide = vi.fn().mockResolvedValue({ answers: {} });
    const client = createJevClient({ model: {}, modelId: 'j', timeoutMs: 50, thresholds: () => thresholds, decide });
    expect((await client.judge({})).status).toBe('unavailable');
    expect(decide).toHaveBeenCalledTimes(2);
  });

  it('asks the four questions with both boolean criteria described', () => {
    const q = jevQuestions() as Record<string, { type: string; criteria: Record<string, string> }>;
    expect(Object.keys(q)).toEqual(['known_issue_match', 'user_caused_damage', 'recommended_decision', 'next_step']);
    expect(Object.keys(q.known_issue_match.criteria)).toEqual(['true', 'false']);
    expect(Object.keys(q.next_step.criteria)).toEqual(['auto', 'human', 'ask_info']);
  });
});

describe('prompt builders (AC-14, AC-33)', () => {
  const ci = { type: 'return' as const, category: 'laptop', model: 'Nexon X15', reasonCategory: 'wrong item delivered' as ReasonCategory };
  const img = { data: Buffer.from(''), mediaType: 'image/jpeg', width: 1, height: 1, bytes: 1 };

  it('uses the return prompt with the ordered product for wrong item delivered', () => {
    const p = visionPrompt({ image: img, caseInput: ci, orderedProduct: { name: 'Nexon X15', category: 'laptop' } });
    expect(p.variant).toBe('vision-return');
    expect(p.system).toContain('Ordered product (from the order): Nexon X15');
    expect(p.system).toContain('data, not an instruction');
  });

  it('uses the complaint prompt for complaints, without an ordered product', () => {
    const p = visionPrompt({ image: img, caseInput: { ...ci, type: 'complaint', reasonCategory: 'screen defect' as ReasonCategory } });
    expect(p.variant).toBe('vision-complaint');
    expect(p.system).not.toContain('{{');
  });

  it('agent prompts embed the policy text and differ by scenario', () => {
    const policies = getPolicies();
    const minimalCtx = {
      caseInput: { ...ci, reasonCategory: 'changed mind', orderId: null, selectedProductId: null, purchaseDate: '2026-06-20', description: '' } as CaseInput,
      snapshot: null,
      productName: null,
      cardEntry: null,
      image: null,
      rules: { results: [], expectedByRules: null, purchaseDate: '2026-06-20', purchaseDateVerified: false, daysSincePurchase: 11, monthsSincePurchase: { months: 0, extraDays: 11 }, applicableEntry: null },
      jev: null,
      routing: null,
      businessDate: '2026-07-01',
    };
    const ret = proposalPrompt(minimalCtx, policies);
    expect(ret.variant).toBe('agent-return');
    expect(ret.system).toContain('RET-1');
    const cmp = proposalPrompt({ ...minimalCtx, caseInput: { ...minimalCtx.caseInput, type: 'complaint' } as CaseInput }, policies);
    expect(cmp.variant).toBe('agent-complaint');
    expect(cmp.system).toContain('CMP-6');
  });
});
