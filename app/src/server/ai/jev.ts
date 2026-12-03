import { experimental_decide } from 'ai';
import { normaliseAnswers, type RawAnswer } from '@/domain/routing/jev';
import type { JevResult, Thresholds } from '@/domain/types';
import { readPrompt } from './prompts';

/** The decide function, injectable for tests (fake built from a capture). */
export type DecideFn = (args: {
  model: unknown;
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
  maxRetries: number;
  abortSignal: AbortSignal;
}) => Promise<{ answers: Record<string, unknown>; providerMetadata?: Record<string, unknown> }>;

export interface JevClient {
  judge(state: Record<string, unknown>): Promise<JevResult>;
}

export function jevQuestions(): Record<string, unknown> {
  return JSON.parse(readPrompt('jev-questions.json')) as Record<string, unknown>;
}

/** Maps SDK answers ({probability} / {choice, probabilities}) to RawAnswer. */
export function toRawAnswers(answers: Record<string, unknown>, questions: Record<string, unknown>): Record<string, RawAnswer> {
  const out: Record<string, RawAnswer> = {};
  for (const [id, a] of Object.entries(answers)) {
    const q = questions[id] as { type?: string } | undefined;
    const ans = a as { probability?: number; choice?: string; probabilities?: Record<string, number> };
    if (q?.type === 'boolean') out[id] = { type: 'boolean', probability: ans.probability as number };
    else out[id] = { type: 'choice', choice: ans.choice, probabilities: ans.probabilities };
  }
  return out;
}

function providerInfo(meta: Record<string, unknown> | undefined) {
  const or = (meta?.openrouter ?? {}) as { answers?: Record<string, { confidence?: number }>; usage?: { cost?: number } };
  const confidence: Record<string, number> = {};
  for (const [id, v] of Object.entries(or.answers ?? {})) if (typeof v?.confidence === 'number') confidence[id] = v.confidence;
  return { confidence, cost: typeof or.usage?.cost === 'number' ? or.usage.cost : null };
}

/**
 * Jev client (ADR-001 §3.7): own loop of 2 attempts, each with maxRetries 0 and its own timeout.
 * Never throws: after two failed attempts it returns `{status: 'unavailable'}` (AC-28).
 */
export function createJevClient(opts: {
  model: unknown;
  modelId: string;
  timeoutMs: number;
  thresholds: () => Thresholds;
  decide?: DecideFn;
}): JevClient {
  const decide = opts.decide ?? (experimental_decide as unknown as DecideFn);
  return {
    async judge(state) {
      const questions = jevQuestions();
      const errors: string[] = [];
      const started = Date.now();
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const result = await decide({
            model: opts.model,
            state,
            questions,
            maxRetries: 0,
            abortSignal: AbortSignal.timeout(opts.timeoutMs),
          });
          const info = providerInfo(result.providerMetadata);
          const judgments = normaliseAnswers(toRawAnswers(result.answers, questions), opts.thresholds(), info.confidence);
          return { status: 'ok', model: opts.modelId, judgments, cost: info.cost, latencyMs: Date.now() - started, attempts: attempt };
        } catch (e) {
          errors.push(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
        }
      }
      return { status: 'unavailable', model: opts.modelId, errors, latencyMs: Date.now() - started, attempts: 2 };
    },
  };
}
