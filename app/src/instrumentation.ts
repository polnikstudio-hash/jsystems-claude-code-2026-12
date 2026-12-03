// Runs once when the Next.js server starts (ADR-000 §7, TAC-07). Node-only code lives in instrumentation-node.ts.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}
