/**
 * Override statistics page on the real stack (PRD AC-65, AC-66). The E2E database may or may not hold
 * closed cases (other specs close some), so the expected state is derived from the stats API of the
 * same running app: summary line plus breakdown tables, or the empty state.
 */
import { expect, test } from '@playwright/test';

test('stats page renders the summary and tables, or the empty state, consistent with the API', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/_next\/hmr|Failed to load resource: the server responded with a status of 404/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));

  const res = await request.get('/api/stats/overrides');
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { totals: { closed: number; overridden: number } };

  await page.goto('/stats');
  await expect(page.getByRole('heading', { name: 'Statystyki nadpisań decyzji AI' })).toBeVisible();
  if (body.totals.closed === 0) {
    await expect(page.getByText('Brak zamkniętych zgłoszeń')).toBeVisible();
    await expect(page.locator('table')).toHaveCount(0);
  } else {
    await expect(page.getByText(`Zamkniętych zgłoszeń: ${body.totals.closed}. Nadpisanych przez pracownika: ${body.totals.overridden}`)).toBeVisible();
    for (const h of ['Według typu', 'Według kategorii powodu', 'Według produktu', 'Powody nadpisań']) await expect(page.getByRole('heading', { name: h })).toBeVisible();
    await expect(page.locator('table').first()).toBeVisible();
    await expect(page.getByText('Brak zamkniętych zgłoszeń')).toHaveCount(0);
  }
  await page.screenshot({ path: 'test/.tmp/e2e-results/stats.png', fullPage: true });
  expect(errors).toEqual([]);
});
