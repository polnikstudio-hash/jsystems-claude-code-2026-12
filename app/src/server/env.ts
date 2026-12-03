import path from 'node:path';
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
const effort = z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']);

export const envSchema = z.object({
  OPENROUTER_API_KEY: z
    .string({ error: 'OPENROUTER_API_KEY is required (set it in app/.env)' })
    .min(1, 'OPENROUTER_API_KEY is required (set it in app/.env)'),
  LLM_MODEL: z.string().min(1).default('openai/gpt-6-luna'),
  VISION_MODEL: z.string().min(1).optional(),
  AGENT_MODEL: z.string().min(1).optional(),
  AGENT_REASONING_EFFORT: effort.default('medium'),
  CHAT_REASONING_EFFORT: effort.default('low'),
  JEV_MODEL: z.string().min(1).default('typesafe/jev-1.13'),
  BUSINESS_DATE: isoDate.default('2026-07-01'),
  DATABASE_PATH: z.string().min(1).default('./data/lab.db'),
  UPLOADS_DIR: z.string().min(1).default('./data/uploads'),
  KB_DIR: z.string().min(1).default('../course-materials/exercise-data/kb'),
  POLICIES_DIR: z.string().min(1).default('../docs/policies'),
  MODEL_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
  JEV_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
});

export type AppEnv = z.infer<typeof envSchema> & { VISION_MODEL: string; AGENT_MODEL: string };

export class EnvError extends Error {}

/** Parses an env object; throws EnvError naming every invalid variable. */
export function parseEnv(source: Record<string, string | undefined>, baseDir = process.cwd()): AppEnv {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ''));
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new EnvError(`Invalid environment configuration:\n- ${lines.join('\n- ')}`);
  }
  const env = result.data;
  const abs = (p: string) => (path.isAbsolute(p) ? p : path.resolve(baseDir, p));
  return {
    ...env,
    VISION_MODEL: env.VISION_MODEL ?? env.LLM_MODEL,
    AGENT_MODEL: env.AGENT_MODEL ?? env.LLM_MODEL,
    DATABASE_PATH: abs(env.DATABASE_PATH),
    UPLOADS_DIR: abs(env.UPLOADS_DIR),
    KB_DIR: abs(env.KB_DIR),
    POLICIES_DIR: abs(env.POLICIES_DIR),
  };
}

let cached: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cached) cached = parseEnv(process.env);
  return cached;
}

/** Test helper: forget the cached env. */
export function resetEnvCache(): void {
  cached = null;
}
