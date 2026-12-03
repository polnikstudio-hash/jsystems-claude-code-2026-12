import { getAppDb } from '../../db';
import { getEnv } from '../../env';
import { getPolicies, getProductCards, getThresholds } from '../../startup';
import { createModels } from '../models';
import type { ChatDeps } from './types';

/** Real chat dependencies (OpenRouter agent model), built per request from the cached env and startup state. */
export function getChatDeps(): ChatDeps {
  const env = getEnv();
  return {
    db: getAppDb(),
    model: createModels(env).agent,
    modelId: env.AGENT_MODEL,
    reasoningEffort: env.CHAT_REASONING_EFFORT,
    cards: getProductCards(),
    policies: getPolicies(),
    thresholds: getThresholds(),
  };
}
