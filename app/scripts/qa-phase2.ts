/**
 * Manual QA walk-through for Phase 2 (plan T-24, AGENTS.md Manual QA): drives the running app
 * (started with NEXT_PUBLIC_PHASE2=1) with Playwright, screenshots every touched screen.
 *
 *   npx tsx scripts/qa-phase2.ts [baseUrl]      default http://localhost:3000
 *
 * Output: ../docs/qa/phase2/*.png and ../docs/qa/phase2/qa-log.json (observations + console errors).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '');
const OUT = path.resolve('../docs/qa/phase2');
const ANSWER = 180_000;

interface Entry {
  flow: string;
  step: string;
  screenshot: string;
  observed: Record<string, unknown>;
}
const log: Entry[] = [];
const consoleErrors: string[] = [];

async function shot(page: Page, name: string, flow: string, step: string, observed: Record<string, unknown> = {}) {
  const file = `${name}.png`;
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0), undefined, { timeout: 15_000 }).catch(() => undefined);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  log.push({ flow, step, screenshot: file, observed: { url: page.url().replace(/^https?:\/\/[^/]+/, ''), ...observed } });
  console.log(`  ${file}: ${step}`);
}

async function ask(page: Page, question: string) {
  await page.getByRole('textbox', { name: 'Pytanie do analityka' }).fill(question);
  await page.getByRole('button', { name: 'Wyślij' }).click();
}

async function settled(page: Page) {
  await page.getByText('Agent pisze…').waitFor({ state: 'hidden', timeout: ANSWER });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'pl-PL' });
  page.on('console', (m) => {
    if (m.type() === 'error' && !/_next\/hmr/.test(m.text())) consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(e.message));

  console.log('Nav bar');
  await page.goto(`${BASE}/`);
  const navLinks = await page.getByRole('navigation').getByRole('link').allInnerTexts();
  await shot(page, '01-nav', 'nav', 'navigation bar with the Phase 2 links', { navLinks });

  console.log('Analytics: empty state');
  await page.goto(`${BASE}/analytics`);
  await page.getByText('Zadaj pytanie o dane reklamacji i zwrotów').waitFor();
  await shot(page, '02-analytics-empty', 'analytics', 'empty state with example questions', { examples: await page.locator('li button').allInnerTexts() });

  console.log('Analytics: clear question');
  await ask(page, 'Ile reklamacji złożono w 2025 roku?');
  const first = page.locator('[data-role="assistant"]').first();
  await first.locator('table').waitFor({ timeout: ANSWER });
  await settled(page);
  await shot(page, '03-analytics-clear-answer', 'analytics', 'clear question answered with summary and table', {
    answer: (await first.innerText()).replace(/\s+/g, ' ').slice(0, 400),
    tableCells: await first.locator('td').allInnerTexts(),
  });
  await first.getByRole('button', { name: 'Pokaż SQL' }).click();
  await shot(page, '04-analytics-sql-shown', 'analytics', '"Pokaż SQL" expanded', { sql: await first.locator('pre').innerText() });

  console.log('Analytics: ambiguous question');
  await page.getByRole('button', { name: 'Nowa rozmowa' }).click();
  await page.getByText('Zadaj pytanie o dane reklamacji i zwrotów').waitFor();
  await ask(page, 'Ile reklamacji wpłynęło ostatnio?');
  const amb = page.locator('[data-role="assistant"]').first();
  await amb.waitFor({ timeout: ANSWER });
  await settled(page);
  await shot(page, '05-analytics-clarification', 'analytics ambiguous', 'ambiguous period: clarifying question, no table', {
    answer: (await amb.innerText()).replace(/\s+/g, ' '),
    tables: await amb.locator('table').count(),
  });
  await ask(page, 'Od 2025-01-01 do 2025-12-31');
  const second = page.locator('[data-role="assistant"]').nth(1);
  await second.locator('table').waitFor({ timeout: ANSWER });
  await settled(page);
  await shot(page, '06-analytics-followup-answer', 'analytics ambiguous', 'follow-up with a date range answered with a table', {
    answer: (await second.innerText()).replace(/\s+/g, ' ').slice(0, 400),
    tableCells: await second.locator('td').allInnerTexts(),
  });

  console.log('Stats');
  await page.goto(`${BASE}/stats`);
  await page.getByRole('heading', { name: 'Statystyki nadpisań decyzji AI' }).waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, '07-stats', 'stats', 'override statistics page', {
    main: (await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 500),
    tables: await page.locator('table').count(),
  });

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'qa-log.json'), JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), consoleErrors, log }, null, 2) + '\n');
  console.log(`console errors: ${consoleErrors.length}`);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
