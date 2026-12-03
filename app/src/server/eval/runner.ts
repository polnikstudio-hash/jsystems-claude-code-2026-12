import type { EvalCase } from './schema';
import type { EvalActual, EvalResult, ReplayInputs } from './report';

/** What the (injected) pipeline returns for one case. */
export interface CaseRunOutput {
  actual: EvalActual;
  replayInputs: ReplayInputs | null;
  costUsd: number;
  latencyMs: number;
}

export interface RunEvalOptions {
  cases: readonly EvalCase[];
  runCase: (c: EvalCase) => Promise<CaseRunOutput>;
  concurrency?: number;
  timeoutMs?: number;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout after ${ms} ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

async function runOne(c: EvalCase, runCase: RunEvalOptions['runCase'], timeoutMs: number): Promise<EvalResult> {
  const base = { id: c.id, tags: c.tags, reasonCategory: c.input.reasonCategory, expected: c.expected };
  const started = Date.now();
  try {
    const out = await withTimeout(Promise.resolve().then(() => runCase(c)), timeoutMs);
    return {
      ...base,
      actual: out.actual,
      correctDecision: out.actual.decision === c.expected.decision,
      correctRoute: out.actual.route === c.expected.route,
      status: 'ok',
      replayInputs: out.replayInputs,
      costUsd: out.costUsd,
      latencyMs: out.latencyMs,
    };
  } catch (e) {
    return {
      ...base,
      actual: null,
      correctDecision: false,
      correctRoute: false,
      status: 'error',
      error: e instanceof Error ? e.message : String(e),
      replayInputs: null,
      costUsd: 0,
      latencyMs: Date.now() - started,
    };
  }
}

/** Runs all cases with bounded concurrency (default 3, 120 s each). Results keep the case order. Never rejects. */
export async function runEval({ cases, runCase, concurrency = 3, timeoutMs = 120_000 }: RunEvalOptions): Promise<EvalResult[]> {
  const results: EvalResult[] = new Array(cases.length);
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const i = next++;
      results[i] = await runOne(cases[i], runCase, timeoutMs);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, worker));
  return results;
}
