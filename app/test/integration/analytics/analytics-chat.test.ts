/**
 * Analytics agent, endpoints and persistence (ADR-005 3.1, 3.4, 5; PRD AC-57, AC-58, AC-63, AC-64).
 *
 * The language model is a `MockLanguageModelV4` replaying stream parts captured live on 2026-12-03
 * (`npm run capture -- analytics`, see test/helpers/captures.ts). The real executor child process,
 * a copy of the sample DB, the real guard, audit log and all domain code are used as is.
 */
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyticsMessagesRepo, analyticsSessionsRepo, sqlAuditRepo } from '@/server/db';
import { closeAnalyticsExecutors } from '@/server/db/analytics-executor';
import { handleAnalyticsChat, handleCreateSession, handleGetSession } from '@/server/ai/analytics/handler';
import type { AnalyticsDeps } from '@/server/ai/analytics/types';
import { S } from '@/ui/strings.pl';
import { createTestDb, disposeTestDb, type TestDb } from '../../helpers/db';
import { capturedAnalyticsTextParts, capturedAnalyticsToolParts, capturedAnalyticsToolResult } from '../../helpers/captures';

type Part = LanguageModelV4StreamPart;
let t: TestDb;

const toolStream = (sql: string, id: string) => ({ stream: simulateReadableStream({ chunks: capturedAnalyticsToolParts({ sql }, id) as unknown as Part[] }) });
const textStream = (text: string) => ({ stream: simulateReadableStream({ chunks: capturedAnalyticsTextParts(text) as unknown as Part[] }) });

const CLEAR_SQL = "SELECT COUNT(*) AS liczba_reklamacji FROM all_complaints WHERE type = 'complaint' AND created_at >= '2025-01-01' AND created_at < '2026-01-01'";
const BAD_SQL = 'SELECT x FROM table_that_does_not_exist';

function deps(model: MockLanguageModelV4): AnalyticsDeps {
  return { db: t.db, model, modelId: 'fake-agent', reasoningEffort: 'low', businessDate: '2026-07-01', dbPath: t.path };
}

const userMsg = (text: string, id = 'client-1') => ({ id, role: 'user', parts: [{ type: 'text', text }] });
const post = (sessionId: unknown, message: unknown) =>
  new Request('http://localhost/api/analytics/chat', { method: 'POST', body: JSON.stringify({ sessionId, message }), headers: { 'content-type': 'application/json' } });

interface StoredPart {
  type: string;
  text?: string;
  id?: string;
  data?: Record<string, unknown>;
  state?: string;
  output?: Record<string, unknown>;
}
const storedParts = (sessionId: string): { role: string; parts: StoredPart[] }[] =>
  analyticsMessagesRepo.list(t.db, sessionId).map((m) => ({ role: m.role, parts: (m.uiMessage as { parts: StoredPart[] }).parts }));

async function chat(model: MockLanguageModelV4, sessionId: string, text: string) {
  const res = await handleAnalyticsChat(post(sessionId, userMsg(text)), deps(model));
  expect(res.status).toBe(200);
  return res.text();
}

beforeEach(() => {
  t = createTestDb();
});
afterEach(async () => {
  await closeAnalyticsExecutors();
  disposeTestDb(t);
});
afterAll(() => closeAnalyticsExecutors());

describe('capture shape (the fakes come from a real model turn)', () => {
  it('the captured tool call is run_sql with sql and purposePl, and the captured result is a RunSqlResult', () => {
    const call = capturedAnalyticsToolParts().find((p) => p.type === 'tool-call') as unknown as { toolName: string; input: string };
    expect(call.toolName).toBe('run_sql');
    expect(Object.keys(JSON.parse(call.input) as object).sort()).toEqual(['purposePl', 'sql']);
    expect(Object.keys(capturedAnalyticsToolResult()).sort()).toEqual(['columns', 'rowCount', 'rows', 'sqlExecuted', 'status', 'truncated']);
  });
});

describe('POST /api/analytics/sessions and GET /api/analytics/sessions/{id}', () => {
  it('creates distinct sessions that the chat accepts', async () => {
    const a = (await (await handleCreateSession(deps(new MockLanguageModelV4()))).json()) as { sessionId: string };
    const b = (await (await handleCreateSession(deps(new MockLanguageModelV4()))).json()) as { sessionId: string };
    expect(a.sessionId).not.toBe(b.sessionId);
    expect(analyticsSessionsRepo.exists(t.db, a.sessionId)).toBe(true);
    const model = new MockLanguageModelV4({ doStream: async () => textStream('ok') });
    expect(await chat(model, a.sessionId, 'Cześć')).toContain('ok');
  });

  it('GET is 404 for an unknown session and returns stored messages in order otherwise', async () => {
    const r404 = handleGetSession('nope', deps(new MockLanguageModelV4()));
    expect(r404.status).toBe(404);
    expect(((await r404.json()) as { messagePl: string }).messagePl).toBe(S.analytics.sessionNotFound);

    const sessionId = analyticsSessionsRepo.create(t.db);
    const empty = handleGetSession(sessionId, deps(new MockLanguageModelV4()));
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ sessionId, messages: [] });

    await chat(new MockLanguageModelV4({ doStream: async () => textStream('Odpowiedź.') }), sessionId, 'Pytanie');
    const body = (await handleGetSession(sessionId, deps(new MockLanguageModelV4())).json()) as { messages: { seq: number; role: string; uiMessage: { parts: StoredPart[] } }[] };
    expect(body.messages.map((m) => [m.seq, m.role])).toEqual([[1, 'user'], [2, 'assistant']]);
    expect(body.messages[1].uiMessage.parts.some((p) => p.type === 'text' && p.text === 'Odpowiedź.')).toBe(true);
  });
});

describe('POST /api/analytics/chat — status codes', () => {
  const model = () => new MockLanguageModelV4({ doStream: async () => textStream('ok') });

  it('404 for an unknown session', async () => {
    const r = await handleAnalyticsChat(post('00000000-0000-0000-0000-000000000000', userMsg('Cześć')), deps(model()));
    expect(r.status).toBe(404);
    expect(((await r.json()) as { messagePl: string }).messagePl).toBe(S.analytics.sessionNotFound);
  });

  it.each([
    ['empty text', userMsg('')],
    ['whitespace text', userMsg('  \n ')],
    ['text over 2000 characters', userMsg('x'.repeat(2001))],
    ['assistant role', { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'hi' }] }],
    ['no text parts', { id: 'a', role: 'user', parts: [] }],
    ['missing message', undefined],
  ])('400 for %s and nothing is persisted', async (_n, message) => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const r = await handleAnalyticsChat(post(sessionId, message), deps(model()));
    expect(r.status).toBe(400);
    expect(analyticsMessagesRepo.list(t.db, sessionId)).toHaveLength(0);
  });

  it('400 for a missing session id and for an unparsable body', async () => {
    expect((await handleAnalyticsChat(post(undefined, userMsg('Cześć')), deps(model()))).status).toBe(400);
    expect((await handleAnalyticsChat(new Request('http://localhost/x', { method: 'POST', body: 'not json' }), deps(model()))).status).toBe(400);
  });

  it('accepts exactly 2000 characters', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const r = await handleAnalyticsChat(post(sessionId, userMsg('x'.repeat(2000))), deps(model()));
    expect(r.status).toBe(200);
    await r.text();
  });
});

describe('clear question (AC-57)', () => {
  it('runs the tool once, streams a data-sql-result part with the table payload and persists the turn', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const model = new MockLanguageModelV4({ doStream: [toolStream(CLEAR_SQL, 'call-1'), textStream('W okresie 2025-01-01 do 2025-12-31 złożono 121 reklamacji.')] });
    const body = await chat(model, sessionId, 'Ile reklamacji złożono w 2025 roku?');

    expect(body).toContain('"type":"data-sql-result"');
    const msgs = storedParts(sessionId);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant']);
    const dataPart = msgs[1].parts.find((p) => p.type === 'data-sql-result')!;
    const expected = capturedAnalyticsToolResult() as { columns: string[]; rows: unknown[][] };
    expect(dataPart.data).toMatchObject({ status: 'ok', columns: expected.columns, rows: expected.rows, rowCount: 1, truncated: false });
    expect(dataPart.data!.sqlExecuted).toBe(`SELECT * FROM (${CLEAR_SQL}) LIMIT 201`);
    expect(msgs[1].parts.some((p) => p.type === 'text' && p.text?.includes('121'))).toBe(true);
    expect(msgs[1].parts.some((p) => p.type === 'data-clarification')).toBe(false);

    const audit = sqlAuditRepo.listBySession(t.db, sessionId);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ status: 'ok', rowCount: 1, userQuestion: 'Ile reklamacji złożono w 2025 roku?', sqlSubmitted: CLEAR_SQL });
    expect(model.doStreamCalls).toHaveLength(2);
  });

  it('sends the schema, the business date and the run_sql tool to the model', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const model = new MockLanguageModelV4({ doStream: async () => textStream('ok') });
    await chat(model, sessionId, 'Cześć');
    const call = model.doStreamCalls[0];
    const system = call.prompt.find((m) => m.role === 'system')!.content as string;
    expect(system).toContain('2026-07-01');
    for (const name of ['products', 'customers', 'orders', 'order_items', 'all_complaints', 'cases']) expect(system).toContain(name);
    expect(system).toContain('battery issue');
    expect(system).toContain('partial refund');
    expect(system).toContain('partial_refund');
    expect(call.tools?.map((x) => x.name)).toEqual(['run_sql']);
    expect(call.providerOptions).toEqual({ openrouter: { reasoning: { effort: 'low' } } });
  });

  it('a model error ends the stream with an error chunk and keeps the user message', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error('provider down');
      },
    });
    const body = await chat(model, sessionId, 'Hej');
    expect(body).toContain('"type":"error"');
    expect(body).not.toContain('provider down');
    expect(analyticsMessagesRepo.list(t.db, sessionId).map((m) => m.role)).toEqual(['user']);
  });

  it('a retry after a failed turn does not duplicate the user message', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    analyticsMessagesRepo.append(t.db, sessionId, { role: 'user', uiMessage: { id: 'srv-1', role: 'user', parts: [{ type: 'text', text: 'Powtórz' }] } });
    await chat(new MockLanguageModelV4({ doStream: async () => textStream('ok') }), sessionId, 'Powtórz');
    expect(analyticsMessagesRepo.list(t.db, sessionId).map((m) => m.role)).toEqual(['user', 'assistant']);
  });
});

describe('ambiguous period (AC-58)', () => {
  it('refuses to execute, counts no failure and marks the clarifying answer; the next turn runs the query', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const first = new MockLanguageModelV4({
      doStream: [toolStream(CLEAR_SQL, 'call-a'), textStream('Jaki zakres dat Cię interesuje?')],
    });
    await chat(first, sessionId, 'Ile reklamacji ostatnio?');

    // The model's second step saw CLARIFICATION_REQUIRED as the tool result.
    expect(JSON.stringify(first.doStreamCalls[1].prompt)).toContain('CLARIFICATION_REQUIRED');
    expect(sqlAuditRepo.listBySession(t.db, sessionId)).toHaveLength(0);
    const afterFirst = storedParts(sessionId);
    expect(afterFirst[1].parts.some((p) => p.type === 'data-clarification')).toBe(true);
    expect(afterFirst[1].parts.some((p) => p.type === 'data-sql-result')).toBe(false);

    const second = new MockLanguageModelV4({
      doStream: [toolStream(CLEAR_SQL, 'call-b'), textStream('W okresie 2025 złożono 121 reklamacji.')],
    });
    // The answer to the clarification even repeats the ambiguous word: the previous message was a clarification.
    await chat(second, sessionId, 'Ostatnio, czyli od 2025-01-01 do 2025-12-31');
    const audit = sqlAuditRepo.listBySession(t.db, sessionId);
    expect(audit.map((a) => a.status)).toEqual(['ok']);
    const afterSecond = storedParts(sessionId);
    expect(afterSecond.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(afterSecond[3].parts.some((p) => p.type === 'data-sql-result')).toBe(true);
    expect(afterSecond[3].parts.some((p) => p.type === 'data-clarification')).toBe(false);
  });

  it('marks the answer as a clarification when the model asks directly without calling the tool', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    await chat(new MockLanguageModelV4({ doStream: async () => textStream('Jaki zakres dat Cię interesuje?') }), sessionId, 'Ile reklamacji niedawno?');
    expect(storedParts(sessionId)[1].parts.some((p) => p.type === 'data-clarification')).toBe(true);

    const second = new MockLanguageModelV4({ doStream: [toolStream(CLEAR_SQL, 'call-c'), textStream('121')] });
    await chat(second, sessionId, 'Niedawno, czyli w 2025 roku');
    expect(sqlAuditRepo.listBySession(t.db, sessionId).map((a) => a.status)).toEqual(['ok']);
  });

  it('does not refuse an unambiguous question', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const model = new MockLanguageModelV4({ doStream: [toolStream(CLEAR_SQL, 'c'), textStream('121')] });
    await chat(model, sessionId, 'Ile reklamacji w ostatnim kwartale 2025?');
    expect(sqlAuditRepo.listBySession(t.db, sessionId).map((a) => a.status)).toEqual(['ok']);
  });
});

describe('retry budget (AC-63, AC-64)', () => {
  it('the third failing query returns RETRY_LIMIT, stops the turn, writes the audit row and appends the fixed text', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const model = new MockLanguageModelV4({
      doStream: [toolStream(BAD_SQL, 'f1'), toolStream(BAD_SQL, 'f2'), toolStream(BAD_SQL, 'f3'), textStream('Nie powinno się pojawić.')],
    });
    const body = await chat(model, sessionId, 'Ile reklamacji złożono w 2025 roku?');

    expect(model.doStreamCalls).toHaveLength(3); // the stop condition ended the turn
    expect(body).not.toContain('Nie powinno się pojawić');
    const audit = sqlAuditRepo.listBySession(t.db, sessionId);
    expect(audit.map((a) => a.status)).toEqual(['error', 'error', 'retry_limit']); // one row per call (TAC-005-02)
    expect(audit[2].errorText).toContain('table_that_does_not_exist');

    const assistant = storedParts(sessionId)[1];
    const toolParts = assistant.parts.filter((p) => p.type === 'tool-run_sql');
    expect(toolParts.map((p) => p.output?.status)).toEqual(['error', 'error', 'retry_limit']);
    expect(toolParts[2].output?.code).toBe('RETRY_LIMIT');
    const texts = assistant.parts.filter((p) => p.type === 'text').map((p) => p.text ?? '');
    const last = texts.at(-1)!;
    expect(last.startsWith('Nie udało się odpowiedzieć na to pytanie.')).toBe(true);
    expect(last).toContain('table_that_does_not_exist');
    expect(assistant.parts.some((p) => p.type === 'data-sql-result')).toBe(false);
    expect(body).toContain('Nie udało się odpowiedzieć na to pytanie.');
  });

  it('two failures followed by a corrected query answer normally (no retry-limit text)', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const model = new MockLanguageModelV4({
      doStream: [toolStream(BAD_SQL, 'g1'), toolStream('SELECT 1; DROP TABLE cases', 'g2'), toolStream(CLEAR_SQL, 'g3'), textStream('Złożono 121 reklamacji w 2025.')],
    });
    await chat(model, sessionId, 'Ile reklamacji złożono w 2025 roku?');
    expect(sqlAuditRepo.listBySession(t.db, sessionId).map((a) => a.status)).toEqual(['error', 'rejected', 'ok']);
    const parts = storedParts(sessionId)[1].parts;
    expect(parts.some((p) => p.type === 'data-sql-result')).toBe(true);
    expect(parts.filter((p) => p.type === 'text').some((p) => p.text?.startsWith('Nie udało się'))).toBe(false);
  });

  it('the failure counter is per user turn', async () => {
    const sessionId = analyticsSessionsRepo.create(t.db);
    const two = (a: string, b: string) => new MockLanguageModelV4({ doStream: [toolStream(BAD_SQL, a), toolStream(BAD_SQL, b), textStream('Nie wiem.')] });
    await chat(two('h1', 'h2'), sessionId, 'Pierwsze pytanie o 2025');
    await chat(two('h3', 'h4'), sessionId, 'Drugie pytanie o 2025');
    expect(sqlAuditRepo.listBySession(t.db, sessionId).map((a) => a.status)).toEqual(['error', 'error', 'error', 'error']);
  });
});
