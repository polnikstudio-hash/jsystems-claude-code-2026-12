import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { caseDetail, caseImage, decideCase, listCases, lookupOrder, metaResponse } from '@/server/api/handlers';
import { casesRepo, proposalsRepo, type NewProposalRow } from '@/server/db';
import { runLocked, isRunning } from '@/server/pipeline/locks';
import { createTestDb, disposeTestDb, type TestDb } from '../../helpers/db';
import { TMP_DIR } from '../../helpers/template-db';

let t: TestDb;
beforeEach(() => {
  t = createTestDb();
});
afterEach(() => disposeTestDb(t));

const BD = '2026-07-01';

function makeCase(status: 'to_decide' | 'analysis_error' | 'analysing' | 'closed' = 'to_decide', extra: Record<string, unknown> = {}) {
  return casesRepo.create(t.db, {
    type: 'return',
    reasonCategory: 'changed mind',
    formJson: { type: 'return', model: 'Nexon X15' },
    status,
    businessDate: BD,
    ...extra,
  });
}

function addProposal(caseId: number, route: 'auto' | 'human' | 'more_info', decision: NewProposalRow['decision'] = 'accept') {
  proposalsRepo.insert(t.db, caseId, {
    decision,
    route,
    markdown: '# Propozycja',
    citedRuleIds: ['RET-1'],
    knownIssueQuote: null,
    conflicts: [],
    source: 'pipeline',
    model: 'm',
    promptVariant: 'agent-return',
  });
}

describe('GET /api/meta', () => {
  it('returns business date, categories, reasons per type and upload limits', () => {
    const r = metaResponse(BD);
    expect(r.businessDate).toBe(BD);
    expect(r.categories).toContain('laptop');
    expect(r.reasonCategories.return).toEqual(['changed mind', 'does not meet expectations', 'wrong item delivered']);
    expect(r.reasonCategories.complaint).toContain('battery issue');
    expect(r.upload).toEqual({ maxBytes: 10 * 1024 * 1024, formats: ['image/jpeg', 'image/png', 'image/webp'] });
  });
});

describe('GET /api/orders/{id} (ADR-002 §8 order lookup)', () => {
  const hasCard = (id: number) => id % 2 === 0;

  it('single-item order: items with hasCard and customer history', () => {
    const r = lookupOrder(t.db, '1', hasCard);
    expect(r.status).toBe(200);
    const body = r.body as { orderId: number; items: { productId: number; hasCard: boolean }[]; history: unknown[] };
    expect(body.orderId).toBe(1);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].hasCard).toBe(body.items[0].productId % 2 === 0);
    expect(Array.isArray(body.history)).toBe(true);
  });

  it('multi-item order lists every item', () => {
    const r = lookupOrder(t.db, '2', hasCard);
    expect((r.body as { items: unknown[] }).items).toHaveLength(2);
  });

  it('cancelled order is returned with its status', () => {
    expect((lookupOrder(t.db, '15', hasCard).body as { status: string }).status).toBe('cancelled');
  });

  it('unknown order → 404 ORDER_NOT_FOUND with Polish message', () => {
    expect(lookupOrder(t.db, '999999', hasCard)).toEqual({ status: 404, body: { code: 'ORDER_NOT_FOUND', messagePl: 'Nie znaleziono zamówienia' } });
  });

  it.each(['abc', '1.5', '-3', ''])('non-integer id %j → 400', (raw) => {
    const r = lookupOrder(t.db, raw, hasCard);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: 'INVALID_ORDER_ID' });
  });
});

describe('GET /api/cases', () => {
  it('lists newest first with filters and total', () => {
    makeCase('to_decide');
    const closed = makeCase('closed', { finalDecision: 'accept', decisionSource: 'ai' });
    const all = listCases(t.db, new URLSearchParams());
    expect(all.status).toBe(200);
    const body = all.body as { items: { id: number; displayNo: string; status: string }[]; total: number };
    expect(body.total).toBe(2);
    expect(body.items[0].id).toBe(closed);
    expect(body.items[0].displayNo).toBe(`#${closed}`);
    const filtered = listCases(t.db, new URLSearchParams({ status: 'closed' })).body as { total: number };
    expect(filtered.total).toBe(1);
  });

  it('invalid filter → 400', () => {
    expect(listCases(t.db, new URLSearchParams({ status: 'nope' })).status).toBe(400);
    expect(listCases(t.db, new URLSearchParams({ page: '0' })).status).toBe(400);
  });
});

describe('GET /api/cases/{id}', () => {
  it('404 for unknown or invalid id', () => {
    expect(caseDetail(t.db, '424242').status).toBe(404);
    expect(caseDetail(t.db, 'x').status).toBe(404);
  });

  it('confirmAllowed only for to_decide with latest route auto; running from the lock set', async () => {
    const id = makeCase();
    addProposal(id, 'human');
    expect((caseDetail(t.db, String(id)).body as { confirmAllowed: boolean }).confirmAllowed).toBe(false);
    addProposal(id, 'auto');
    const d = caseDetail(t.db, String(id)).body as { confirmAllowed: boolean; running: boolean; latestProposal: { version: number }; proposals: unknown[] };
    expect(d.confirmAllowed).toBe(true);
    expect(d.latestProposal.version).toBe(2);
    expect(d.proposals).toHaveLength(2);
    expect(d.running).toBe(false);
    let during = false;
    await runLocked(id, async () => {
      during = (caseDetail(t.db, String(id)).body as { running: boolean }).running;
    });
    expect(during).toBe(true);
    expect(isRunning(id)).toBe(false);
  });

  it('failedStep shows the step and Polish message for analysis_error', () => {
    const id = makeCase('analysis_error', { pipelineJson: { steps: { image: { status: 'done' }, rules: { status: 'done' }, jev: { status: 'done' }, agent: { status: 'error', messagePl: 'Przekroczono czas' } } } });
    expect((caseDetail(t.db, String(id)).body as { failedStep: unknown }).failedStep).toEqual({ step: 'agent', messagePl: 'Przekroczono czas' });
  });

  it('includes the customer display name from the order customer', () => {
    const id = makeCase('to_decide', { customerId: 1 });
    expect((caseDetail(t.db, String(id)).body as { customerName: string | null }).customerName).toEqual(expect.any(String));
  });
});

describe('GET /api/cases/{id}/image', () => {
  it('returns stored original bytes and MIME; 404 when missing', () => {
    const uploads = path.join(TMP_DIR, `uploads-${process.pid}`);
    fs.mkdirSync(path.join(uploads, 'x'), { recursive: true });
    fs.writeFileSync(path.join(uploads, 'x', 'a.jpg'), Buffer.from([1, 2, 3]));
    const id = makeCase('to_decide', { imageOriginalPath: 'x/a.jpg', imageMime: 'image/jpeg', imageBytes: 3 });
    const r = caseImage(t.db, uploads, String(id));
    expect(r.status).toBe(200);
    if (r.status === 200 && 'bytes' in r) {
      expect([...r.bytes]).toEqual([1, 2, 3]);
      expect(r.mime).toBe('image/jpeg');
    }
    expect(caseImage(t.db, uploads, String(makeCase())).status).toBe(404);
    expect(caseImage(t.db, uploads, '777777').status).toBe(404);
    fs.rmSync(uploads, { recursive: true, force: true });
  });
});

describe('POST /api/cases/{id}/decision (ADR-002 §5, TAC-002-04)', () => {
  it('confirm on auto → closed with decisionSource ai and the proposal decision', () => {
    const id = makeCase();
    addProposal(id, 'auto', 'accept');
    const r = decideCase(t.db, String(id), { action: 'confirm' }, BD);
    expect(r.status).toBe(200);
    const row = casesRepo.get(t.db, id)!;
    expect(row).toMatchObject({ status: 'closed', finalDecision: 'accept', decisionSource: 'ai', decidedProposalVersion: 1, aiDecision: 'accept', decidedBusinessDate: BD });
  });

  it('confirm on human route → 409', () => {
    const id = makeCase();
    addProposal(id, 'human', 'needs_human');
    const r = decideCase(t.db, String(id), { action: 'confirm' }, BD);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'CONFIRM_NOT_ALLOWED' });
  });

  it('override → human decision with trimmed reason; second decision → 409', () => {
    const id = makeCase();
    addProposal(id, 'human', 'needs_human');
    const r = decideCase(t.db, String(id), { action: 'override', decision: 'reject', reason: '  Ślady zalania w środku  ' }, BD);
    expect(r.status).toBe(200);
    expect(casesRepo.get(t.db, id)).toMatchObject({ finalDecision: 'reject', decisionSource: 'human', overrideReason: 'Ślady zalania w środku', aiDecision: 'needs_human' });
    expect(decideCase(t.db, String(id), { action: 'override', decision: 'accept', reason: 'drugi raz decyzja' }, BD).status).toBe(409);
  });

  it('short reason or invalid body → 400 with Polish fieldErrors', () => {
    const id = makeCase();
    addProposal(id, 'human');
    const r = decideCase(t.db, String(id), { action: 'override', decision: 'reject', reason: '   krótko  ' }, BD);
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ code: 'VALIDATION', fieldErrors: { reason: 'Podaj uzasadnienie (min. 10 znaków)' } });
    expect(decideCase(t.db, String(id), { action: 'whatever' }, BD).status).toBe(400);
  });

  it('case not ready (analysing, no proposal) → 409; unknown → 404', () => {
    expect(decideCase(t.db, String(makeCase('analysing')), { action: 'override', decision: 'accept', reason: 'wystarczająco długo' }, BD).status).toBe(409);
    expect(decideCase(t.db, '515151', { action: 'confirm' }, BD).status).toBe(404);
  });

  it('two decisions on one case → exactly one 200 and one 409', () => {
    const id = makeCase();
    addProposal(id, 'auto');
    const results = [decideCase(t.db, String(id), { action: 'confirm' }, BD), decideCase(t.db, String(id), { action: 'confirm' }, BD)].map((r) => r.status).sort();
    expect(results).toEqual([200, 409]);
  });
});
