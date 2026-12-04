/**
 * Model-layer fakes derived from live captures in test/fixtures/captures/ (root AGENTS.md rule).
 * Captures were recorded on 2026-12-03 with `npm run capture` (ai 7.0.188, @openrouter/ai-sdk-provider 3.1.0).
 *
 * Every helper starts from a captured SDK result and passes it through the same parsing the real
 * client uses (Zod output schemas, `createJevClient` normalisation). Tests may patch single fields
 * to steer a scenario; the shape always comes from the capture.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ImageAnalysis, JevResult, ProposalDraft, Thresholds } from '@/domain/types';
import { imageAnalysisCoreSchema, proposalDraftSchema } from '@/domain/schemas/model-outputs';
import { createJevClient } from '@/server/ai/jev';

const DIR = path.resolve(import.meta.dirname, '..', 'fixtures', 'captures');

export type CaptureName =
  | 'jev-battery-known-issue'
  | 'jev-dropped-phone'
  | 'vision-laptop-1-complaint'
  | 'vision-phone-1-complaint'
  | 'agent-return-changed-mind';

interface Capture {
  model: string;
  result: Record<string, unknown> & { _output?: unknown; answers?: Record<string, unknown>; providerMetadata?: Record<string, unknown> };
}

const cache = new Map<string, Capture>();

export function loadCapture(name: CaptureName): Capture {
  let c = cache.get(name);
  if (!c) {
    c = JSON.parse(fs.readFileSync(path.join(DIR, `${name}.json`), 'utf8')) as Capture;
    cache.set(name, c);
  }
  return structuredClone(c);
}

type Dist = Record<string, number>;
export interface JevPatch {
  knownIssue?: number;
  userCaused?: number;
  rec?: Dist;
  next?: Dist;
  /** OpenRouter per-answer confidence (providerMetadata.openrouter.answers.<id>.confidence). */
  confidence?: Partial<Record<'recommended_decision' | 'next_step', number>>;
}

const best = (d: Dist) => Object.entries(d).sort((a, b) => b[1] - a[1])[0]![0];

/** Captured `experimental_decide` result, optionally patched, normalised by the real Jev client. */
export async function capturedJev(name: Extract<CaptureName, `jev-${string}`>, thresholds: Thresholds, patch: JevPatch = {}): Promise<JevResult> {
  const { model, result } = loadCapture(name);
  const answers = result.answers as Record<string, { probability?: number; choice?: string; probabilities?: Dist }>;
  if (patch.knownIssue !== undefined) answers.known_issue_match!.probability = patch.knownIssue;
  if (patch.userCaused !== undefined) answers.user_caused_damage!.probability = patch.userCaused;
  if (patch.rec) answers.recommended_decision = { ...answers.recommended_decision, choice: best(patch.rec), probabilities: patch.rec };
  if (patch.next) answers.next_step = { ...answers.next_step, choice: best(patch.next), probabilities: patch.next };
  const meta = (result.providerMetadata ?? {}) as { openrouter?: { answers?: Record<string, { confidence?: number }> } };
  for (const [id, conf] of Object.entries(patch.confidence ?? {})) {
    const or = (meta.openrouter ??= {});
    (or.answers ??= {})[id] = { confidence: conf };
  }
  if (patch.rec && !patch.confidence?.recommended_decision && meta.openrouter?.answers?.recommended_decision) {
    // Without an explicit confidence the patched distribution decides (drop the captured one).
    delete meta.openrouter.answers.recommended_decision.confidence;
  }
  if (patch.next && !patch.confidence?.next_step && meta.openrouter?.answers?.next_step) {
    delete meta.openrouter.answers.next_step.confidence;
  }
  const client = createJevClient({
    model: null,
    modelId: model,
    timeoutMs: 1000,
    thresholds: () => thresholds,
    decide: async () => ({ answers, providerMetadata: meta }),
  });
  return client.judge({});
}

/** Captured vision output parsed with the production schema, plus client metadata. */
export function capturedAnalysis(name: Extract<CaptureName, `vision-${string}`>, extra: Partial<ImageAnalysis> = {}): ImageAnalysis {
  const { model, result } = loadCapture(name);
  const core = imageAnalysisCoreSchema.parse(result._output);
  return {
    ...core,
    matchesOrderedProduct: null,
    model,
    promptVariant: name.endsWith('-complaint') ? 'vision-complaint' : 'vision-return',
    sentWidth: 1024,
    sentHeight: 768,
    sentBytes: 50_000,
    latencyMs: 1,
    ...extra,
  } as ImageAnalysis;
}

/** Captured agent draft parsed with the production schema. */
export function capturedDraft(name: Extract<CaptureName, `agent-${string}`> = 'agent-return-changed-mind', extra: Partial<ProposalDraft> = {}): ProposalDraft {
  const { result } = loadCapture(name);
  return { ...(proposalDraftSchema.parse(result._output) as ProposalDraft), ...extra };
}

type StreamPart = { type: string } & Record<string, unknown>;

function streamParts(name: 'chat-text' | 'chat-tool'): StreamPart[] {
  const c = JSON.parse(fs.readFileSync(path.join(DIR, `${name}.json`), 'utf8')) as { streamParts: StreamPart[] };
  return c.streamParts;
}

/**
 * Captured chat text turn (model-level stream parts). With `text`, the captured deltas are
 * replaced by one delta carrying it; stream-start, metadata, ids and the finish part stay captured.
 */
export function capturedTextParts(text?: string): StreamPart[] {
  const parts = streamParts('chat-text');
  if (text === undefined) return parts;
  const firstDelta = parts.findIndex((p) => p.type === 'text-delta');
  return parts.flatMap((p, i) => (p.type !== 'text-delta' ? [p] : i === firstDelta ? [{ ...p, delta: text }] : []));
}

/**
 * Captured forced tool-call turn. With `toolName`/`input`, the call is re-targeted and the partial
 * `tool-input-*` parts (which carry the captured input) are dropped.
 */
export function capturedToolParts(toolName?: string, input?: unknown): StreamPart[] {
  const parts = streamParts('chat-tool');
  if (toolName === undefined) return parts;
  return parts
    .filter((p) => !p.type.startsWith('tool-input-'))
    .map((p) => (p.type === 'tool-call' ? { ...p, toolName, input: JSON.stringify(input) } : p));
}

/** Captured laptop photo turned into an undamaged return photo (the scenario most tests start from). */
export function returnAnalysis(extra: Partial<ImageAnalysis> = {}): ImageAnalysis {
  return capturedAnalysis('vision-laptop-1-complaint', {
    damagePresent: false, damageDescription: '', likelyCause: 'none', signsOfUse: 'none', resaleableAsNew: true, promptVariant: 'vision-return', ...extra,
  });
}

/** Captured Jev answers steered to a certain accept + auto recommendation without a known issue. */
export function autoAcceptJev(thresholds: Thresholds): Promise<JevResult> {
  return capturedJev('jev-battery-known-issue', thresholds, {
    knownIssue: 0.05, rec: { accept: 0.95, reject: 0.03, partial_refund: 0.02 }, next: { auto: 0.95, human: 0.03, ask_info: 0.02 },
  });
}

/** Captured agent draft steered to the given decision citing RET-1. */
export function returnDraft(extra: Partial<ProposalDraft> = {}): ProposalDraft {
  return capturedDraft('agent-return-changed-mind', { decision: 'accept', citedRuleIds: ['RET-1'], missingInfoPl: [], ...extra });
}

// --- Analytics agent captures (T-22), recorded 2026-12-03 with `npm run capture -- analytics` ---

type AnalyticsCaptureName = 'analytics-tool' | 'analytics-text';

function analyticsCapture(name: AnalyticsCaptureName): { streamParts: StreamPart[]; toolResult?: Record<string, unknown> } {
  return JSON.parse(fs.readFileSync(path.join(DIR, `${name}.json`), 'utf8')) as { streamParts: StreamPart[]; toolResult?: Record<string, unknown> };
}

/**
 * Captured `run_sql` tool-call turn. With `input` the call is re-targeted (the partial `tool-input-*`
 * parts, which carry the captured SQL, are dropped); `toolCallId` keeps ids unique across steps.
 */
export function capturedAnalyticsToolParts(input?: { sql: string; purposePl?: string }, toolCallId?: string): StreamPart[] {
  const parts = analyticsCapture('analytics-tool').streamParts;
  if (input === undefined && toolCallId === undefined) return parts;
  return parts
    .filter((p) => input === undefined || !p.type.startsWith('tool-input-'))
    .map((p) =>
      p.type === 'tool-call'
        ? {
            ...p,
            ...(toolCallId ? { toolCallId } : {}),
            ...(input ? { input: JSON.stringify({ purposePl: 'Zapytanie testowe.', ...input }) } : {}),
          }
        : p,
    );
}

/** Captured text turn that follows a tool result; with `text` the captured deltas are replaced by one delta. */
export function capturedAnalyticsTextParts(text?: string): StreamPart[] {
  const parts = analyticsCapture('analytics-text').streamParts;
  if (text === undefined) return parts;
  const firstDelta = parts.findIndex((p) => p.type === 'text-delta');
  return parts.flatMap((p, i) => (p.type !== 'text-delta' ? [p] : i === firstDelta ? [{ ...p, delta: text }] : []));
}

/** The real `RunSqlResult` the executor returned for the captured query (shape reference for tests). */
export function capturedAnalyticsToolResult(): Record<string, unknown> {
  return analyticsCapture('analytics-tool').toolResult!;
}
