'use client';

import { useCallback, useEffect, useState } from 'react';
import { S } from '@/ui/strings.pl';
import { ChatPane } from '../chat/ChatPane';
import { DecisionPanel } from '../panel/DecisionPanel';
import { ProgressView } from '../progress/ProgressView';
import { StatusBadge } from '../list/StatusBadge';
import type { CaseDetail } from './types';

const POLL_MS = 3000;

export function CaseView({ initial }: { initial: CaseDetail }) {
  const [detail, setDetail] = useState<CaseDetail>(initial);
  const [retryStream, setRetryStream] = useState<Response | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState(false);

  const refetch = useCallback(async () => {
    try {
      const res = await fetch(`/api/cases/${initial.id}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      setDetail((await res.json()) as CaseDetail);
      setRefreshError(false);
    } catch {
      setRefreshError(true);
    }
  }, [initial.id]);

  const polling = detail.status === 'analysing' && detail.running && retryStream === null;
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void refetch(), POLL_MS);
    return () => clearInterval(t);
  }, [polling, refetch]);

  async function retry() {
    setRetryError(null);
    try {
      const res = await fetch(`/api/cases/${detail.id}/retry`, { method: 'POST' });
      if (res.ok && (res.headers.get('content-type') ?? '').includes('text/event-stream')) {
        setRetryStream(res);
        return;
      }
      let message: string = res.status === 409 ? S.errors.alreadyRunning : S.errors.generic;
      try {
        const j = (await res.json()) as { messagePl?: string };
        if (j.messagePl) message = j.messagePl;
      } catch {
        /* keep default */
      }
      setRetryError(message);
    } catch {
      setRetryError(S.errors.generic);
    }
  }

  const needsRetry = detail.status === 'analysis_error' || (detail.status === 'analysing' && !detail.running);
  const failedStepName = detail.failedStep ? (S.progress.steps[detail.failedStep.step] ?? detail.failedStep.step) : null;

  return (
    <div className="min-w-[1280px]">
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-[30px] font-light">{S.caseView.caseNumber(detail.id)}</h1>
        <StatusBadge status={detail.status} />
      </div>

      {retryStream ? (
        <div className="mb-4">
          <ProgressView
            initial={retryStream}
            caseId={detail.id}
            onDone={() => {
              setRetryStream(null);
              void refetch();
            }}
          />
        </div>
      ) : (
        <>
          {needsRetry && (
            <div role="alert" className="mb-4 border border-brand-error p-4">
              <p className="font-semibold text-brand-error">
                {detail.status === 'analysis_error' && failedStepName
                  ? S.caseView.analysisFailed(failedStepName)
                  : S.caseView.analysisInterrupted}
              </p>
              {detail.failedStep?.messagePl && <p>{detail.failedStep.messagePl}</p>}
              {retryError && <p className="field-error">{retryError}</p>}
              <button type="button" className="btn btn-primary mt-3" onClick={() => void retry()}>
                {S.caseView.retry}
              </button>
            </div>
          )}
          {detail.status === 'analysing' && detail.running && (
            <p role="status" className="mb-4 border border-brand-accent p-4 text-brand-accent">
              {S.caseView.analysisRunning}
            </p>
          )}
        </>
      )}
      {refreshError && <p className="field-error mb-2">{S.caseView.refreshFailed}</p>}

      <div className="grid grid-cols-3 gap-6">
        <div className="col-span-2">
          <ChatPane detail={detail} onReplyFinished={() => void refetch()} />
        </div>
        <DecisionPanel detail={detail} onDetailChange={setDetail} onRefetch={() => void refetch()} />
      </div>
    </div>
  );
}
