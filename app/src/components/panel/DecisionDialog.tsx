'use client';

import { useEffect, useRef, useState } from 'react';
import { FINAL_DECISIONS, type FinalDecision } from '@/domain/types';
import { S } from '@/ui/strings.pl';
import type { CaseDetail } from '../case/types';

interface Props {
  caseId: number;
  onClose: () => void;
  onSaved: (detail: CaseDetail) => void;
  /** Called after a 409 so the parent can refetch. */
  onConflict: () => void;
}

const FOCUSABLE = 'button:not([disabled]), textarea, input, [href]';

export function DecisionDialog({ caseId, onClose, onSaved, onConflict }: Props) {
  const [decision, setDecision] = useState<FinalDecision>('accept');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    return () => prev?.focus?.();
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !box.current) return;
    const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  async function save() {
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setError(S.errors.overrideReason);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/cases/${caseId}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'override', decision, reason: trimmed }),
      });
      if (res.ok) {
        onSaved((await res.json()) as CaseDetail);
        return;
      }
      let message: string = S.errors.generic;
      try {
        const j = (await res.json()) as { messagePl?: string };
        if (j.messagePl) message = j.messagePl;
      } catch {
        /* keep generic */
      }
      setError(message);
      if (res.status === 409) onConflict();
    } catch {
      setError(S.errors.generic);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onKeyDown={onKeyDown}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="decision-dialog-title" className="w-[480px] bg-white p-6">
        <h2 id="decision-dialog-title" className="mb-4 text-[20px] font-semibold">
          {S.dialog.title}
        </h2>
        <fieldset className="mb-4 space-y-2">
          <legend className="mb-1 font-semibold">{S.dialog.decision}</legend>
          {FINAL_DECISIONS.map((d) => (
            <label key={d} className="flex items-center gap-2">
              <input type="radio" name="decision" value={d} checked={decision === d} onChange={() => setDecision(d)} />
              {S.finalDecision[d]}
            </label>
          ))}
        </fieldset>
        <label htmlFor="decision-reason" className="mb-1 block font-semibold">
          {S.dialog.reason}
        </label>
        <textarea
          id="decision-reason"
          className="field-input"
          rows={4}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={error ? true : undefined}
        />
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {S.dialog.cancel}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? S.dialog.saving : S.dialog.save}
          </button>
        </div>
      </div>
    </div>
  );
}
