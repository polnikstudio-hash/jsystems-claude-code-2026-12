import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import type { AppEnv } from '../env';
import { getEnv } from '../env';

export class ModelTimeoutError extends Error {
  constructor(step: string) {
    super(`Model call timed out (${step})`);
  }
}

export class ModelOutputError extends Error {}

export function isAbortError(e: unknown): boolean {
  const name = (e as { name?: string })?.name ?? '';
  return name === 'AbortError' || name === 'TimeoutError' || /aborted|timed? ?out/i.test(String((e as Error)?.message ?? ''));
}

/** All models come from one OpenRouter instance (ADR-000 D-07). */
export function createModels(env: AppEnv = getEnv()) {
  const openrouter = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY });
  return {
    env,
    vision: openrouter.chat(env.VISION_MODEL),
    agent: openrouter.chat(env.AGENT_MODEL),
    jev: openrouter.evaluationModel(env.JEV_MODEL),
  };
}

export type Models = ReturnType<typeof createModels>;

/** Provider options for reasoning effort (OpenRouter `reasoning.effort`). */
export function reasoningOptions(effort: string) {
  return { openrouter: { reasoning: { effort } } };
}
