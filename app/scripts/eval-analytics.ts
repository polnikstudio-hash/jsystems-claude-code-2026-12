import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createModels } from '../src/server/ai/models';
import { closeAnalyticsExecutors } from '../src/server/db/analytics-executor';
import { createDb, runMigrations } from '../src/server/db';
import { getEnv } from '../src/server/env';
import { buildAnalyticsReport, runAnalyticsEval, writeAnalyticsReport } from '../src/server/eval/analytics/runner';
import { QuestionSetError, parseQuestions } from '../src/server/eval/analytics/schema';

// Usage: npm run eval:analytics
// Real model, real analytics handler and executor, temporary copy of the database (ADR-005 §8).
const appDir = path.resolve(import.meta.dirname, '..');
const questionsFile = path.join(appDir, 'eval/analytics-questions.jsonl');
const reportsDir = path.join(appDir, 'eval/reports');

let questions;
try {
  questions = parseQuestions(fs.readFileSync(questionsFile, 'utf8'));
} catch (e) {
  console.error(e instanceof QuestionSetError ? e.message : `Cannot read ${questionsFile}: ${(e as Error).message}`);
  process.exit(1);
}
console.log(`Validated ${questions.length} question(s).`);

try {
  process.loadEnvFile(path.join(appDir, '.env'));
} catch {
  console.error('app/.env not found: the evaluation calls the real model and needs OPENROUTER_API_KEY.');
  process.exit(1);
}
const env = getEnv();
const workDir = path.join(os.tmpdir(), `service-copilot-eval-analytics-${process.pid}-${Date.now()}`);
fs.mkdirSync(workDir, { recursive: true });
const dbFile = path.join(workDir, 'eval.db');
fs.copyFileSync(env.DATABASE_PATH, dbFile);
const db = createDb(dbFile);
runMigrations(db);

let gitCommit = 'unknown';
try {
  gitCommit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: appDir, encoding: 'utf8' }).trim();
} catch {
  /* not a git checkout */
}

const startedAt = new Date();
const deps = { db, dbPath: dbFile, model: createModels(env).agent, modelId: env.AGENT_MODEL, reasoningEffort: env.CHAT_REASONING_EFFORT, businessDate: env.BUSINESS_DATE };
let exitCode = 0;
try {
  const results = await runAnalyticsEval(questions, deps, (l) => console.log(l));
  const report = buildAnalyticsReport({ startedAt: startedAt.toISOString(), gitCommit, model: env.AGENT_MODEL, businessDate: env.BUSINESS_DATE, results });
  const name = writeAnalyticsReport(report, reportsDir, startedAt);
  console.log(`Passed ${report.summary.passed}/${report.summary.total}. Report written: eval/reports/${name}`);
  if (report.summary.gateFailures.length > 0) {
    console.error(`Gate failed:\n- ${report.summary.gateFailures.join('\n- ')}`);
    exitCode = 1;
  }
} finally {
  // The executor's child processes are killed here; the timer keeps the event loop alive if close() is slow.
  await Promise.race([closeAnalyticsExecutors(), new Promise((resolve) => setTimeout(resolve, 5000))]);
  db.close();
  fs.rmSync(workDir, { recursive: true, force: true });
}
process.exit(exitCode);
