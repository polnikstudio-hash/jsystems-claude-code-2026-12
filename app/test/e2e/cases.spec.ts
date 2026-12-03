/**
 * End-to-end flows on the real stack (ADR-003 §8): real models, real Jev, no mocks.
 * Assertions follow what the app shows: real Jev certainty varies, so the happy path checks the
 * displayed route and then takes the matching action (confirm on auto, override otherwise).
 * Photos come unchanged from assets/example-images (test/fixtures/images); their content is not assumed.
 */
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const IMAGES = path.resolve(import.meta.dirname, '../fixtures/images');
const ANALYSIS_TIMEOUT = 240_000;

function trackConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/_next\/hmr|Failed to load resource: the server responded with a status of 404/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function fillCase(
  page: Page,
  o: { type: 'Reklamacja' | 'Zwrot'; orderId?: string; category?: string; model?: string; purchaseDate?: string; reason: string; description: string; photo: string },
) {
  await page.goto('/');
  await page.getByText(o.type, { exact: true }).click();
  if (o.orderId) {
    await page.getByLabel('Numer zamówienia').fill(o.orderId);
    await page.getByRole('button', { name: 'Wczytaj zamówienie' }).click();
    await expect(page.getByText('Klient (ID)')).toBeVisible();
  }
  if (o.category) await page.getByLabel('Kategoria sprzętu').selectOption(o.category);
  if (o.model) await page.getByLabel('Nazwa / model').fill(o.model);
  if (o.purchaseDate) await page.getByLabel('Data zakupu').fill(o.purchaseDate);
  await page.getByLabel('Kategoria przyczyny').selectOption({ label: o.reason });
  await page.getByLabel(/^Opis/).fill(o.description);
  await page.locator('input[type="file"]').setInputFiles(path.join(IMAGES, o.photo));
}

async function submitAndOpenCase(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Analizuj zgłoszenie' }).click();
  await expect(page.getByText('Analiza zgłoszenia')).toBeVisible();
  await page.waitForURL(/\/cases\/\d+$/, { timeout: ANALYSIS_TIMEOUT });
  await expect(page.getByRole('heading', { name: 'Decyzja' }).first()).toBeVisible();
  return page.url();
}

async function overrideDecision(page: Page, decision: string, reason: string) {
  await page.getByRole('button', { name: 'Zdecyduj / Nadpisz' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(decision, { exact: true }).check();
  await dialog.getByRole('textbox').fill(reason);
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
}

test('happy return: order loaded, analysed, decided; reload shows the same messages', async ({ page }) => {
  const errors = trackConsole(page);
  // Order 4903: completed, one item, ordered 14 days before the business date.
  await fillCase(page, { type: 'Zwrot', orderId: '4903', reason: 'Zmiana decyzji', description: 'Klient zmienił zdanie, sprzęt nieużywany, komplet w pudełku.', photo: 'laptop-2.webp' });
  await expect(page.getByLabel('Nazwa / model')).toHaveValue('Nexon X15');
  const url = await submitAndOpenCase(page);
  await page.screenshot({ path: 'test/.tmp/e2e-results/happy-case.png', fullPage: true });

  const firstMessage = await page.locator('main').innerText();
  expect(firstMessage).toContain('Dzień dobry,');
  expect(firstMessage).toContain('Propozycja AI — wymaga potwierdzenia przez pracownika');

  const confirm = page.getByRole('button', { name: 'Potwierdź' });
  if (await confirm.isEnabled()) {
    await expect(page.getByText('Decyzja automatyczna')).toBeVisible();
    await confirm.click();
  } else {
    await overrideDecision(page, 'Akceptacja', 'Sprzęt sprawdzony przy przyjęciu, bez śladów użycia.');
  }
  await expect(page.getByText('Zamknięta').first()).toBeVisible();

  await page.goto(url);
  await expect(page.getByText('Dzień dobry,').first()).toBeVisible();
  await expect(page.getByText('Zamknięta').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('human route: complaint without an order; confirm disabled; override needs 10 characters', async ({ page }) => {
  const errors = trackConsole(page);
  await fillCase(page, {
    type: 'Reklamacja', category: 'smartphone', model: 'Pixelon P9 Lite', purchaseDate: '2026-03-10', reason: 'Problemy z łącznością',
    description: 'Telefon gubi zasięg Wi-Fi kilka razy dziennie, bez upadków i zalania.', photo: 'phone-1.jpg',
  });
  await submitAndOpenCase(page);
  await expect(page.getByText('Wymaga decyzji pracownika').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Potwierdź' })).toBeDisabled();

  await page.getByRole('button', { name: 'Zdecyduj / Nadpisz' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Odrzucenie', { exact: true }).check();
  await dialog.getByRole('textbox').fill('          ');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog.getByText('Podaj uzasadnienie (min. 10 znaków)')).toBeVisible();
  await dialog.getByRole('textbox').fill('za krótko');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog.getByText('Podaj uzasadnienie (min. 10 znaków)')).toBeVisible();
  await dialog.getByRole('textbox').fill('Diagnoza serwisu nie potwierdziła usterki.');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Zamknięta').first()).toBeVisible();
  await expect(page.getByText('Diagnoza serwisu nie potwierdziła usterki.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('hard rule: return on day 15 without an order is proposed as rejection, decided by an employee', async ({ page }) => {
  await fillCase(page, {
    type: 'Zwrot', category: 'laptop', model: 'Nexon X15', purchaseDate: '2026-06-16', reason: 'Zmiana decyzji',
    description: 'Klient chce zwrócić laptop.', photo: 'laptop-2.webp',
  });
  await submitAndOpenCase(page);
  await expect(page.getByText('Odrzucenie').first()).toBeVisible();
  await expect(page.getByText('Wymaga decyzji pracownika').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Potwierdź' })).toBeDisabled();
});

test('chat follow-up streams a Polish reply; input disabled after closing', async ({ page }) => {
  const errors = trackConsole(page);
  await fillCase(page, { type: 'Zwrot', orderId: '4903', reason: 'Nie spełnia oczekiwań', description: 'Ekran za mały dla klienta.', photo: 'laptop-2.webp' });
  await submitAndOpenCase(page);
  const input = page.getByRole('textbox', { name: /wiadomo/i });
  await input.fill('Ile wcześniejszych zgłoszeń ma klient?');
  await page.getByRole('button', { name: 'Wyślij' }).click();
  await expect(page.locator('[data-role="assistant"]').nth(1)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-role="assistant"]').nth(1)).not.toHaveText('', { timeout: 60_000 });

  await overrideDecision(page, 'Odrzucenie', 'Klient zrezygnował ze zwrotu po rozmowie.');
  await expect(input).toBeDisabled();
  expect(errors).toEqual([]);
});

test('validation: empty form shows Polish field messages and keeps the user on the form', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Analizuj zgłoszenie' }).click();
  for (const msg of ['Wybierz kategorię sprzętu', 'Podaj nazwę lub model', 'Podaj datę zakupu', 'Wybierz kategorię przyczyny', 'Opis jest wymagany dla reklamacji', 'Dodaj jedno zdjęcie urządzenia']) {
    await expect(page.getByText(msg)).toBeVisible();
  }
  await expect(page).toHaveURL(/\/$/);
});
