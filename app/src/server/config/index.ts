import fs from 'node:fs';
import path from 'node:path';
import type { ZodType } from 'zod';
import { knownIssuesConfigSchema, thresholdsConfigSchema } from '@/domain/schemas/config';
import type { KnownIssueConfigEntry, Thresholds } from '@/domain/types';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

function loadJson<T>(file: string, schema: ZodType<T>): T {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new ConfigError(`Cannot read config ${file}: ${(e as Error).message}`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new ConfigError(`Invalid config ${file}:\n- ${lines.join('\n- ')}`);
  }
  return parsed.data;
}

export function loadThresholds(file = path.resolve(process.cwd(), 'config/jev-thresholds.json')): Thresholds {
  return loadJson(file, thresholdsConfigSchema).thresholds;
}

export function loadKnownIssues(
  file = path.resolve(process.cwd(), 'config/known-issues.json'),
): KnownIssueConfigEntry[] {
  return loadJson(file, knownIssuesConfigSchema) as KnownIssueConfigEntry[];
}
