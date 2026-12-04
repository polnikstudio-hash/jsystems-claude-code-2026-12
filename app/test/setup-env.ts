// Vitest setup file, runs in every test worker before the test modules load.
// Unit and integration tests fake the model layer (app/AGENTS.md), so they never need a real
// OpenRouter key. The server's env schema still requires one, so a fake value is set here, and it
// is set unconditionally: a real key exported in the developer's shell is overridden, so a test that
// accidentally reached the real API would fail with 401 instead of spending money. CI has no key.
export const FAKE_OPENROUTER_API_KEY = 'test-fake-openrouter-key';

process.env.OPENROUTER_API_KEY = FAKE_OPENROUTER_API_KEY;
