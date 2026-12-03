import { PIPELINE_STEPS, type PipelineStep } from '@/domain/types';

export type StepStatus = 'running' | 'done' | 'error';

/** Stored in `cases.pipeline_json`: per-step progress for resume and the UI (ADR-002 §3.5). */
export interface PipelineState {
  steps: Partial<Record<PipelineStep, { status: StepStatus; messagePl?: string }>>;
}

export function parsePipelineState(raw: unknown): PipelineState {
  const steps = (raw as { steps?: unknown } | null)?.steps;
  if (!steps || typeof steps !== 'object') return { steps: {} };
  const out: PipelineState = { steps: {} };
  for (const step of PIPELINE_STEPS) {
    const s = (steps as Record<string, { status?: unknown; messagePl?: unknown }>)[step];
    if (s && (s.status === 'running' || s.status === 'done' || s.status === 'error')) {
      out.steps[step] = { status: s.status, ...(typeof s.messagePl === 'string' ? { messagePl: s.messagePl } : {}) };
    }
  }
  return out;
}

export function failedStep(state: PipelineState): { step: PipelineStep; messagePl: string } | null {
  for (const step of PIPELINE_STEPS) {
    const s = state.steps[step];
    if (s?.status === 'error') return { step, messagePl: s.messagePl ?? '' };
  }
  return null;
}
