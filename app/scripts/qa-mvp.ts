/**
 * Manual QA walk-through for the MVP (plan T-18, AGENTS.md Manual QA): drives the real running app
 * with Playwright, takes a screenshot of every touched screen and records what each screen showed.
 *
 *   npx tsx scripts/qa-mvp.ts <baseUrl>             flows 1–6 against the normal dev server
 *   npx tsx scripts/qa-mvp.ts error <baseUrl>       flow 7 against a dev server started with an invalid VISION_MODEL
 *
 * Output: ../docs/qa/mvp/*.png and ../docs/qa/mvp/qa-log.json (qa-log-error.json for flow 7).
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { chromium, expect, type Page } from '@playwright/test';

const ARGS = process.argv.slice(2);
const ERROR_ONLY = ARGS[0] === 'error';
const AUTO_ONLY = ARGS[0] === 'auto';
const BASE = (ERROR_ONLY || AUTO_ONLY ? ARGS[1] : ARGS[0]) ?? 'http://localhost:3105';
const ERROR_BASE = ERROR_ONLY ? BASE : undefined;
const OUT = path.resolve('../docs/qa/mvp');
const IMAGES = path.resolve('test/fixtures/images');
const TMP = path.resolve('test/.tmp');
const ANALYSIS = 240_000;

interface Entry {
  flow: string;
  step: string;
  screenshot?: string;
  observed: Record<string, unknown>;
}
const log: Entry[] = [];
const consoleErrors: string[] = [];

async function shot(page: Page, name: string, flow: string, step: string, observed: Record<string, unknown> = {}) {
  const file = `${name}.png`;
  // Wait for every image (case photo, logo) so the screenshot shows what a user sees.
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete && i.naturalWidth > 0), undefined, { timeout: 15_000 }).catch(() => undefined);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true });
  log.push({
    flow,
    step,
    screenshot: file,
    observed: { url: page.url().replace(/^https?:\/\/[^/]+/, ''), ...observed },
  });
  console.log(`  ${file}: ${step}`);
}

async function fill(
  page: Page,
  base: string,
  o: {
    type: 'Reklamacja' | 'Zwrot';
    orderId?: string;
    category?: string;
    model?: string;
    purchaseDate?: string;
    reason: string;
    description: string;
    photo: string;
  },
) {
  await page.goto(`${base}/`);
  await page.getByText(o.type, { exact: true }).click();
  if (o.orderId) {
    await page.getByLabel('Numer zamówienia').fill(o.orderId);
    await page.getByRole('button', { name: 'Wczytaj zamówienie' }).click();
    await page.getByText('Klient (ID)').waitFor();
  }
  if (o.category) await page.getByLabel('Kategoria sprzętu').selectOption(o.category);
  if (o.model) await page.getByLabel('Nazwa / model').fill(o.model);
  if (o.purchaseDate) await page.getByLabel('Data zakupu').fill(o.purchaseDate);
  await page.getByLabel('Kategoria przyczyny').selectOption({ label: o.reason });
  await page.getByLabel(/^Opis/).fill(o.description);
  await page.locator('input[type="file"]').setInputFiles(o.photo);
}

async function submit(page: Page, progressShot?: { name: string; flow: string }) {
  await page.getByRole('button', { name: 'Analizuj zgłoszenie' }).click();
  await page.getByText('Analiza zgłoszenia').waitFor();
  if (progressShot) {
    await page.waitForTimeout(2500);
    await shot(page, progressShot.name, progressShot.flow, 'progress view while the pipeline runs');
  }
  await page.waitForURL(/\/cases\/\d+$/, { timeout: ANALYSIS });
  await page.getByRole('heading', { name: 'Decyzja' }).first().waitFor();
}

async function panel(page: Page) {
  const routeLabels = ['Decyzja automatyczna', 'Wymaga decyzji pracownika', 'Potrzebne informacje'];
  const route = (
    await Promise.all(routeLabels.map(async (l) => ((await page.getByText(l).count()) > 0 ? l : null)))
  ).filter(Boolean);
  const confirm = page.getByRole('button', { name: 'Potwierdź' });
  return { routeShown: route, confirmEnabled: (await confirm.count()) ? await confirm.isEnabled() : null };
}

async function override(page: Page, decision: string, reason: string) {
  await page.getByRole('button', { name: 'Zdecyduj / Nadpisz' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(decision, { exact: true }).check();
  await dialog.getByRole('textbox').fill(reason);
  return dialog;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(TMP, { recursive: true });
  const blank = path.join(TMP, 'qa-no-device.png');
  // Synthetic photo with no device on it (plain wall texture) for the more-info flow.
  await sharp({ create: { width: 900, height: 700, channels: 3, background: { r: 214, g: 206, b: 190 } } })
    .png()
    .toFile(blank);

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'pl-PL' });
  page.on('console', (m) => {
    if (m.type() === 'error' && !/_next\/hmr/.test(m.text())) consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(e.message));

  if (!ERROR_ONLY && !AUTO_ONLY) {
    console.log('Flow 1: form');
    await page.goto(`${BASE}/`);
    await shot(page, '01-form-empty', 'form', 'empty form');
    await page.getByRole('button', { name: 'Analizuj zgłoszenie' }).click();
    await shot(page, '02-form-validation', 'form', 'submit empty form: Polish field messages');

    console.log('Flow 2: return accepted');
    await fill(page, BASE, {
      type: 'Zwrot',
      orderId: '4903',
      reason: 'Zmiana decyzji',
      description: 'Klient zmienił zdanie, sprzęt nieużywany, komplet w pudełku.',
      photo: path.join(IMAGES, 'laptop-2.webp'),
    });
    await shot(page, '03-form-filled-order', 'return accept', 'form with order 4903 loaded');
    await submit(page, { name: '04-progress', flow: 'return accept' });
    const p2 = await panel(page);
    await shot(page, '05-case-return-open', 'return accept', 'case view after analysis', p2);
    if (p2.confirmEnabled) await page.getByRole('button', { name: 'Potwierdź' }).click();
    else
      await (
        await override(page, 'Akceptacja', 'Sprzęt sprawdzony przy przyjęciu, bez śladów użycia.')
      )
        .getByRole('button', { name: 'Zapisz' })
        .click();
    await page.getByText('Zamknięta').first().waitFor();
    await shot(
      page,
      '06-case-return-closed',
      'return accept',
      p2.confirmEnabled ? 'confirmed automatic decision' : 'accepted by override',
    );

    // PRD AC-20: business date 2026-07-01, purchase 2024-06-30 fails the warranty. The sample data has no
    // order that old, so the purchase date comes from the form (no order → also routed to an employee).
    console.log('Flow 3: warranty reject (purchase 2024-06-30)');
    await fill(page, BASE, {
      type: 'Reklamacja',
      category: 'smartphone',
      model: 'Pixelon P9 Pro',
      purchaseDate: '2024-06-30',
      reason: 'Wada fabryczna',
      description: 'Telefon przestał się włączać.',
      photo: path.join(IMAGES, 'phone-1.jpg'),
    });
    await submit(page);
    const p3 = await panel(page);
    const warrantyRow = page.getByRole('row').filter({ hasText: 'Gwarancja (24 miesiące)' });
    await shot(page, '07-case-warranty-reject', 'warranty reject', 'complaint after 24 months: hard rule rejection', {
      ...p3,
      warrantyRow: (await warrantyRow.innerText()).replace(/\s+/g, ' '),
      decisionHeading: (await page.locator('[data-role="assistant"]').first().innerText()).split('\n').slice(0, 4).join(' | '),
    });

    console.log('Flow 4: human route + override');
    await fill(page, BASE, {
      type: 'Reklamacja',
      category: 'smartphone',
      model: 'Pixelon P9 Lite',
      purchaseDate: '2026-03-10',
      reason: 'Problemy z łącznością',
      description: 'Telefon gubi zasięg Wi-Fi kilka razy dziennie, bez upadków i zalania.',
      photo: path.join(IMAGES, 'phone-1.jpg'),
    });
    await submit(page);
    const p4 = await panel(page);
    await shot(page, '08-case-human', 'human override', 'complaint without order: employee decides', p4);
    const dialog = await override(page, 'Odrzucenie', 'za krótko');
    await dialog.getByRole('button', { name: 'Zapisz' }).click();
    await shot(page, '09-override-too-short', 'human override', 'override with 9 characters: validation message', {
      validationShown: (await dialog.getByText('Podaj uzasadnienie (min. 10 znaków)').count()) > 0,
    });
    await dialog.getByRole('textbox').fill('Diagnoza serwisu nie potwierdziła usterki.');
    await dialog.getByRole('button', { name: 'Zapisz' }).click();
    await page.getByText('Zamknięta').first().waitFor();
    await shot(page, '10-case-human-closed', 'human override', 'closed by override; chat input disabled', {
      chatDisabled: await page.getByRole('textbox', { name: /wiadomo/i }).isDisabled(),
    });

    console.log('Flow 5: more info + chat revision');
    await fill(page, BASE, {
      type: 'Zwrot',
      orderId: '4863',
      reason: 'Nie spełnia oczekiwań',
      description: 'Słuchawki nie spełniają oczekiwań, załączam zdjęcie.',
      photo: blank,
    });
    await submit(page);
    const p5 = await panel(page);
    await shot(page, '11-case-more-info', 'more info + chat', 'photo without device', p5);
    const input = page.getByRole('textbox', { name: /wiadomo/i });
    await input.fill(
      'Klient dosłał zdjęcie: słuchawki kompletne, bez śladów użycia, w oryginalnym pudełku. Zaktualizuj propozycję na akceptację zwrotu, powołując się na RET-1 i RET-2.',
    );
    await page.getByRole('button', { name: 'Wyślij' }).click();
    await page.locator('[data-role="assistant"]').nth(1).waitFor({ timeout: 120_000 });
    await page
      .getByText('Pisze…')
      .waitFor({ state: 'detached', timeout: 120_000 })
      .catch(() => undefined);
    await page.waitForTimeout(3000);
    const p5b = await panel(page);
    await shot(page, '12-chat-revision', 'more info + chat', 'chat reply after asking for a revision', {
      ...p5b,
      updatedProposalBadge: (await page.getByText('Zaktualizowana propozycja').count()) > 0,
    });

    console.log('Flow 6: list');
    await page.goto(`${BASE}/cases`);
    await page.waitForLoadState('networkidle');
    await shot(page, '13-case-list', 'list', 'case list with open and closed cases');
  }

  if (AUTO_ONLY) {
    // Return within the window on a single-item phone order (5026, Pixelon One 15): try each phone photo
    // until the app routes it automatically, then confirm with "Potwierdź".
    for (const photo of ['phone-3.jpeg', 'phone-2.jpeg']) {
      console.log(`Flow 2b: auto return with ${photo}`);
      await fill(page, BASE, { type: 'Zwrot', orderId: '5026', reason: 'Zmiana decyzji', description: 'Klient zmienił zdanie, telefon nieużywany, komplet w pudełku.', photo: path.resolve('../assets/example-images', photo) });
      await submit(page);
      const p = await panel(page);
      const name = path.parse(photo).name;
      await shot(page, `05b-case-return-${name}`, 'return auto', `return with ${photo}`, p);
      if (p.confirmEnabled) {
        await page.getByRole('button', { name: 'Potwierdź' }).click();
        await page.getByText('Zamknięta').first().waitFor();
        await shot(page, '06b-case-return-confirmed', 'return auto', 'automatic decision confirmed with Potwierdź');
        break;
      }
    }
  }

  if (ERROR_BASE) {
    console.log('Flow 7: error + retry (invalid vision model)');
    await fill(page, ERROR_BASE, {
      type: 'Zwrot',
      orderId: '4903',
      reason: 'Zmiana decyzji',
      description: 'Klient zmienił zdanie.',
      photo: path.join(IMAGES, 'laptop-2.webp'),
    });
    await page.getByRole('button', { name: 'Analizuj zgłoszenie' }).click();
    await expect(page.getByRole('button', { name: 'Ponów' }).first()).toBeEnabled({ timeout: ANALYSIS });
    await shot(page, '14-analysis-error', 'error + retry', 'vision step fails: error banner with retry');
    await page.getByRole('button', { name: 'Ponów' }).first().click();
    await page.waitForTimeout(1500);
    await expect(page.getByRole('button', { name: 'Ponów' }).first()).toBeEnabled({ timeout: ANALYSIS });
    await shot(
      page,
      '15-analysis-error-retried',
      'error + retry',
      'retry runs the failed step again and fails again with the same message',
    );
  }

  await browser.close();
  fs.writeFileSync(
    path.join(OUT, ERROR_ONLY ? 'qa-log-error.json' : AUTO_ONLY ? 'qa-log-auto.json' : 'qa-log.json'),
    JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), consoleErrors, log }, null, 2) + '\n',
  );
  console.log(`console errors: ${consoleErrors.length}`);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
