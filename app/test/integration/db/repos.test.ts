import { afterAll, describe, expect, it } from 'vitest';
import {
  casesRepo,
  messagesRepo,
  metaRepo,
  ordersRepo,
  productsRepo,
  proposalsRepo,
  type NewCaseRow,
} from '../../../src/server/db';
import { createTestDb, disposeTestDb } from '../../helpers/db';

const t = createTestDb();
const { db } = t;
afterAll(() => disposeTestDb(t));

const one = <T>(sql: string, ...p: (string | number)[]) => db.prepare(sql).get(...p) as T;

function newCase(over: Partial<NewCaseRow> = {}): NewCaseRow {
  return {
    type: 'complaint',
    reasonCategory: 'battery issue',
    orderId: null,
    productId: null,
    customerId: null,
    formJson: { model: 'X' },
    status: 'to_decide',
    businessDate: '2026-07-01',
    ...over,
  };
}

describe('metaRepo / productsRepo', () => {
  it('lists distinct categories sorted', () => {
    expect(metaRepo.categories(db)).toEqual(['headphones', 'laptop', 'monitor', 'router', 'smartphone', 'smartwatch', 'tablet']);
  });
  it('finds a product by normalised name', () => {
    expect(productsRepo.findByNormalisedName(db, '  nexon   X15 creator ')).toEqual({ productId: 12, name: 'Nexon X15 Creator', category: 'laptop' });
    expect(productsRepo.findByNormalisedName(db, 'Nexon')).toBeNull();
    expect(productsRepo.get(db, 12)?.name).toBe('Nexon X15 Creator');
    expect(productsRepo.get(db, 99999)).toBeNull();
  });
});

describe('ordersRepo.getSnapshot', () => {
  it('single-item order selects the only item', () => {
    const s = ordersRepo.getSnapshot(db, 1, {});
    expect(s).not.toBeNull();
    expect(s!.items).toHaveLength(1);
    expect(s!.selectedProduct).toEqual(s!.items[0]);
    expect(s!.customerId).toBe(one<{ customer_id: number }>('SELECT customer_id FROM orders WHERE id = 1').customer_id);
  });
  it('multi-item order needs selectedProductId', () => {
    const s = ordersRepo.getSnapshot(db, 27, {});
    expect(s!.items).toHaveLength(3);
    expect(s!.selectedProduct).toBeNull();
    const pid = s!.items[1].productId;
    expect(ordersRepo.getSnapshot(db, 27, { selectedProductId: pid })!.selectedProduct?.productId).toBe(pid);
    expect(ordersRepo.getSnapshot(db, 27, { selectedProductId: 99999 })!.selectedProduct).toBeNull();
  });
  it('cancelled order keeps its status; unknown order is null', () => {
    expect(ordersRepo.getSnapshot(db, 15, {})!.status).toBe('cancelled');
    expect(ordersRepo.getSnapshot(db, 99999999, {})).toBeNull();
  });
});

describe('customer history', () => {
  it('merges sample complaints and app cases, excluding the current case, newest first', () => {
    const order = one<{ id: number; customer_id: number }>(
      `SELECT o.id, o.customer_id FROM orders o JOIN complaints c ON c.order_id = o.id GROUP BY o.customer_id HAVING COUNT(*) >= 2 LIMIT 1`,
    );
    const sampleCount = one<{ n: number }>(
      'SELECT COUNT(*) AS n FROM complaints c JOIN orders o ON o.id = c.order_id WHERE o.customer_id = ?',
      order.customer_id,
    ).n;
    const item = one<{ product_id: number }>('SELECT product_id FROM order_items WHERE order_id = ? LIMIT 1', order.id);
    const base = ordersRepo.customerHistory(db, order.customer_id);
    expect(base).toHaveLength(sampleCount);
    expect(base.every((h) => h.source === 'historical' && h.productName.length > 0)).toBe(true);
    const dates = base.map((h) => h.date);
    expect([...dates].sort().reverse()).toEqual(dates);

    const other = casesRepo.create(db, newCase({ orderId: order.id, productId: item.product_id, customerId: order.customer_id, businessDate: '2026-07-01' }));
    const current = casesRepo.create(db, newCase({ orderId: order.id, productId: item.product_id, customerId: order.customer_id, status: 'analysing' }));
    const hist = ordersRepo.customerHistory(db, order.customer_id, current);
    expect(hist).toHaveLength(sampleCount + 1);
    expect(hist[0]).toMatchObject({ source: 'app', date: '2026-07-01', type: 'complaint', reasonCategory: 'battery issue' });
    expect(ordersRepo.customerHistory(db, order.customer_id)).toHaveLength(sampleCount + 2);

    const snap = ordersRepo.getSnapshot(db, order.id, { excludeCaseId: current });
    expect(snap!.customerHistory).toHaveLength(sampleCount + 1);
    expect(other).not.toBe(current);
  });
});

describe('casesRepo', () => {
  it('creates, gets (JSON parsed), updates and lists', () => {
    const id = casesRepo.create(db, newCase({ formJson: { a: [1, 2] }, injectionFlag: true }));
    const row = casesRepo.get(db, id)!;
    expect(row.formJson).toEqual({ a: [1, 2] });
    expect(row.injectionFlag).toBe(true);
    expect(row.ruleResultsJson).toBeNull();
    casesRepo.update(db, id, { status: 'analysis_error', pipelineJson: { image: 'error' } });
    const upd = casesRepo.get(db, id)!;
    expect(upd.status).toBe('analysis_error');
    expect(upd.pipelineJson).toEqual({ image: 'error' });
    expect(casesRepo.get(db, 987654)).toBeNull();
    const list = casesRepo.list(db, { status: 'analysis_error', type: 'complaint' });
    expect(list.total).toBeGreaterThanOrEqual(1);
    expect(list.items.some((i) => i.id === id)).toBe(true);
    const ids = casesRepo.list(db, {}).items.map((i) => i.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
  });

  it('paginates by 50', () => {
    for (let i = 0; i < 52; i++) casesRepo.create(db, newCase({ type: 'return', reasonCategory: 'changed mind' }));
    const p1 = casesRepo.list(db, { type: 'return', page: 1 });
    const p2 = casesRepo.list(db, { type: 'return', page: 2 });
    expect(p1.items).toHaveLength(50);
    expect(p2.items).toHaveLength(2);
    expect(p1.total).toBe(52);
  });

  it('decide succeeds once, then returns false', () => {
    const id = casesRepo.create(db, newCase());
    const d = { finalDecision: 'accept', decisionSource: 'ai', overrideReason: null, decidedProposalVersion: 1, aiDecision: 'accept', decidedBusinessDate: '2026-07-02', expectStatus: 'to_decide' } as const;
    expect(casesRepo.decide(db, id, d)).toBe(true);
    expect(casesRepo.decide(db, id, d)).toBe(false);
    const row = casesRepo.get(db, id)!;
    expect(row).toMatchObject({ status: 'closed', finalDecision: 'accept', decisionSource: 'ai', decidedBusinessDate: '2026-07-02', aiDecision: 'accept' });
    expect(row.closedAt).toBeTruthy();
  });

  it('all_complaints shows a closed app case on the business-date timeline', () => {
    const id = casesRepo.create(db, newCase({ businessDate: '2026-07-01' }));
    casesRepo.decide(db, id, { finalDecision: 'accept', decisionSource: 'human', overrideReason: 'long enough reason', decidedProposalVersion: 1, aiDecision: 'reject', decidedBusinessDate: '2026-07-03', expectStatus: 'to_decide' });
    const row = one<Record<string, unknown>>("SELECT * FROM all_complaints WHERE source = 'app' AND case_id = ?", id);
    expect(row).toMatchObject({ created_at: '2026-07-01', resolved_at: '2026-07-03', decision: 'accepted', decision_source: 'human', type: 'complaint' });
    const open = casesRepo.create(db, newCase());
    expect(one<{ n: number }>("SELECT COUNT(*) AS n FROM all_complaints WHERE case_id = ?", open).n).toBe(0);
    expect(one<{ n: number }>("SELECT COUNT(*) AS n FROM all_complaints WHERE source = 'historical'").n).toBe(435);
  });
});

describe('proposalsRepo / messagesRepo', () => {
  it('assigns increasing versions and seqs per case', () => {
    const id = casesRepo.create(db, newCase());
    const p = { decision: 'accept', route: 'auto', markdown: 'm', citedRuleIds: ['WARRANTY'], knownIssueQuote: null, conflicts: [], source: 'pipeline', model: 'x', promptVariant: 'agent-return' } as const;
    expect(proposalsRepo.insert(db, id, p)).toBe(1);
    expect(proposalsRepo.insert(db, id, { ...p, decision: 'reject', source: 'chat_revision' })).toBe(2);
    expect(proposalsRepo.list(db, id).map((r) => r.version)).toEqual([1, 2]);
    expect(proposalsRepo.latest(db, id)).toMatchObject({ version: 2, decision: 'reject', citedRuleIds: ['WARRANTY'] });
    expect(proposalsRepo.latest(db, 987654)).toBeNull();

    expect(messagesRepo.append(db, id, { role: 'user', uiMessage: { id: 'a', parts: [] } })).toBe(1);
    expect(messagesRepo.append(db, id, { role: 'assistant', uiMessage: { id: 'b', parts: [] }, proposalVersion: 2 })).toBe(2);
    const msgs = messagesRepo.list(db, id);
    expect(msgs.map((m) => m.seq)).toEqual([1, 2]);
    expect(msgs[1]).toMatchObject({ role: 'assistant', uiMessage: { id: 'b', parts: [] }, proposalVersion: 2 });
    expect(msgs[0].proposalVersion).toBeNull();
  });
});
