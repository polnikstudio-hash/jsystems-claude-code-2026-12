// Vitest global setup: builds the template DB for integration tests once per run (ADR-000 D-09).
// SKIP_DB_TEMPLATE=1 skips it for quick unit-only runs.
export default async function setup(): Promise<void> {
  if (process.env.SKIP_DB_TEMPLATE === '1') return;
  const { prepareTestTemplateDb } = await import('./helpers/template-db');
  await prepareTestTemplateDb();
}
