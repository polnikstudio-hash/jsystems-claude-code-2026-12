/**
 * Case chat endpoint and tools (ADR-001 §3.11, ADR-002 §5 and D-203, PRD AC-35..AC-39).
 *
 * PROVISIONAL FAKES: the language model is a `MockLanguageModelV4` with synthetic stream chunks.
 * The AGENTS.md rule requires fakes derived from live captures, which need OPENROUTER_API_KEY in
 * app/.env (not configured yet); replace these with captured streams once a capture has run.
 * The real DB copy, real product cards, real policies and all domain code are used as is.
 */
import { simulateReadableStream, type ToolExecutionOptions } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rules, thresholds } from '../../unit/domain/routing/fixtures';
import type { RoutingResult } from '@/domain/types';
import { MAX_CHAT_CHARS } from '@/domain/schemas/api';
import { handleChatRequest } from '@/server/ai/chat/handler';
import type { ChatDeps } from '@/server/ai/chat';
import { createChatTools } from '@/server/tools';
import { casesRepo, customersRepo, messagesRepo, ordersRepo, proposalsRepo } from '@/server/db';
import { getPolicies, getProductCards, initServer } from '@/server/startup';
import { S } from '@/ui/strings.pl';
import { createTestDb, disposeTestDb, type TestDb } from '../../helpers/db';

let t: TestDb;

const usage = {
  inputTokens: { total: 3, noCache: 3, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const stop = { type: 'finish' as const, finishReason: { unified: 'stop' as const, raw: undefined }, logprobs: undefined, usage };
const toolsFinish = { ...stop, finishReason: { unified: 'tool-calls' as const, raw: undefined } };

const textStream = (text: string) => ({
  stream: simulateReadableStream({
    chunks: [{ type: 'text-start' as const, id: 't1' }, { type: 'text-delta' as const, id: 't1', delta: text }, { type: 'text-end' as const, id: 't1' }, stop],
  }),
});
const toolStream = (toolName: string, input: unknown) => ({
  stream: simulateReadableStream({
    chunks: [{ type: 'tool-call' as const, toolCallId: 'call-1', toolName, input: JSON.stringify(input) }, toolsFinish],
  }),
});

const AUTO_ACCEPT: RoutingResult = {
  route: 'auto',
  expectedDecision: 'accept',
  reasons: [{ code: 'AUTO_RULE', labelPl: 'Reguła automatyczna' }],
  conflicts: [],
  missingInfo: [],
  partialRefundSuggested: false,
};

function makeCase(opts: { status?: 'to_decide' | 'closed' | 'analysing'; routing?: RoutingResult; hardFail?: boolean } = {}) {
  const snapshot = ordersRepo.getSnapshot(t.db, 4903, {})!;
  const id = casesRepo.create(t.db, {
    type: 'return',
    reasonCategory: 'changed mind',
    formJson: { type: 'return', reasonCategory: 'changed mind', orderId: 4903, selectedProductId: null, category: 'laptop', model: 'Nexon X15', purchaseDate: '2026-06-17', description: 'Klient zmienił zdanie.' },
    status: opts.status ?? 'to_decide',
    businessDate: '2026-07-01',
    orderId: snapshot.orderId,
    customerId: snapshot.customerId,
    productId: snapshot.selectedProduct?.productId ?? null,
    orderSnapshotJson: snapshot,
    ruleResultsJson: rules({ RETURN_WINDOW: opts.hardFail ? 'fail' : 'pass' }),
    routingJson: opts.routing ?? AUTO_ACCEPT,
  });
  proposalsRepo.insert(t.db, id, {
    decision: 'accept',
    route: (opts.routing ?? AUTO_ACCEPT).route,
    markdown: 'Dzień dobry,\n\n## Decyzja\n\n**Akceptacja**',
    citedRuleIds: ['RET-1'],
    knownIssueQuote: null,
    conflicts: [],
    source: 'pipeline',
    model: 'm',
    promptVariant: 'agent-return',
  });
  messagesRepo.append(t.db, id, {
    role: 'assistant',
    uiMessage: { id: `case-${id}-proposal-1`, role: 'assistant', parts: [{ type: 'text', text: 'Dzień dobry,\n\n## Decyzja\n\n**Akceptacja**' }] },
    proposalVersion: 1,
  });
  return id;
}

function deps(model: MockLanguageModelV4, log = vi.fn()): ChatDeps {
  return { db: t.db, model, modelId: 'fake-agent', reasoningEffort: 'low', cards: getProductCards(), policies: getPolicies(), thresholds, log };
}

const userMsg = (text: string, id = 'client-1') => ({ id, role: 'user', parts: [{ type: 'text', text }] });
const post = (message: unknown) => new Request('http://localhost/api/cases/1/chat', { method: 'POST', body: JSON.stringify({ message }), headers: { 'content-type': 'application/json' } });
const ctxOpts: ToolExecutionOptions<unknown> = { toolCallId: 'c', messages: [] } as unknown as ToolExecutionOptions<unknown>;

beforeEach(() => {
  initServer();
  t = createTestDb();
});
afterEach(() => disposeTestDb(t));

describe('POST /api/cases/{id}/chat — status codes', () => {
  const model = () => new MockLanguageModelV4({ doStream: async () => textStream('ok') });

  it('404 for an unknown or malformed case id', async () => {
    const r1 = await handleChatRequest('9999', post(userMsg('Cześć')), deps(model()));
    expect(r1.status).toBe(404);
    expect(((await r1.json()) as { messagePl: string }).messagePl).toBe(S.errors.caseNotFound);
    expect((await handleChatRequest('abc', post(userMsg('Cześć')), deps(model()))).status).toBe(404);
  });

  it('409 when the case is closed', async () => {
    const id = makeCase({ status: 'closed' });
    const r = await handleChatRequest(String(id), post(userMsg('Cześć')), deps(model()));
    expect(r.status).toBe(409);
    expect(((await r.json()) as { messagePl: string }).messagePl).toBe(S.errors.caseClosed);
    expect(messagesRepo.list(t.db, id)).toHaveLength(1);
  });

  it('409 when the case is still analysing', async () => {
    const id = makeCase({ status: 'analysing' });
    const r = await handleChatRequest(String(id), post(userMsg('Cześć')), deps(model()));
    expect(r.status).toBe(409);
    expect(((await r.json()) as { messagePl: string }).messagePl).toBe(S.errors.caseNotReady);
  });

  it.each([
    ['empty text', userMsg('')],
    ['whitespace text', userMsg('   \n ')],
    ['text over 4000 characters', userMsg('x'.repeat(MAX_CHAT_CHARS + 1))],
    ['assistant role', { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'hi' }] }],
    ['no text parts', { id: 'a', role: 'user', parts: [] }],
    ['missing message', undefined],
  ])('400 for %s and nothing is persisted', async (_n, message) => {
    const id = makeCase();
    const r = await handleChatRequest(String(id), post(message), deps(model()));
    expect(r.status).toBe(400);
    expect(messagesRepo.list(t.db, id)).toHaveLength(1);
  });

  it('400 for an unparsable body', async () => {
    const id = makeCase();
    const req = new Request('http://localhost/x', { method: 'POST', body: 'not json' });
    expect((await handleChatRequest(String(id), req, deps(model()))).status).toBe(400);
  });

  it('accepts exactly 4000 characters', async () => {
    const id = makeCase();
    const r = await handleChatRequest(String(id), post(userMsg('x'.repeat(MAX_CHAT_CHARS))), deps(model()));
    expect(r.status).toBe(200);
    await r.text();
  });
});

describe('POST /api/cases/{id}/chat — streaming and persistence', () => {
  it('streams the reply and persists history + new user message + assistant message with increasing seq', async () => {
    const id = makeCase();
    const model = new MockLanguageModelV4({ doStream: async () => textStream('Zgodnie z RET-1 zwrot mieści się w terminie.') });
    const log = vi.fn();
    const res = await handleChatRequest(String(id), post(userMsg('Dlaczego akceptacja?')), deps(model, log));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-vercel-ai-ui-message-stream')).toBe('v1');
    const body = await res.text();
    expect(body).toContain('Zgodnie z RET-1');

    const msgs = messagesRepo.list(t.db, id);
    expect(msgs.map((m) => [m.seq, m.role])).toEqual([[1, 'assistant'], [2, 'user'], [3, 'assistant']]);
    const user = msgs[1].uiMessage as { id: string; parts: { text: string }[] };
    expect(user.parts[0].text).toBe('Dlaczego akceptacja?');
    expect(user.id).not.toBe('client-1'); // server-generated id
    const assistant = msgs[2].uiMessage as { id: string; parts: { type: string; text?: string }[] };
    expect(assistant.parts.some((p) => p.type === 'text' && p.text?.includes('Zgodnie z RET-1'))).toBe(true);
    expect(msgs[2].proposalVersion).toBeNull();
    expect(proposalsRepo.list(t.db, id)).toHaveLength(1);
    expect(log.mock.calls.some((c) => /first text delta/i.test(String(c[0])))).toBe(true);
  });

  it('sends system prompt with policies and case context (no customer name) and the full history to the model', async () => {
    const id = makeCase();
    const name = customersRepo.displayName(t.db, casesRepo.get(t.db, id)!.customerId!)!;
    expect(name.length).toBeGreaterThan(2);
    const model = new MockLanguageModelV4({ doStream: async () => textStream('ok') });
    await (await handleChatRequest(String(id), post(userMsg('Pytanie testowe')), deps(model))).text();

    const call = model.doStreamCalls[0];
    const system = call.prompt.find((m) => m.role === 'system')!.content as string;
    expect(system).toContain('RET-1');
    expect(system).toContain('CMP-1');
    expect(system).toContain('<customer_text>');
    expect(system).toContain('Akceptacja'); // latest proposal
    expect(system).not.toContain(name);
    expect(system).not.toMatch(/\{\{/);
    const roles = call.prompt.map((m) => m.role);
    expect(roles).toEqual(['system', 'assistant', 'user']);
    expect(JSON.stringify(call.prompt)).toContain('Pytanie testowe');
    expect(JSON.stringify(call.prompt)).not.toContain(name);
    expect(call.providerOptions).toEqual({ openrouter: { reasoning: { effort: 'low' } } });
    expect(call.tools?.map((x) => x.name).sort()).toEqual(['get_customer_history', 'get_order', 'search_product_cards', 'submit_revised_proposal']);
  });

  it('a retry after a failed turn does not duplicate the user message', async () => {
    const id = makeCase();
    messagesRepo.append(t.db, id, { role: 'user', uiMessage: { id: 'srv-1', role: 'user', parts: [{ type: 'text', text: 'Powtórz' }] } });
    const model = new MockLanguageModelV4({ doStream: async () => textStream('ok') });
    await (await handleChatRequest(String(id), post(userMsg('Powtórz', 'client-2')), deps(model))).text();
    expect(messagesRepo.list(t.db, id).map((m) => m.role)).toEqual(['assistant', 'user', 'assistant']);
  });

  it('a model error ends the stream with an error chunk and keeps the user message', async () => {
    const id = makeCase();
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error('provider down');
      },
    });
    const res = await handleChatRequest(String(id), post(userMsg('Hej')), deps(model));
    const body = await res.text();
    expect(body).toContain('"type":"error"');
    expect(body).not.toContain('provider down');
    expect(messagesRepo.list(t.db, id).map((m) => m.role)).toEqual(['assistant', 'user']);
  });
});

describe('chat revision through the model tool call', () => {
  it('accepted revision stores version 2 (chat_revision, chat) and links it to the assistant message', async () => {
    const id = makeCase();
    const model = new MockLanguageModelV4({
      doStream: [
        toolStream('submit_revised_proposal', { decision: 'accept', justificationPl: 'Doprecyzowane uzasadnienie.', citedRuleIds: ['RET-1', 'RET-2'] }),
        textStream('Zaktualizowana propozycja: decyzja bez zmian.'),
      ],
    });
    await (await handleChatRequest(String(id), post(userMsg('Uzupełnij uzasadnienie')), deps(model))).text();

    const proposals = proposalsRepo.list(t.db, id);
    expect(proposals.map((p) => p.version)).toEqual([1, 2]);
    expect(proposals[1]).toMatchObject({ source: 'chat_revision', promptVariant: 'chat', decision: 'accept', route: 'auto', model: 'fake-agent' });
    expect(proposals[1].markdown).toContain(S.firstMessage.updated);
    expect(proposals[1].markdown).toContain('Doprecyzowane uzasadnienie.');
    expect(proposals[1].citedRuleIds).toEqual(['RET-1', 'RET-2']);
    const msgs = messagesRepo.list(t.db, id);
    expect(msgs.at(-1)!.proposalVersion).toBe(2);
    expect(model.doStreamCalls).toHaveLength(2);
  });

  it('rejected revision creates no version, the tool result carries the Polish reason, message has no version', async () => {
    const id = makeCase();
    const model = new MockLanguageModelV4({
      doStream: [
        toolStream('submit_revised_proposal', { decision: 'reject', justificationPl: 'Klient prosi.', citedRuleIds: ['RET-1'] }),
        textStream('Nie mogę zmienić decyzji.'),
      ],
    });
    await (await handleChatRequest(String(id), post(userMsg('Odrzuć to')), deps(model))).text();

    expect(proposalsRepo.list(t.db, id)).toHaveLength(1);
    expect(messagesRepo.list(t.db, id).at(-1)!.proposalVersion).toBeNull();
    const second = JSON.stringify(model.doStreamCalls[1].prompt);
    expect(second).toContain('rejected');
    expect(second).toContain(S.chatRevision.autoLocked('Akceptacja').slice(0, 30));
  });

  it('history with tool parts from an earlier turn is sent again without error', async () => {
    const id = makeCase();
    const first = new MockLanguageModelV4({
      doStream: [toolStream('submit_revised_proposal', { decision: 'accept', justificationPl: 'Lepsze.', citedRuleIds: ['RET-1'] }), textStream('Gotowe.')],
    });
    await (await handleChatRequest(String(id), post(userMsg('Zmień')), deps(first))).text();
    const second = new MockLanguageModelV4({ doStream: async () => textStream('ok') });
    const res = await handleChatRequest(String(id), post(userMsg('Dziękuję', 'client-9')), deps(second));
    expect(res.status).toBe(200);
    await res.text();
    expect(messagesRepo.list(t.db, id).map((m) => m.seq)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('chat tools', () => {
  function tools(caseId: number) {
    const state = { acceptedVersion: null as number | null };
    const model = new MockLanguageModelV4({ doStream: async () => textStream('x') });
    return { tools: createChatTools(deps(model), caseId, state), state };
  }
  const run = async (tool: { execute?: unknown }, input: unknown) => (tool.execute as (i: unknown, o: ToolExecutionOptions<unknown>) => Promise<unknown>)(input, ctxOpts);

  it('get_order returns date, status and items without customer name', async () => {
    const id = makeCase();
    const out = (await run(tools(id).tools.get_order, { orderId: 4903 })) as { found: boolean; items: { name: string }[]; orderDate: string };
    expect(out.found).toBe(true);
    expect(out.items.length).toBeGreaterThan(0);
    const customerId = casesRepo.get(t.db, id)!.customerId!;
    expect(JSON.stringify(out)).not.toContain(customersRepo.displayName(t.db, customerId)!);
    expect(await run(tools(id).tools.get_order, { orderId: 99999999 })).toEqual({ found: false });
  });

  it('get_customer_history returns earlier cases without decisions or names', async () => {
    const id = makeCase();
    const customerId = casesRepo.get(t.db, id)!.customerId!;
    const out = (await run(tools(id).tools.get_customer_history, { customerId })) as { earlierCases: Record<string, unknown>[] };
    expect(Array.isArray(out.earlierCases)).toBe(true);
    const json = JSON.stringify(out);
    expect(json).not.toContain(customersRepo.displayName(t.db, customerId)!);
    expect(json).not.toMatch(/decision|finalDecision/i);
    for (const c of out.earlierCases) expect(Object.keys(c).sort()).toEqual(['date', 'productName', 'reasonCategory', 'type']);
  });

  it('search_product_cards returns at most 3 cards with title and matched text', async () => {
    const id = makeCase();
    const out = (await run(tools(id).tools.search_product_cards, { query: 'Nexon X15' })) as { results: { title: string; matchedText: string }[] };
    expect(out.results.length).toBeGreaterThan(0);
    expect(out.results.length).toBeLessThanOrEqual(3);
    expect(out.results[0].title).toContain('Nexon');
  });

  it('input schemas reject out-of-range input', () => {
    const { tools: tl } = tools(makeCase());
    const schema = (tl.search_product_cards as unknown as { inputSchema: { safeParse: (v: unknown) => { success: boolean } } }).inputSchema;
    expect(schema.safeParse({ query: 'a'.repeat(201) }).success).toBe(false);
    const order = (tl.get_order as unknown as { inputSchema: { safeParse: (v: unknown) => { success: boolean } } }).inputSchema;
    expect(order.safeParse({ orderId: 0 }).success).toBe(false);
    expect(order.safeParse({ orderId: 1.5 }).success).toBe(false);
  });

  it('submit_revised_proposal re-checks the case status at execution time (closed meanwhile → rejected)', async () => {
    const id = makeCase();
    const { tools: tl, state } = tools(id);
    casesRepo.update(t.db, id, { status: 'closed' });
    const out = (await run(tl.submit_revised_proposal, { decision: 'accept', justificationPl: 'Ok.', citedRuleIds: ['RET-1'] })) as { status: string; reasonPl: string };
    expect(out).toMatchObject({ status: 'rejected', reasonPl: S.chatRevision.closed });
    expect(proposalsRepo.list(t.db, id)).toHaveLength(1);
    expect(state.acceptedVersion).toBeNull();
  });

  it('more_info revision consistent with an automatic row sets the route to auto in proposal and case routing', async () => {
    const routing: RoutingResult = { ...AUTO_ACCEPT, route: 'more_info', reasons: [{ code: 'IMAGE_NO_DEVICE', labelPl: 'x' }], missingInfo: ['nowe zdjęcie urządzenia'] };
    const id = makeCase({ routing });
    const { tools: tl, state } = tools(id);
    const out = (await run(tl.submit_revised_proposal, { decision: 'accept', justificationPl: 'Zdjęcie dostarczone.', citedRuleIds: ['RET-1'] })) as { status: string; route: string; version: number };
    expect(out).toMatchObject({ status: 'accepted', route: 'auto', version: 2 });
    expect(state.acceptedVersion).toBe(2);
    expect(proposalsRepo.latest(t.db, id)!.route).toBe('auto');
    expect((casesRepo.get(t.db, id)!.routingJson as RoutingResult).route).toBe('auto');
  });

  it('human route revision is advisory: stored with route human, case routing unchanged', async () => {
    const routing: RoutingResult = { ...AUTO_ACCEPT, route: 'human', expectedDecision: null, reasons: [{ code: 'LOW_CONFIDENCE', labelPl: 'Niska pewność' }] };
    const id = makeCase({ routing });
    const out = (await run(tools(id).tools.submit_revised_proposal, { decision: 'accept', justificationPl: 'Nowe fakty.', citedRuleIds: ['RET-1'] })) as { status: string; advisory: boolean };
    expect(out).toMatchObject({ status: 'accepted', advisory: true });
    expect(proposalsRepo.latest(t.db, id)!.route).toBe('human');
    expect((casesRepo.get(t.db, id)!.routingJson as RoutingResult).route).toBe('human');
  });

  it('hard-rule reject cannot be turned into accept', async () => {
    const id = makeCase({ hardFail: true, routing: { ...AUTO_ACCEPT, expectedDecision: 'reject' } });
    const out = (await run(tools(id).tools.submit_revised_proposal, { decision: 'accept', justificationPl: 'Proszę.', citedRuleIds: ['RET-1'] })) as { status: string; reasonPl: string };
    expect(out).toMatchObject({ status: 'rejected', reasonPl: S.chatRevision.hardRule });
    expect(proposalsRepo.list(t.db, id)).toHaveLength(1);
  });
});
