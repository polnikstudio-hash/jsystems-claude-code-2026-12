/**
 * Analytics chat on the real stack (ADR-005, PRD AC-57, AC-58): real model, real read-only executor,
 * no mocks. Assertions follow what the page shows, not exact model wording.
 */
import { expect, test, type Page } from '@playwright/test';

const ANSWER_TIMEOUT = 180_000;

function trackConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/_next\/hmr|Failed to load resource: the server responded with a status of 404/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function ask(page: Page, question: string) {
  await page.getByRole('textbox', { name: 'Pytanie do analityka' }).fill(question);
  await page.getByRole('button', { name: 'Wyślij' }).click();
}

const assistant = (page: Page) => page.locator('[data-role="assistant"]');

test('nav shows the Phase 2 links', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('link', { name: 'Analityka' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Statystyki nadpisań' })).toBeVisible();
});

test('clear question: summary and table, "Pokaż SQL" shows a SELECT; "Nowa rozmowa" clears the chat', async ({ page }) => {
  const errors = trackConsole(page);
  await page.goto('/analytics');
  await expect(page.getByText('Zadaj pytanie o dane reklamacji i zwrotów')).toBeVisible();

  await ask(page, 'Ile reklamacji złożono w 2025 roku?');
  const reply = assistant(page).first();
  await expect(reply.locator('table')).toBeVisible({ timeout: ANSWER_TIMEOUT });
  // Wait until the stream has finished: the input is enabled again.
  await expect(page.getByText('Agent pisze…')).toBeHidden({ timeout: ANSWER_TIMEOUT });
  const text = (await reply.innerText()).trim();
  expect(text.length).toBeGreaterThan(0);
  // The sample data holds 121 complaints in 2025 (verified with SQL on the sample database).
  await expect(reply.locator('td', { hasText: /^121$/ })).toBeVisible();
  expect(text).toContain('121');

  await reply.getByRole('button', { name: 'Pokaż SQL' }).click();
  await expect(reply.locator('pre')).toContainText(/select/i);
  await expect(reply.getByRole('button', { name: 'Ukryj SQL' })).toBeVisible();
  await page.screenshot({ path: 'test/.tmp/e2e-results/analytics-clear.png', fullPage: true });

  await page.getByRole('button', { name: 'Nowa rozmowa' }).click();
  await expect(assistant(page)).toHaveCount(0);
  await expect(page.getByText('Zadaj pytanie o dane reklamacji i zwrotów')).toBeVisible();
  expect(errors).toEqual([]);
});

test('ambiguous period: a clarifying answer and no table; the follow-up with a range is answered with a table', async ({ page }) => {
  const errors = trackConsole(page);
  await page.goto('/analytics');
  await ask(page, 'Ile reklamacji wpłynęło ostatnio?');
  const first = assistant(page).first();
  await expect(first).toBeVisible({ timeout: ANSWER_TIMEOUT });
  await expect(page.getByText('Agent pisze…')).toBeHidden({ timeout: ANSWER_TIMEOUT });
  await expect(first.locator('table')).toHaveCount(0);
  await expect(first.getByRole('button', { name: 'Pokaż SQL' })).toHaveCount(0);
  const clarifying = (await first.innerText()).trim();
  expect(clarifying).toMatch(/\?/);
  await page.screenshot({ path: 'test/.tmp/e2e-results/analytics-clarification.png', fullPage: true });

  await ask(page, 'Od 2025-01-01 do 2025-12-31');
  await expect(assistant(page).nth(1).locator('table')).toBeVisible({ timeout: ANSWER_TIMEOUT });
  await expect(page.getByText('Agent pisze…')).toBeHidden({ timeout: ANSWER_TIMEOUT });
  expect(errors).toEqual([]);
});
