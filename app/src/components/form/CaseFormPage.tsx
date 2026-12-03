'use client';

import { useEffect, useState } from 'react';
import { ProgressView } from '@/components/progress/ProgressView';
import { S } from '@/ui/strings.pl';
import { CaseForm } from './CaseForm';
import type { MetaResponse } from './types';

export function CaseFormPage() {
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState<Response | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/meta')
      .then((r) => (r.ok ? (r.json() as Promise<MetaResponse>) : Promise.reject(new Error('meta'))))
      .then((m) => !cancelled && setMeta(m))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) {
    return (
      <div role="alert">
        <p className="field-error mb-3 text-[14px]">{S.metaLoadError}</p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          {S.reload}
        </button>
      </div>
    );
  }
  if (!meta) return <p className="text-brand-steel">{S.form.metaLoading}</p>;
  if (run) return <ProgressView initial={run} />;
  return <CaseForm meta={meta} onSubmitted={setRun} />;
}
