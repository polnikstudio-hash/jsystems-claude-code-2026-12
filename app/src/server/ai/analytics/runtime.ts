import { getAppDb } from '../../db';
import { getEnv } from '../../env';
import { createModels } from '../models';
import type { AnalyticsDeps } from './types';

/** Real analytics dependencies (OpenRouter agent model), built per request from the cached env. */
export function getAnalyticsDeps(): AnalyticsDeps {
  const env = getEnv();
  return {
    db: getAppDb(),
    model: createModels(env).agent,
    modelId: env.AGENT_MODEL,
    reasoningEffort: env.CHAT_REASONING_EFFORT,
    businessDate: env.BUSINESS_DATE,
  };
}
