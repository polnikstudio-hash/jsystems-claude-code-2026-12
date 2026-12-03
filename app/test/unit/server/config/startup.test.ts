import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '@/server/env';
import {
  getKnownIssues,
  getPolicies,
  getProductCards,
  getThresholds,
  initServer,
  resetServerCache,
} from '@/server/startup';

const saved = { ...process.env };

beforeEach(() => {
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.KB_DIR = path.resolve(process.cwd(), '../course-materials/exercise-data/kb');
  process.env.POLICIES_DIR = path.resolve(process.cwd(), '../docs/policies');
  resetEnvCache();
  resetServerCache();
});

afterEach(() => {
  process.env = { ...saved };
  resetEnvCache();
  resetServerCache();
});

describe('startup', () => {
  it('initServer loads everything and getters are lazy and cached', () => {
    expect(getProductCards().size).toBe(12);
    expect(getPolicies().ruleIds.has('CMP-6')).toBe(true);
    expect(getThresholds().next_step).toBeGreaterThanOrEqual(0.5);
    expect(getKnownIssues()).toHaveLength(12);
    expect(getProductCards()).toBe(getProductCards());
    initServer();
    expect(getKnownIssues()).toHaveLength(12);
  });

  it('throws a named error when the KB directory has no matching cards', () => {
    process.env.KB_DIR = path.resolve(process.cwd(), '../docs/policies');
    resetEnvCache();
    expect(() => initServer()).toThrow(/product/i);
  });
});
