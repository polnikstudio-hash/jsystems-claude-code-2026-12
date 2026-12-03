import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EnvError, parseEnv } from '@/server/env';

describe('parseEnv', () => {
  it('fails with a named variable when OPENROUTER_API_KEY is missing', () => {
    expect(() => parseEnv({})).toThrow(EnvError);
    expect(() => parseEnv({})).toThrow(/OPENROUTER_API_KEY/);
  });

  it('applies defaults and derives model IDs from LLM_MODEL', () => {
    const env = parseEnv({ OPENROUTER_API_KEY: 'test', LLM_MODEL: 'x/y' }, 'C:/base');
    expect(env.VISION_MODEL).toBe('x/y');
    expect(env.AGENT_MODEL).toBe('x/y');
    expect(env.JEV_MODEL).toBe('typesafe/jev-1.13');
    expect(env.BUSINESS_DATE).toBe('2026-07-01');
    expect(env.CHAT_REASONING_EFFORT).toBe('low');
    expect(env.DATABASE_PATH).toBe(path.resolve('C:/base', './data/lab.db'));
  });

  it('rejects a malformed business date', () => {
    expect(() => parseEnv({ OPENROUTER_API_KEY: 'k', BUSINESS_DATE: '01.07.2026' })).toThrow(/BUSINESS_DATE/);
  });
});
