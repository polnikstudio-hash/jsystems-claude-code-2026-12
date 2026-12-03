import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { createJevClient } from '../src/server/ai/jev';
import { createModels } from '../src/server/ai/models';
import { createProposalClient } from '../src/server/ai/proposal';
import { createVisionClient } from '../src/server/ai/vision';
import { getEnv } from '../src/server/env';
import { makeRunCase } from '../src/server/eval/pipeline-case';
import { getPolicies, getProductCards, getThresholds, initServer } from '../src/server/startup';
import { buildReport, gateFailures, type EvalReport } from '../src/server/eval/report';
import { writeReport } from '../src/server/eval/io';
import { runEval } from '../src/server/eval/runner';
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

// Real in-process pipeline (ADR-004 §3.3): temporary copy of lab.db, real Jev and agent,
// vision only for {path} cases. Needs OPENROUTER_API_KEY in app/.env (loaded by Node, never printed).
try {
  process.loadEnvFile(path.join(appDir, '.env'));
} catch {
  console.error('app/.env not found: the evaluation calls the real models and needs OPENROUTER_API_KEY.');
  process.exit(1);
}
const env = getEnv();
initServer();
const thresholds = getThresholds();
const m = createModels(env);
const run = makeRunCase({
  templateDb: env.DATABASE_PATH,
  workDir: path.join(os.tmpdir(), `service-copilot-eval-${process.pid}-${Date.now()}`),
  imagesDir: path.join(appDir, 'eval/images'),
  defaultBusinessDate: env.BUSINESS_DATE,
  vision: createVisionClient({ model: m.vision, modelId: env.VISION_MODEL, timeoutMs: env.MODEL_TIMEOUT_MS }),
  jev: createJevClient({ model: m.jev, modelId: env.JEV_MODEL, timeoutMs: env.JEV_TIMEOUT_MS, thresholds: () => thresholds }),
  proposal: createProposalClient({ model: m.agent, modelId: env.AGENT_MODEL, timeoutMs: env.MODEL_TIMEOUT_MS, reasoningEffort: env.AGENT_REASONING_EFFORT, policies: getPolicies }),
  cards: getProductCards(),
  policies: getPolicies(),
  thresholds,
});

let gitCommit = 'unknown';
try {
  gitCommit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: appDir, encoding: 'utf8' }).trim();
} catch {
  /* not a git checkout */
}

const startedAt = new Date();
const results = await runEval({ cases, runCase: run.runCase });
run.dispose();
const report: EvalReport = buildReport({
  startedAt: startedAt.toISOString(),
  gitCommit,
  models: { image: env.VISION_MODEL, jev: env.JEV_MODEL, agent: env.AGENT_MODEL },
  thresholds,
  businessDateDefault: env.BUSINESS_DATE,
  results,
});
const base = writeReport(report, reportsDir, startedAt);
const failures = gateFailures(report.summary);
console.log(`Report written: eval/reports/${base}.json and .md`);
if (failures.length > 0) {
  console.error(`Gate failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}