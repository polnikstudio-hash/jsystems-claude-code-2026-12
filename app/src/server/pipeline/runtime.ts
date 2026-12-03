import { createJevClient } from '../ai/jev';
import { createModels } from '../ai/models';
import { createProposalClient } from '../ai/proposal';
import { createVisionClient } from '../ai/vision';
import { getAppDb } from '../db';
import { getEnv } from '../env';
import { getPolicies, getProductCards, getThresholds } from '../startup';
import type { PipelineDeps } from '.';

type Clients = Pick<PipelineDeps, 'vision' | 'jev' | 'proposal'>;
const KEY = Symbol.for('service-copilot.clients');

/** Real OpenRouter clients, created once per server process. */
function clients(): Clients {
  const g = globalThis as unknown as Record<symbol, Clients | undefined>;
  if (!g[KEY]) {
    const env = getEnv();
    const m = createModels(env);
    g[KEY] = {
      vision: createVisionClient({ model: m.vision, modelId: env.VISION_MODEL, timeoutMs: env.MODEL_TIMEOUT_MS }),
      jev: createJevClient({ model: m.jev, modelId: env.JEV_MODEL, timeoutMs: env.JEV_TIMEOUT_MS, thresholds: getThresholds }),
      proposal: createProposalClient({
        model: m.agent,
        modelId: env.AGENT_MODEL,
        timeoutMs: env.MODEL_TIMEOUT_MS,
        reasoningEffort: env.AGENT_REASONING_EFFORT,
        policies: getPolicies,
      }),
    };
  }
  return g[KEY]!;
}

export function getPipelineDeps(): PipelineDeps {
  const env = getEnv();
  return {
    db: getAppDb(),
    uploadsDir: env.UPLOADS_DIR,
    businessDate: env.BUSINESS_DATE,
    ...clients(),
    cards: getProductCards(),
    policies: getPolicies(),
    thresholds: getThresholds(),
  };
}
