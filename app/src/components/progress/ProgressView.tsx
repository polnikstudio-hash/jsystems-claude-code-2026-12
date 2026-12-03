'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PIPELINE_STEPS } from '@/domain/types';
import { S } from '@/ui/strings.pl';
import { readSseBody, type SseEvent } from '@/ui/sse';

type StepState = 'waiting' | 'running' | 'done' | 'error';

interface Props {
  /** The SSE response of POST /api/cases (or of a retry). */
  initial: Response;
  /** Known case ID (when used for a retry from the case view). */
  caseId?: number;
  /** Defaults to router.push('/cases/{id}'). */
  onDone?: (caseId: number) => void;
}

interface Failure {
  step: string | null;
  message: string;
}

const initialSteps = (): Record<string, StepState> => Object.fromEntries(PIPELINE_STEPS.map((s) => [s, 'waiting']));

export function ProgressView({ initial, caseId: knownCaseId, onDone }: Props) {
  const router = useRouter();
  const [caseId, setCaseId] = useState<number | null>(knownCaseId ?? null);
  const caseIdRef = useRef<number | null>(knownCaseId ?? null);
  const [steps, setSteps] = useState<Record<string, StepState>>(initialSteps);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [retrying, setRetrying] = useState(false);
  const consumed = useRef(false);
  const finished = useRef(false);

  async function consume(res: Response) {
    finished.current = false;
    const handle = (e: SseEvent) => {
      const d = (e.data ?? {}) as Record<string, unknown>;
      if (e.event === 'case' && typeof d.caseId === 'number') {
        caseIdRef.current = d.caseId;
        setCaseId(d.caseId);
      } else if (e.event === 'step' && typeof d.step === 'string') {
        setSteps((prev) => ({ ...prev, [d.step as string]: d.status as StepState }));
      } else if (e.event === 'done') {
        finished.current = true;
        const id = typeof d.caseId === 'number' ? d.caseId : caseIdRef.current;
        if (id !== null) (onDone ?? ((n: number) => router.push('/cases/' + n)))(id);
      } else if (e.event === 'error') {
        finished.current = true;
        const step = typeof d.step === 'string' ? d.step : null;
        if (typeof d.caseId === 'number') {
          caseIdRef.current = d.caseId;
          setCaseId(d.caseId);
        }
        if (step) setSteps((prev) => ({ ...prev, [step]: 'error' }));
        setFailure({ step, message: typeof d.messagePl === 'string' ? d.messagePl : S.errors.generic });
      }
    };
    try {
      if (!res.body) throw new Error('no body');
      await readSseBody(res.body, handle);
      if (!finished.current) setFailure({ step: null, message: S.progress.interrupted });
    } catch {
      if (!finished.current) setFailure({ step: null, message: S.progress.interrupted });
    }
  }

  useEffect(() => {
    if (consumed.current) return;
    consumed.current = true;
    void consume(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function retry() {
    const id = caseIdRef.current;
    if (id === null) return;
    setRetrying(true);
    try {
      const res = await fetch(`/api/cases/${id}/retry`, { method: 'POST' });
      const isSse = res.ok && (res.headers.get('content-type') ?? '').includes('text/event-stream');
      if (!isSse) {
        let message: string = S.errors.generic;
        if (res.status === 409) message = S.errors.alreadyRunning;
        else {
          try {
            const j = (await res.json()) as { messagePl?: string };
            if (j.messagePl) message = j.messagePl;
          } catch {
            /* keep generic */
          }
        }
        setFailure((f) => ({ step: f?.step ?? null, message }));
        return;
      }
      setFailure(null);
      setSteps((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) if (next[k] === 'error') next[k] = 'waiting';
        return next;
      });
      await consume(res);
    } catch {
      setFailure((f) => ({ step: f?.step ?? null, message: S.errors.generic }));
    } finally {
      setRetrying(false);
    }
  }

  return (
    <section className="max-w-[640px]">
      <h1 className="mb-4 text-[30px] font-light">{S.progress.title}</h1>
      {caseId === null && !failure && <p className="mb-3 text-brand-steel">{S.progress.starting}</p>}
      <ul aria-live="polite" className="space-y-2">
        {PIPELINE_STEPS.map((step) => {
          const state = steps[step] ?? 'waiting';
          const color =
            state === 'done'
              ? 'text-brand-success'
              : state === 'error'
                ? 'text-brand-error'
                : state === 'running'
                  ? 'text-brand-accent'
                  : 'text-brand-steel';
          return (
            <li
              key={step}
              data-state={state}
              className="flex items-center justify-between border border-[#c8ced6] px-4 py-3"
            >
              <span className="font-semibold text-brand-primary">{S.progress.steps[step]}</span>
              <span className={color}>{S.progress.state[state] ?? state}</span>
            </li>
          );
        })}
      </ul>
      {failure && (
        <div role="alert" className="mt-4 border border-brand-error p-4">
          {failure.step && (
            <p className="font-semibold text-brand-error">
              {S.progress.failedAt(S.progress.steps[failure.step] ?? failure.step)}
            </p>
          )}
          <p>{failure.message}</p>
          {caseId !== null && (
            <button type="button" className="btn btn-primary mt-3" onClick={retry} disabled={retrying}>
              {S.progress.retry}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
