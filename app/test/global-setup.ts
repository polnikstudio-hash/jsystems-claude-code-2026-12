// Vitest global setup. The DB template for integration tests is built here once DB setup exists (ADR-000 D-09).
export default async function setup(): Promise<void> {
  const { prepareTestTemplateDb } = await import('./helpers/template-db');
  await prepareTestTemplateDb();
}
