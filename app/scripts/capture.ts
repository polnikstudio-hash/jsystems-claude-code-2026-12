/**
 * Records a real model response for test fakes (root AGENTS.md: mocks come from fresh captures).
 *
 *   npm run capture -- vision <image-file> <return|complaint> <reasonCategory> [orderedName]
 *   npm run capture -- jev <scenario>        (scenario from JEV_SCENARIOS below)
 *   npm run capture -- agent <scenario>      (scenario from AGENT_SCENARIOS below)
 *   npm run capture -- analytics [question]  (analytics-tool.json + analytics-text.json)
 *
 * Loads app/.env through Node without printing it. The saved file holds no credentials:
 * only the request summary, model ids, library versions and the verbatim SDK result.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { experimental_decide, generateText, Output, streamText, tool, wrapLanguageModel } from 'ai';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { createChatTools } from '@/server/tools';
import { createDb } from '@/server/db';
import { runSql } from '@/server/db/analytics-executor/run-sql';
import { buildAnalyticsSystem } from '@/server/ai/analytics/prompt';
import { RUN_SQL_DESCRIPTION, runSqlInputSchema } from '@/server/ai/analytics/tools';
import { imageAnalysisCoreSchema, proposalDraftSchema } from '@/domain/schemas/model-outputs';
import { getEnv } from '@/server/env';
import { makeModelCopy } from '@/server/images';
import { createModels, reasoningOptions } from '@/server/ai/models';
import { visionPrompt } from '@/server/ai/vision';
import { jevQuestions } from '@/server/ai/jev';
import { proposalPrompt } from '@/server/ai/proposal';
import { getPolicies, initServer } from '@/server/startup';
import type { CaseContext } from '@/server/ai/facts';
import type { ReasonCategory } from '@/domain/types';

const JEV_SCENARIOS: Record<string, Record<string, unknown>> = {
  'battery-known-issue': {
    case_type: 'complaint',
    reason_category: 'battery issue',
    product: 'Nexon X15',
    description: 'Bateria trzyma 40 minut, wcześniej 6 godzin. Laptop nie był upuszczony.',
    known_issue_on_card: 'Battery degradation in units from 2025-10 batch; replacement under warranty.',
    image: { deviceVisible: true, physicalDamage: 'none', liquidDamageSigns: 'none' },
    rules_expected_decision: 'ACCEPT',
  },
  'dropped-phone': {
    case_type: 'complaint',
    reason_category: 'screen defect',
    product: 'Pixelon P9 Pro',
    description: 'Ekran pękł po upadku z biurka, teraz nie reaguje na dotyk.',
    known_issue_on_card: null,
    image: { deviceVisible: true, physicalDamage: 'severe', liquidDamageSigns: 'none' },
    rules_expected_decision: null,
  },
};

const AGENT_SCENARIOS: Record<string, Partial<CaseContext>> = {
  'return-changed-mind': {
    caseInput: {
      type: 'return', category: 'laptop', model: 'Nexon X15', reasonCategory: 'changed mind',
      orderId: null, selectedProductId: null, purchaseDate: '2026-06-20', description: 'Klient zmienił zdanie, sprzęt nieużywany.',
    } as CaseContext['caseInput'],
  },
};

function versionOf(pkg: string): string {
  const file = path.resolve('node_modules', pkg, 'package.json');
  return (JSON.parse(fs.readFileSync(file, 'utf8')) as { version: string }).version;
}

function save(name: string, data: Record<string, unknown>) {
  const dir = path.resolve('test/fixtures/captures');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.json`);
  const body = {
    capturedAt: new Date().toISOString(),
    aiSdkVersion: versionOf('ai'),
    providerVersion: versionOf('@openrouter/ai-sdk-provider'),
    ...data,
  };
  fs.writeFileSync(file, JSON.stringify(body, (_k, v) => (Buffer.isBuffer(v) ? `<buffer ${v.length} bytes>` : v), 2) + '\n');
  console.log(`saved ${path.relative(process.cwd(), file)}`);
}

/** Drops request bodies (they may hold the base64 image) and any auth-like header. */
function sdkResult(r: { response?: unknown; request?: unknown } & Record<string, unknown>) {
  const rest: Record<string, unknown> = { ...r };
  const response = rest.response;
  delete rest.request;
  delete rest.response;
  delete rest.steps;
  const resp = (response ?? {}) as { id?: string; modelId?: string; timestamp?: unknown; headers?: Record<string, string> };
  const headers = Object.fromEntries(Object.entries(resp.headers ?? {}).filter(([k]) => !/auth|cookie|key|token/i.test(k)));
  return { ...rest, response: { id: resp.id, modelId: resp.modelId, timestamp: resp.timestamp, headers } };
}

async function main() {
  try {
    process.loadEnvFile('.env');
  } catch {
    console.error('app/.env not found: copy it from the main checkout first.');
    process.exit(1);
  }
  const env = getEnv();
  initServer();
  const models = createModels(env);
  const [step, ...args] = process.argv.slice(2);

  if (step === 'vision') {
    const [imageFile, type, reasonCategory, orderedName] = args;
    if (!imageFile || (type !== 'return' && type !== 'complaint') || !reasonCategory) throw new Error('usage: vision <image-file> <return|complaint> <reasonCategory> [orderedName]');
    const category = /phone/i.test(imageFile) ? 'smartphone' : 'laptop';
    const image = await makeModelCopy(fs.readFileSync(path.resolve(imageFile)));
    const caseInput = { type, category, model: orderedName ?? 'unknown', reasonCategory: reasonCategory as ReasonCategory } as const;
    const req = { image, caseInput, orderedProduct: orderedName ? { name: orderedName, category } : null };
    const { variant, system } = visionPrompt(req);
    const started = Date.now();
    const r = await generateText({
      model: models.vision,
      output: Output.object({ schema: imageAnalysisCoreSchema }),
      temperature: 0,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Analyse this photo and return the structured result.' }, { type: 'file', data: image.data, mediaType: image.mediaType }] }],
    });
    save(`vision-${path.parse(imageFile).name}-${type}`, {
      model: env.VISION_MODEL,
      requestSummary: { promptVariant: variant, image: path.basename(imageFile), sent: { width: image.width, height: image.height, bytes: image.bytes }, caseInput },
      latencyMs: Date.now() - started,
      result: sdkResult(r as never),
    });
  } else if (step === 'jev') {
    const state = JEV_SCENARIOS[args[0] ?? ''];
    if (!state) throw new Error(`unknown jev scenario; known: ${Object.keys(JEV_SCENARIOS).join(', ')}`);
    const questions = jevQuestions();
    const started = Date.now();
    const r = await experimental_decide({ model: models.jev, state, questions, maxRetries: 0 } as never);
    save(`jev-${args[0]}`, { model: env.JEV_MODEL, requestSummary: { state, questions: Object.keys(questions) }, latencyMs: Date.now() - started, result: sdkResult(r as never) });
  } else if (step === 'agent') {
    const partial = AGENT_SCENARIOS[args[0] ?? ''];
    if (!partial) throw new Error(`unknown agent scenario; known: ${Object.keys(AGENT_SCENARIOS).join(', ')}`);
    const ctx = {
      snapshot: null, productName: null, cardEntry: null, image: null, jev: null, routing: null,
      rules: { results: [], expectedByRules: null, purchaseDate: '2026-06-20', purchaseDateVerified: false, daysSincePurchase: 11, monthsSincePurchase: { months: 0, extraDays: 11 }, applicableEntry: null },
      businessDate: env.BUSINESS_DATE,
      ...partial,
    } as CaseContext;
    const { variant, system, user } = proposalPrompt(ctx, getPolicies());
    const started = Date.now();
    const r = await generateText({
      model: models.agent,
      output: Output.object({ schema: proposalDraftSchema }),
      providerOptions: reasoningOptions(env.AGENT_REASONING_EFFORT),
      system,
      prompt: user,
    });
    save(`agent-${args[0]}`, { model: env.AGENT_MODEL, requestSummary: { promptVariant: variant, scenario: args[0] }, latencyMs: Date.now() - started, result: sdkResult(r as never) });
  } else if (step === 'chat') {
    // Model-level stream parts (LanguageModelV4StreamPart) for MockLanguageModelV4 fakes in chat tests.
    const scenario = args[0];
    if (scenario !== 'text' && scenario !== 'tool') throw new Error('usage: chat <text|tool>');
    const recorded: unknown[] = [];
    const model = wrapLanguageModel({
      model: models.agent,
      middleware: {
        wrapStream: async ({ doStream }) => {
          const { stream, ...rest } = await doStream();
          const tap = new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
            transform(chunk, controller) {
              recorded.push(chunk);
              controller.enqueue(chunk);
            },
          });
          return { stream: stream.pipeThrough(tap), ...rest };
        },
      },
    });
    const full = createChatTools({} as never, 0, { acceptedVersion: null });
    // Same names, descriptions and input schemas as production; no execute, so the turn stops at the call.
    const tools = Object.fromEntries(
      Object.entries(full).map(([name, t]) => [name, tool({ description: t.description, inputSchema: t.inputSchema as never })]),
    );
    const system =
      'You are the service copilot chat agent for a return case: return, changed mind, Nexon X15 laptop, order 4903, ' +
      '14 days since purchase, rule RET-1 (14-day return window) passes, current proposal: accept (route auto). Reply in Polish.';
    const prompt =
      scenario === 'text'
        ? 'Na jakiej podstawie proponujesz akceptację?'
        : 'Doprecyzuj uzasadnienie (decyzja bez zmian, akceptacja) i zapisz zaktualizowaną propozycję, cytując RET-1.';
    const started = Date.now();
    const r = streamText({
      model,
      system,
      prompt,
      tools,
      toolChoice: scenario === 'tool' ? { type: 'tool', toolName: 'submit_revised_proposal' } : 'none',
      providerOptions: reasoningOptions(env.CHAT_REASONING_EFFORT),
    });
    await r.consumeStream();
    const parts = recorded.filter((p) => (p as { type: string }).type !== 'raw');
    save(`chat-${scenario}`, {
      model: env.AGENT_MODEL,
      requestSummary: { scenario, prompt, toolChoice: scenario === 'tool' ? 'submit_revised_proposal' : 'none' },
      latencyMs: Date.now() - started,
      streamParts: parts,
    });
  } else if (step === 'analytics') {
    // Analytics agent (T-22): the tool-call turn for a clear question, then the text turn after the real
    // tool result. The query runs through the real runSql on a throw-away copy of the test template DB
    // (never data/lab.db): `npm test` once to build test/.tmp/template.db.
    const question = args[0] ?? 'Ile reklamacji złożono w 2025 roku?';
    const template = path.resolve('test/.tmp/template.db');
    if (!fs.existsSync(template)) throw new Error('test/.tmp/template.db missing: run `npm test` once first.');
    const copy = path.join(os.tmpdir(), `analytics-capture-${process.pid}.db`);
    fs.copyFileSync(template, copy);
    const db = createDb(copy);

    const record = (recorded: unknown[]) =>
      wrapLanguageModel({
        model: models.agent,
        middleware: {
          wrapStream: async ({ doStream }) => {
            const { stream, ...rest } = await doStream();
            const tap = new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
              transform(chunk, controller) {
                recorded.push(chunk);
                controller.enqueue(chunk);
              },
            });
            return { stream: stream.pipeThrough(tap), ...rest };
          },
        },
      });
    const strip = (parts: unknown[]) => parts.filter((p) => (p as { type: string }).type !== 'raw');
    // Same name, description and input schema as production; no execute, so the turn stops at the call.
    const tools = { run_sql: tool({ description: RUN_SQL_DESCRIPTION, inputSchema: runSqlInputSchema }) };
    const system = buildAnalyticsSystem(env.BUSINESS_DATE);
    const providerOptions = reasoningOptions(env.CHAT_REASONING_EFFORT);

    try {
      const toolParts: unknown[] = [];
      const t0 = Date.now();
      await streamText({ model: record(toolParts), system, prompt: question, tools, providerOptions }).consumeStream();
      const callPart = toolParts.find((p) => (p as { type: string }).type === 'tool-call') as { toolCallId: string; toolName: string; input: string } | undefined;
      if (!callPart) throw new Error('model did not call run_sql for a clear question');
      const input = JSON.parse(callPart.input) as { sql: string };
      const toolResult = await runSql({ sessionId: 'capture', userQuestion: question, sql: input.sql }, { db, dbPath: copy });
      save('analytics-tool', {
        model: env.AGENT_MODEL,
        requestSummary: { question, businessDate: env.BUSINESS_DATE, toolChoice: 'auto' },
        latencyMs: Date.now() - t0,
        streamParts: strip(toolParts),
        toolResult,
      });

      const textParts: unknown[] = [];
      const t1 = Date.now();
      await streamText({
        model: record(textParts),
        system,
        messages: [
          { role: 'user', content: question },
          { role: 'assistant', content: [{ type: 'tool-call', toolCallId: callPart.toolCallId, toolName: callPart.toolName, input }] },
          { role: 'tool', content: [{ type: 'tool-result', toolCallId: callPart.toolCallId, toolName: callPart.toolName, output: { type: 'json', value: toolResult as never } }] },
        ],
        tools,
        toolChoice: 'none',
        providerOptions,
      }).consumeStream();
      save('analytics-text', {
        model: env.AGENT_MODEL,
        requestSummary: { question, afterToolResult: { status: toolResult.status, rowCount: toolResult.rowCount, truncated: toolResult.truncated } },
        latencyMs: Date.now() - t1,
        streamParts: strip(textParts),
      });
    } finally {
      db.close();
      for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${copy}${suffix}`, { force: true });
    }
  } else {
    throw new Error('usage: capture <vision|jev|agent|chat|analytics> ...');
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  process.exit(1);
});
