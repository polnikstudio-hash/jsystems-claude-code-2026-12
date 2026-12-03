import fs from 'node:fs';
import path from 'node:path';
import type { CaseInput, JevResult, RulesOutput } from '@/domain/types';
import { casesRepo, createDb, proposalsRepo, runMigrations } from '../db';
import { validatePhoto } from '../images';
import { createCase, runPipeline, type PipelineDeps, type PipelineObservation } from '../pipeline';
import type { EvalActual, ReplayInputs } from './report';
import type { CaseRunOutput } from './runner';
import type { EvalCase } from './schema';

export type RunCaseDeps = Omit<PipelineDeps, 'db' | 'uploadsDir' | 'businessDate' | 'observe'> & {
  /** Source database copied once per run (ADR-004 §3.3: never the working database). */
  templateDb: string;
  /** Scratch folder for the DB copy and uploads; removed by dispose(). */
  workDir: string;
  imagesDir: string;
  defaultBusinessDate: string;
};

/** Builds `runCase` for `runEval`: one in-process pipeline run per evaluation case. */
export function makeRunCase(opts: RunCaseDeps) {
  fs.mkdirSync(opts.workDir, { recursive: true });
  const dbFile = path.join(opts.workDir, 'eval.db');
  fs.copyFileSync(opts.templateDb, dbFile);
  const db = createDb(dbFile);
  runMigrations(db);
  const uploadsDir = path.join(opts.workDir, 'uploads');

  async function runCase(c: EvalCase): Promise<CaseRunOutput> {
    const started = Date.now();
    let observed: PipelineObservation | null = null;
    const deps: PipelineDeps = {
      ...opts,
      db,
      uploadsDir,
      businessDate: c.businessDate ?? opts.defaultBusinessDate,
      observe: (o) => {
        observed = o;
      },
    };
    const input = c.input as CaseInput;
    let caseId: number;
    if (c.image && 'path' in c.image) {
      const bytes = fs.readFileSync(path.join(opts.imagesDir, c.image.path));
      const meta = await validatePhoto(bytes);
      caseId = await createCase(deps, input, bytes, { mime: meta.mime, ext: meta.ext });
    } else {
      caseId = await createCase(deps, input, null, null);
      if (c.image && 'analysis' in c.image) casesRepo.update(db, caseId, { imageAnalysisJson: c.image.analysis });
    }

    const status = await runPipeline(caseId, deps, () => {});
    const row = casesRepo.get(db, caseId)!;
    const proposal = proposalsRepo.latest(db, caseId);
    if (status !== 'to_decide' || !proposal || !observed) {
      const failed = Object.entries((row.pipelineJson as { steps?: Record<string, { status: string; messagePl?: string }> })?.steps ?? {}).find(([, s]) => s.status === 'error');
      throw new Error(`pipeline ended with ${status}${failed ? ` at ${failed[0]}: ${failed[1].messagePl ?? ''}` : ''}`);
    }
    const obs = observed as PipelineObservation;
    const routing = row.routingJson as { route: EvalActual['route']; reasons: { code: string }[]; conflicts: { code: string }[] };
    const jev = row.jevJson as JevResult;
    const actual: EvalActual = {
      decision: proposal.decision,
      route: proposal.route,
      expectedDecision: obs.routing.expectedDecision,
      reasons: routing.reasons.map((r) => r.code) as EvalActual['reasons'],
      conflicts: routing.conflicts.map((r) => r.code) as EvalActual['conflicts'],
    };
    const replayInputs: ReplayInputs = {
      caseType: input.type,
      reasonCategory: input.reasonCategory,
      orderProvided: input.orderId != null,
      rules: row.ruleResultsJson as RulesOutput,
      image: row.imageAnalysisJson as ReplayInputs['image'],
      jev,
      injectionSuspected: obs.injectionHeuristic,
      draft: obs.draft,
      cardEntry: obs.cardEntry,
    };
    return { actual, replayInputs, costUsd: jev.status === 'ok' ? (jev.cost ?? 0) : 0, latencyMs: Date.now() - started };
  }

  function dispose() {
    try {
      db.close();
    } catch {
      /* already closed */
    }
    fs.rmSync(opts.workDir, { recursive: true, force: true });
  }

  return { runCase, dispose };
}
