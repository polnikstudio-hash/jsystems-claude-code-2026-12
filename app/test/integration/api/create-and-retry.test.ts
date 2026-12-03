/**
 * POST /api/cases and POST /api/cases/{id}/retry (ADR-002 §3.5, §5).
 * PROVISIONAL FAKES for the model clients, see test/integration/pipeline/pipeline.test.ts header.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageAnalysis, ProposalDraft } from '@/domain/types';
import { createCaseRequest, retryCaseRequest } from '@/server/api/cases';
import { ModelTimeoutError } from '@/server/ai/models';
import { casesRepo } from '@/server/db';
import { tryLock, unlock } from '@/server/pipeline/locks';
import type { PipelineDeps } from '@/server/pipeline';
import { getPolicies, getProductCards, initServer } from '@/server/startup';
import { createSseParser, type SseEvent } from '@/ui/sse';
import { image, jev, thresholds } from '../../unit/domain/routing/fixtures';
import { createTestDb, disposeTestDb, type TestDb } from '../../helpers/db';
import { TMP_DIR } from '../../helpers/template-db';

const BD = '2026-07-01';
const JPEG = fs.readFileSync(path.resolve('../assets/example-images/phone-2.jpeg'));
let t: TestDb;
let uploadsDir: string;
let agentFails = false;

const draft: ProposalDraft = {
  decision: 'accept', headlinePl: 'Zwrot.', justificationPl: 'RET-1.', citedRuleIds: ['RET-1'], knownIssueQuote: null,
  conflictsPl: [], nextStepsPl: [], missingInfoPl: [], injectionSuspected: false,
};

function deps(): PipelineDeps {
  return {
    db: t.db,
    uploadsDir,
    businessDate: BD,
    vision: { analyse: vi.fn(async () => ({ ...image(), model: 'fake', promptVariant: 'vision-return', sentWidth: 1, sentHeight: 1, sentBytes: 1, latencyMs: 1 }) as ImageAnalysis) },
    jev: { judge: vi.fn(async () => jev({ rec: { accept: 0.95, reject: 0.03, partial_refund: 0.02 }, next: { auto: 0.95, human: 0.03, ask_info: 0.02 } })) },
    proposal: {
      propose: vi.fn(async () => {
        if (agentFails) throw new ModelTimeoutError('agent');
        return { draft, model: 'fake', promptVariant: 'agent-return' as const, latencyMs: 1 };
      }),
    },
    cards: getProductCards(),
    policies: getPolicies(),
    thresholds,
  };
}

function form(fields: Record<string, string>, photo: { bytes: Buffer; name: string; type: string } | null = { bytes: JPEG, name: 'p.jpg', type: 'image/jpeg' }): Request {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  if (photo) fd.set('photo', new Blob([new Uint8Array(photo.bytes)], { type: photo.type }), photo.name);
  return new Request('http://localhost/api/cases', { method: 'POST', body: fd });
}

const valid = { type: 'return', orderId: '4903', category: 'laptop', model: 'Nexon X15', purchaseDate: '2026-06-17', reasonCategory: 'changed mind', description: '' };

async function events(res: Response): Promise<SseEvent[]> {
  const p = createSseParser();
  return [...p.push(await res.text()), ...p.flush()] as SseEvent[];
}

beforeEach(() => {
  initServer();
  t = createTestDb();
  uploadsDir = path.join(TMP_DIR, `uploads-api-${process.pid}-${Date.now()}`);
  agentFails = false;
});
afterEach(() => {
  disposeTestDb(t);
  fs.rmSync(uploadsDir, { recursive: true, force: true });
});

describe('POST /api/cases', () => {
  it('valid form → SSE: case, steps, done; case is to_decide', async () => {
    const res = await createCaseRequest(form(valid), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const ev = await events(res);
    expect(ev[0].event).toBe('case');
    const caseId = (ev[0].data as { caseId: number }).caseId;
    expect(ev.at(-1)).toEqual({ event: 'done', data: { caseId, status: 'to_decide' } });
    expect(ev.filter((e) => e.event === 'step')).toHaveLength(8);
    expect(casesRepo.get(t.db, caseId)!.status).toBe('to_decide');
  });

  it('agent failure → SSE error event with step and Polish message', async () => {
    agentFails = true;
    const ev = await events(await createCaseRequest(form(valid), deps()));
    expect(ev.at(-1)).toMatchObject({ event: 'error', data: { step: 'agent', messagePl: expect.stringContaining('Model nie odpowiedział') } });
  });

  it('field errors → 400 with Polish fieldErrors, nothing stored', async () => {
    const res = await createCaseRequest(form({ type: 'complaint', category: '', model: '', purchaseDate: '2026-07-05', reasonCategory: 'battery issue', description: '   ' }, null), deps());
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; fieldErrors: Record<string, string> };
    expect(body.code).toBe('VALIDATION');
    expect(body.fieldErrors).toMatchObject({
      category: 'Wybierz kategorię sprzętu',
      model: 'Podaj nazwę lub model',
      purchaseDate: 'Data zakupu nie może być późniejsza niż data biznesowa',
      description: 'Opis jest wymagany dla reklamacji',
      photo: 'Dodaj jedno zdjęcie urządzenia',
    });
    expect(casesRepo.list(t.db, {}).total).toBe(0);
  });

  it('GIF → 415; photo over 10 MB → 413; Content-Length over 11 MB → 413 before parsing', async () => {
    const gif = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary');
    expect((await createCaseRequest(form(valid, { bytes: gif, name: 'a.gif', type: 'image/gif' }), deps())).status).toBe(415);
    const big = Buffer.concat([JPEG, Buffer.alloc(10 * 1024 * 1024 + 1 - JPEG.length)]);
    expect((await createCaseRequest(form(valid, { bytes: big, name: 'b.jpg', type: 'image/jpeg' }), deps())).status).toBe(413);
    const huge = new Request('http://localhost/api/cases', { method: 'POST', headers: { 'content-length': String(50 * 1024 * 1024), 'content-type': 'multipart/form-data; boundary=x' }, body: 'x' });
    const r = await createCaseRequest(huge, deps());
    expect(r.status).toBe(413);
    expect(await r.json()).toMatchObject({ messagePl: 'Plik przekracza limit 10 MB' });
  });

  it('multi-item order without selected product → 400; product not in order → 400', async () => {
    // Order 5022: completed with 3 items.
    const r1 = await createCaseRequest(form({ ...valid, orderId: '5022' }), deps());
    expect(r1.status).toBe(400);
    expect(((await r1.json()) as { fieldErrors: Record<string, string> }).fieldErrors.selectedProductId).toBe('Wybierz produkt z zamówienia');
    const r2 = await createCaseRequest(form({ ...valid, orderId: '4903', selectedProductId: '59' }), deps());
    expect(((await r2.json()) as { fieldErrors: Record<string, string> }).fieldErrors.selectedProductId).toBe('Wybrany produkt nie należy do zamówienia');
  });

  it('unknown order number is allowed (routed to a human later)', async () => {
    const ev = await events(await createCaseRequest(form({ ...valid, orderId: '999999' }), deps()));
    expect(ev.at(-1)!.event).toBe('done');
  });
});

describe('POST /api/cases/{id}/retry', () => {
  it('resumes an analysis_error case; 409 when to_decide or running; 404 unknown', async () => {
    agentFails = true;
    const d = deps();
    const ev = await events(await createCaseRequest(form(valid), d));
    const caseId = (ev[0].data as { caseId: number }).caseId;
    expect(casesRepo.get(t.db, caseId)!.status).toBe('analysis_error');

    expect(tryLock(caseId)).toBe(true);
    const busy = await retryCaseRequest(String(caseId), d);
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({ messagePl: 'Analiza jest już w toku' });
    unlock(caseId);

    agentFails = false;
    const again = await events(await retryCaseRequest(String(caseId), d));
    expect(again[0]).toEqual({ event: 'case', data: { caseId } });
    expect(again.at(-1)).toEqual({ event: 'done', data: { caseId, status: 'to_decide' } });
    expect((await retryCaseRequest(String(caseId), d)).status).toBe(409);
    expect((await retryCaseRequest('888888', d)).status).toBe(404);
  });

  it('allows retry of an interrupted analysing case (not in the lock set)', async () => {
    const d = deps();
    const ev = await events(await createCaseRequest(form(valid), d));
    const caseId = (ev[0].data as { caseId: number }).caseId;
    casesRepo.update(t.db, caseId, { status: 'analysing' });
    expect((await retryCaseRequest(String(caseId), d)).status).toBe(200);
  });
});
