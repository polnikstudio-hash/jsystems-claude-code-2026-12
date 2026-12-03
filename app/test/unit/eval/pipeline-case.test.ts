/**
 * The evaluation runCase wired to the real pipeline (ADR-004 §3.3) on a temporary DB copy.
 * PROVISIONAL FAKES for Jev/agent (no live capture possible yet, see test/integration/pipeline header).
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageAnalysis } from '@/domain/types';
import { makeRunCase } from '@/server/eval/pipeline-case';
import { replayActual } from '@/server/eval/replay';
import type { EvalResult } from '@/server/eval/report';
import { parseEvalSet } from '@/server/eval/schema';
import { getPolicies, getProductCards, initServer } from '@/server/startup';
import { jev, thresholds } from '../domain/routing/fixtures';
import { TEMPLATE_DB, TMP_DIR } from '../../helpers/template-db';

const cases = parseEvalSet(fs.readFileSync(path.resolve('eval/cases.jsonl'), 'utf8'));
const byId = (id: string) => cases.find((c) => c.id === id)!;
let workDir: string;

beforeEach(() => {
  initServer();
  workDir = path.join(TMP_DIR, `eval-run-${process.pid}-${Date.now()}`);
});
afterEach(() => fs.rmSync(workDir, { recursive: true, force: true }));

function runner(agentDecision: 'accept' | 'reject' | 'needs_human' = 'accept') {
  const analyse = vi.fn(async (): Promise<ImageAnalysis> => {
    throw new Error('vision must not run for fixed analyses');
  });
  return makeRunCase({
    templateDb: TEMPLATE_DB,
    workDir,
    imagesDir: path.resolve('eval/images'),
    defaultBusinessDate: '2026-07-01',
    vision: { analyse },
    jev: { judge: async () => jev({ rec: { accept: 0.95, reject: 0.03, partial_refund: 0.02 }, next: { auto: 0.95, human: 0.03, ask_info: 0.02 } }) },
    proposal: {
      propose: async () => ({
        draft: { decision: agentDecision, headlinePl: 'x', justificationPl: 'RET-1', citedRuleIds: ['RET-1'], knownIssueQuote: null, conflictsPl: [], nextStepsPl: [], missingInfoPl: [], injectionSuspected: false },
        model: 'fake',
        promptVariant: 'agent-return',
        latencyMs: 1,
      }),
    },
    cards: getProductCards(),
    policies: getPolicies(),
    thresholds,
  });
}

describe('makeRunCase', () => {
  it('runs a fixed-analysis case without vision and returns actual + replayable inputs', async () => {
    const run = runner();
    const out = await run.runCase(byId('RET-DAY14-01'));
    expect(out.actual).toMatchObject({ decision: 'accept', route: 'auto', expectedDecision: 'accept' });
    expect(out.replayInputs).not.toBeNull();
    expect(replayActual({ status: 'ok', replayInputs: out.replayInputs } as EvalResult, thresholds, new Set(getPolicies().ruleIds))).toMatchObject({ decision: 'accept', route: 'auto' });
    run.dispose();
  });

  it('per-case businessDate override and hard rule reject on day 15', async () => {
    const run = runner('accept');
    const out = await run.runCase(byId('RET-DAY15-01'));
    expect(out.actual.decision).toBe('reject');
    run.dispose();
  });

  it('never writes to the template database', async () => {
    const before = fs.statSync(TEMPLATE_DB).mtimeMs;
    const run = runner();
    await run.runCase(byId('RET-DAY14-01'));
    run.dispose();
    expect(fs.statSync(TEMPLATE_DB).mtimeMs).toBe(before);
  });
});
