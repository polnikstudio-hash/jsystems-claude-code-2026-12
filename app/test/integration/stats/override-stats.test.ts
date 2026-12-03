import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { casesRepo } from '@/server/db';
import { overrideStats } from '@/server/stats/override-stats';
import { createTestDb, disposeTestDb, type TestDb } from '../../helpers/db';

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => disposeTestDb(t));

const BD = '2026-07-01';

interface Seed {
  type: 'complaint' | 'return';
  reasonCategory: string;
  productId: number | null;
  status?: 'analysing' | 'to_decide' | 'closed';
  decisionSource?: 'ai' | 'human' | null;
  aiDecision?: string | null;
  finalDecision?: 'accept' | 'reject' | 'partial_refund' | null;
  overrideReason?: string | null;
}

function seed(s: Seed): number {
  const closed = (s.status ?? 'closed') === 'closed';
  return casesRepo.create(t.db, {
    type: s.type,
    reasonCategory: s.reasonCategory,
    formJson: { type: s.type, model: 'test' },
    status: s.status ?? 'closed',
    businessDate: BD,
    productId: s.productId,
    finalDecision: closed ? (s.finalDecision ?? 'accept') : null,
    decisionSource: closed ? (s.decisionSource ?? 'ai') : null,
    aiDecision: s.aiDecision ?? null,
    overrideReason: s.overrideReason ?? null,
    decidedBusinessDate: closed ? BD : null,
    closedAt: closed ? `${BD}T10:00:00Z` : null,
  });
}

function productIds(): [number, number] {
  const rows = t.db.prepare('SELECT id FROM products ORDER BY id LIMIT 2').all() as { id: number }[];
  return [rows[0].id, rows[1].id];
}

describe('overrideStats (ADR-005 3.5)', () => {
  it('puts every closed case in exactly one bucket and ignores open cases', () => {
    const [p1, p2] = productIds();
    const a = seed({ type: 'return', reasonCategory: 'changed mind', productId: p1, decisionSource: 'ai', aiDecision: 'accept', finalDecision: 'accept' });
    const b = seed({
      type: 'return',
      reasonCategory: 'changed mind',
      productId: p1,
      decisionSource: 'human',
      aiDecision: 'accept',
      finalDecision: 'reject',
      overrideReason: 'Klient zwrócił towar w terminie',
    });
    const c = seed({ type: 'complaint', reasonCategory: 'battery issue', productId: p2, decisionSource: 'human', aiDecision: 'reject', finalDecision: 'reject' });
    const d = seed({ type: 'complaint', reasonCategory: 'screen defect', productId: p2, decisionSource: 'human', aiDecision: 'needs_human', finalDecision: 'accept' });
    const e = seed({ type: 'complaint', reasonCategory: 'battery issue', productId: p2, decisionSource: 'ai', aiDecision: 'accept', finalDecision: 'accept' });
    const f = seed({
      type: 'return',
      reasonCategory: 'wrong item delivered',
      productId: p2,
      decisionSource: 'human',
      aiDecision: 'partial_refund',
      finalDecision: 'accept',
      overrideReason: 'Wysłano inny model niż zamówiony',
    });
    // Open cases must be ignored even though they carry decision-like values.
    seed({ type: 'return', reasonCategory: 'changed mind', productId: p1, status: 'to_decide', decisionSource: null, aiDecision: 'accept' });
    seed({ type: 'complaint', reasonCategory: 'battery issue', productId: p1, status: 'analysing' });

    const stats = overrideStats(t.db);

    expect(stats.totals).toEqual({ closed: 6, confirmedAi: 2, overridden: 2, humanSame: 1, humanOnly: 1, overrideShare: 2 / 6 });

    expect(stats.byType).toEqual([
      { key: 'complaint', closed: 3, confirmedAi: 1, overridden: 0, humanSame: 1, humanOnly: 1, overrideShare: 0 },
      { key: 'return', closed: 3, confirmedAi: 1, overridden: 2, humanSame: 0, humanOnly: 0, overrideShare: 2 / 3 },
    ]);

    expect(stats.byReason).toEqual([
      { key: 'battery issue', closed: 2, confirmedAi: 1, overridden: 0, humanSame: 1, humanOnly: 0, overrideShare: 0 },
      { key: 'changed mind', closed: 2, confirmedAi: 1, overridden: 1, humanSame: 0, humanOnly: 0, overrideShare: 0.5 },
      { key: 'screen defect', closed: 1, confirmedAi: 0, overridden: 0, humanSame: 0, humanOnly: 1, overrideShare: 0 },
      { key: 'wrong item delivered', closed: 1, confirmedAi: 0, overridden: 1, humanSame: 0, humanOnly: 0, overrideShare: 1 },
    ]);

    expect(stats.byProduct).toEqual([
      { key: 'Nexon X13 Air', closed: 4, confirmedAi: 1, overridden: 1, humanSame: 1, humanOnly: 1, overrideShare: 0.25 },
      { key: 'Nexon X15', closed: 2, confirmedAi: 1, overridden: 1, humanSame: 0, humanOnly: 0, overrideShare: 0.5 },
    ]);

    // Reasons list: only overridden cases, newest first, with the case list display number.
    expect(stats.reasons).toEqual([
      {
        caseId: f,
        displayNo: `#${f}`,
        product: 'Nexon X13 Air',
        aiDecision: 'partial_refund',
        finalDecision: 'accept',
        reason: 'Wysłano inny model niż zamówiony',
      },
      {
        caseId: b,
        displayNo: `#${b}`,
        product: 'Nexon X15',
        aiDecision: 'accept',
        finalDecision: 'reject',
        reason: 'Klient zwrócił towar w terminie',
      },
    ]);
    expect([a, c, d, e].every((id) => !stats.reasons.some((r) => r.caseId === id))).toBe(true);
  });

  it('returns empty totals, empty breakdowns and share 0 when there are no closed cases', () => {
    const [p1] = productIds();
    seed({ type: 'return', reasonCategory: 'changed mind', productId: p1, status: 'to_decide', decisionSource: null, aiDecision: 'accept' });

    expect(overrideStats(t.db)).toEqual({
      totals: { closed: 0, confirmedAi: 0, overridden: 0, humanSame: 0, humanOnly: 0, overrideShare: 0 },
      byType: [],
      byReason: [],
      byProduct: [],
      reasons: [],
    });
  });

  it('returns empty stats for an empty database', () => {
    expect(overrideStats(t.db).totals).toEqual({ closed: 0, confirmedAi: 0, overridden: 0, humanSame: 0, humanOnly: 0, overrideShare: 0 });
  });
});
