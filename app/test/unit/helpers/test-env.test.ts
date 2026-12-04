/**
 * Test harness guarantees (CI has no app/.env and no real key):
 * - the suite always runs with a fake OPENROUTER_API_KEY, never a real one from the shell;
 * - teardown helpers tolerate a setup that failed before the database or work dir existed.
 */
import { describe, expect, it } from 'vitest';
import { disposeTestDb } from '../../helpers/db';
import { FAKE_OPENROUTER_API_KEY } from '../../setup-env';

describe('test environment', () => {
  it('uses the fake OpenRouter key, whatever the shell provides', () => {
    expect(process.env.OPENROUTER_API_KEY).toBe(FAKE_OPENROUTER_API_KEY);
  });

  it('disposeTestDb does not throw when the database was never created', () => {
    expect(() => disposeTestDb(undefined)).not.toThrow();
  });
});
