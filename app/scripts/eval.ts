import fs from 'node:fs';
import path from 'node:path';
import { loadThresholds } from '../src/server/config';
import { buildReport, gateFailures, type EvalReport } from '../src/server/eval/report';
import { writeReport } from '../src/server/eval/io';
import { runEval, type CaseRunOutput } from '../src/server/eval/runner';
import { EvalSetError, parseEvalSet, type EvalCase } from '../src/server/eval/schema';

// Usage: npm run eval [-- --filter <tag>]
const appDir = path.resolve(import.meta.dirname, '..');
const casesFile = path.join(appDir, 'eval/cases.jsonl');
const reportsDir = path.join(appDir, 'eval/reports');
const args = process.argv.slice(2);
const filterIndex = args.indexOf('--filter');
const filter = filterIndex >= 0 ? args[filterIndex + 1] : undefined;

let cases: EvalCase[];
try {
  cases = parseEvalSet(fs.readFileSync(casesFile, 'utf8'));
} catch (e) {
  console.error(e instanceof EvalSetError ? e.message : `Cannot read ${casesFile}: ${(e as Error).message}`);
  process.exit(1);
}
if (filter) cases = cases.filter((c) => c.tags.includes(filter));
console.log(`Validated ${cases.length} case(s)${filter ? ` (filter: ${filter})` : ''}.`);

// ---------------------------------------------------------------------------
// WIRE-UP POINT: replace this with the real in-process pipeline (temporary copy of lab.db,
// real Jev and agent, vision only for {path} cases) once runPipeline exists. It must return
// the guarded decision/route, routing reasons and the full replayInputs (ADR-004 §4).
// ---------------------------------------------------------------------------
const runCase: ((c: EvalCase) => Promise<CaseRunOutput>) | null = null;

if (!runCase) {
  console.error('Evaluation pipeline not available yet (runPipeline is not wired in scripts/eval.ts). Set validation passed.');
  process.exit(1);
}

const startedAt = new Date();
const results = await runEval({ cases, runCase });
const report: EvalReport = buildReport({
  startedAt: startedAt.toISOString(),
  gitCommit: 'unknown', // WIRE-UP: `git rev-parse --short HEAD`
  models: {}, // WIRE-UP: image/jev/agent model ids from env
  thresholds: loadThresholds(),
  businessDateDefault: 'unknown', // WIRE-UP: business date from env
  results,
});
const base = writeReport(report, reportsDir, startedAt);
const failures = gateFailures(report.summary);
console.log(`Report written: eval/reports/${base}.json and .md`);
if (failures.length > 0) {
  console.error(`Gate failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
