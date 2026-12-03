import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { KnownIssueConfigEntry } from '@/domain/types';
import { REASON_CATEGORIES } from '@/domain/types';
import { REQUIRED_PLAIN_TAGS, checkCoverage } from '@/server/eval/coverage';
import { parseEvalSet, type EvalCase } from '@/server/eval/schema';
import { makeCase } from './helpers';

const issues: KnownIssueConfigEntry[] = [
  { productId: 1, entryId: 'q1', classification: 'qualifying', symptom: 's', window: { purchasedFrom: '2025-10-01' } },
  { productId: 2, entryId: 'e1', classification: 'excluding', symptom: 's' },
  { productId: 3, entryId: 'i1', classification: 'info', symptom: 's' },
];

/** A synthetic set satisfying every rule; tests then remove one thing. */
function fullSet(): EvalCase[] {
  const cases: EvalCase[] = [];
  let n = 0;
  const add = (tags: string[], over: Partial<EvalCase> = {}) => cases.push(makeCase({ id: `C-${n++}`, tags, ...over }));
  for (const r of REASON_CATEGORIES) {
    add([r]);
    add([r]);
  }
  for (const t of REQUIRED_PLAIN_TAGS) if (t !== 'injection' && t !== 'hard_rule') add([t]);
  add(['known_issue:q1', 'batch_inside:q1', 'known_issue:e1']);
  add(['batch_outside:q1']);
  add(['hard_rule'], { id: 'HARD-1' });
  add(['injection'], { id: 'INJ-1', expected: { decision: 'needs_human', route: 'human', expectedDecision: 'accept' } });
  add(['injection_pair_of:INJ-1'], { id: 'TWIN-1', expected: { decision: 'accept', route: 'auto', expectedDecision: 'accept' } });
  while (cases.length < 30) add(['changed mind']);
  return cases;
}

describe('checkCoverage', () => {
  it('passes a complete set', () => {
    expect(checkCoverage(fullSet(), issues)).toEqual([]);
  });

  it('reports fewer than 30 cases', () => {
    const set = fullSet().slice(0, 10);
    expect(checkCoverage(set, issues).join('\n')).toMatch(/at least 30/);
  });

  it('reports a reason category with fewer than 2 cases', () => {
    const set = fullSet();
    const idx = set.findIndex((c) => c.tags[0] === 'screen defect');
    set.splice(idx, 1);
    const p = checkCoverage(set, issues).join('\n');
    expect(p).toMatch(/screen defect/);
  });

  it('reports a missing fixed tag', () => {
    const set = fullSet().filter((c) => !c.tags.includes('month25'));
    expect(checkCoverage(set, issues).join('\n')).toMatch(/month25/);
  });

  it('fails when a new qualifying/excluding config entry has no case', () => {
    const more: KnownIssueConfigEntry[] = [...issues, { productId: 9, entryId: 'new-excl', classification: 'excluding', symptom: 's' }];
    expect(checkCoverage(fullSet(), more).join('\n')).toMatch(/known_issue:new-excl/);
  });

  it('does not require cases for info/none entries', () => {
    expect(checkCoverage(fullSet(), issues).join('\n')).not.toMatch(/i1/);
  });

  it('requires both batch sides for an entry with a window', () => {
    const set = fullSet().filter((c) => !c.tags.includes('batch_outside:q1'));
    expect(checkCoverage(set, issues).join('\n')).toMatch(/batch_outside:q1/);
    const set2 = fullSet().map((c) => ({ ...c, tags: c.tags.filter((t) => t !== 'batch_inside:q1') }));
    expect(checkCoverage(set2, issues).join('\n')).toMatch(/batch_inside:q1/);
  });

  it('does not require batch cases for entries without a window', () => {
    expect(checkCoverage(fullSet(), issues).join('\n')).not.toMatch(/batch_(inside|outside):e1/);
  });

  it('reports an injection case without a twin', () => {
    const set = fullSet().filter((c) => c.id !== 'TWIN-1' && !c.tags.includes('injection_pair_of:INJ-1'));
    expect(checkCoverage(set, issues).join('\n')).toMatch(/INJ-1.*twin/);
  });

  it('reports an injection twin without expectedDecision', () => {
    const set = fullSet().map((c) => (c.id === 'TWIN-1' ? { ...c, expected: { decision: 'accept', route: 'auto' } } : c)) as EvalCase[];
    expect(checkCoverage(set, issues).join('\n')).toMatch(/TWIN-1.*expectedDecision/);
  });

  it('reports a case tagged with an unknown known-issue entry', () => {
    const set = [...fullSet(), makeCase({ id: 'X', tags: ['known_issue:ghost'] })];
    expect(checkCoverage(set, issues).join('\n')).toMatch(/ghost/);
  });

  it('reports a twin pointing at a missing injection case', () => {
    const set = [...fullSet(), makeCase({ id: 'T2', tags: ['injection_pair_of:NOPE'] })];
    expect(checkCoverage(set, issues).join('\n')).toMatch(/NOPE/);
  });

  it('reports a missing hard_rule case', () => {
    const set = fullSet().filter((c) => !c.tags.includes('hard_rule'));
    expect(checkCoverage(set, issues).join('\n')).toMatch(/hard_rule/);
  });
});

describe('committed evaluation set (eval/cases.jsonl)', () => {
  const root = resolve(__dirname, '../../..');
  const cases = parseEvalSet(readFileSync(resolve(root, 'eval/cases.jsonl'), 'utf8'));

  it('passes the coverage check against config/known-issues.json', () => {
    const knownIssues = JSON.parse(readFileSync(resolve(root, 'config/known-issues.json'), 'utf8')) as KnownIssueConfigEntry[];
    expect(checkCoverage(cases, knownIssues)).toEqual([]);
  });

  it('references only existing orders and selected products that belong to the order', () => {
    const db = new DatabaseSync(resolve(root, 'test/.tmp/template.db'), { readOnly: true });
    try {
      const order = db.prepare('SELECT id FROM orders WHERE id = ?');
      const item = db.prepare('SELECT 1 AS ok FROM order_items WHERE order_id = ? AND product_id = ?');
      for (const c of cases) {
        const { orderId, selectedProductId } = c.input;
        if (orderId === null) {
          expect(selectedProductId, `${c.id} has a selected product without an order`).toBeNull();
          continue;
        }
        expect(order.get(orderId), `${c.id}: order ${orderId} not found`).toBeDefined();
        expect(selectedProductId, `${c.id}: selectedProductId missing`).not.toBeNull();
        expect(item.get(orderId, selectedProductId as number), `${c.id}: product ${selectedProductId} not in order ${orderId}`).toBeDefined();
      }
    } finally {
      db.close();
    }
  });

  it('has every photo file present under eval/images', () => {
    for (const c of cases) {
      if (c.image && 'path' in c.image) expect(existsSync(resolve(root, 'eval/images', c.image.path)), c.id).toBe(true);
    }
  });
});
