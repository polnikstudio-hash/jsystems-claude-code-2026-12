'use client';

import { useState } from 'react';
import { S, formatPercent } from '@/ui/strings.pl';
import type { CaseDetail } from '../case/types';
import { DecisionDialog } from './DecisionDialog';
import { FinalDecisionBox } from './FinalDecisionBox';
import { parseImage, parseJev, parseKnownIssue, parseRouting, parseRules } from './parse';

interface Props {
  detail: CaseDetail;
  onDetailChange: (d: CaseDetail) => void;
  onRefetch: () => void;
}

const jevValueLabel = (v: boolean | string) => S.jevValues[String(v)] ?? String(v);

export function DecisionPanel({ detail, onDetailChange, onRefetch }: Props) {
  const [dialog, setDialog] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [descOpen, setDescOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const closed = detail.status === 'closed';
  const rules = parseRules(detail.ruleResultsJson);
  const knownIssue = parseKnownIssue(detail.ruleResultsJson);
  const jev = parseJev(detail.jevJson);
  const routing = parseRouting(detail.routingJson);
  const image = parseImage(detail.imageAnalysisJson);
  const hasPhoto = detail.imageOriginalPath !== null;
  const imageUrl = `/api/cases/${detail.id}/image`;
  const canDecide = detail.status === 'to_decide';

  const reasonText = routing?.reasons.length
    ? routing.reasons.map((r) => S.reasonLabels[r.code] ?? r.labelPl).join('; ')
    : S.errors.confirmNotAllowed;
  const confirmDisabled = !detail.confirmAllowed;
  const tooltip = closed ? undefined : confirmDisabled ? S.panel.confirmDisabled(reasonText) : undefined;

  async function confirm() {
    setConfirming(true);
    setError(null);
    try {
      const res = await fetch(`/api/cases/${detail.id}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'confirm' }),
      });
      if (res.ok) {
        onDetailChange((await res.json()) as CaseDetail);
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
      if (res.status === 409) onRefetch();
    } catch {
      setError(S.errors.generic);
    } finally {
      setConfirming(false);
    }
  }

  const th = 'border-b border-[#c8ced6] px-2 py-1 text-left font-semibold text-brand-primary';
  const td = 'border-b border-[#e3e6eb] px-2 py-1 align-top';

  return (
    <aside className="space-y-4" aria-label={S.nav.cases}>
      {closed && <FinalDecisionBox detail={detail} />}

      <section>
        <h2 className="mb-2 text-[16px] font-semibold">{S.panel.photo}</h2>
        {hasPhoto ? (
          <button type="button" onClick={() => setLightbox(true)} aria-label={S.panel.enlargePhoto} className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imageUrl} alt={S.panel.photoAlt} className="max-h-[160px] border border-[#c8ced6]" />
          </button>
        ) : (
          <p className="text-brand-steel">{S.panel.noPhoto}</p>
        )}
        {image && (
          <div className="mt-2">
            <button type="button" className="text-brand-accent underline" onClick={() => setDescOpen((o) => !o)} aria-expanded={descOpen}>
              {descOpen ? S.panel.hideDescription : S.panel.showDescription}
            </button>
            {descOpen && (
              <div className="mt-1">
                <p>{image.description}</p>
                {image.sent && (
                  <p className="text-[12px] text-brand-steel">
                    {S.panel.sentImage(image.sent.w, image.sent.h, Math.round(image.sent.bytes / 1024))}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-[16px] font-semibold">{S.panel.rules}</h2>
        {rules.length === 0 ? (
          <p className="text-brand-steel">{S.panel.noData}</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr>
                <th className={th}>{S.panel.ruleColumns.rule}</th>
                <th className={th}>{S.panel.ruleColumns.value}</th>
                <th className={th}>{S.panel.ruleColumns.status}</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.ruleId} title={`${S.panel.ruleColumns.id}: ${r.ruleId}${r.policyRef ? ` (${r.policyRef})` : ''}`}>
                  <td className={td}>{S.ruleNames[r.ruleId] ?? r.ruleId}</td>
                  <td className={td}>{r.valuePl}</td>
                  <td className={`${td} ${r.status === 'fail' ? 'font-semibold text-brand-error' : ''}`}>
                    {S.ruleStatus[r.status] ?? r.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="border border-[#c8ced6] p-3">
        <h2 className="mb-1 text-[16px] font-semibold">{S.panel.knownIssue}</h2>
        {knownIssue ? (
          <>
            <p className="font-semibold">{knownIssue.title}</p>
            {knownIssue.quote && <blockquote className="my-1 border-l-2 border-brand-accent pl-2 italic">{knownIssue.quote}</blockquote>}
            <p className="text-[12px] text-brand-steel">
              {S.panel.knownIssueClassLabel}: {S.knownIssueClass[knownIssue.classification] ?? knownIssue.classification}
            </p>
          </>
        ) : (
          <p className="text-brand-steel">{S.panel.noKnownIssue}</p>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-[16px] font-semibold">{S.panel.jev}</h2>
        {jev === null ? (
          <p className="text-brand-steel">{S.panel.noData}</p>
        ) : jev.status === 'unavailable' ? (
          <p className="font-semibold text-brand-error">{S.panel.jevUnavailable}</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr>
                <th className={th}>{S.panel.jevColumns.question}</th>
                <th className={th}>{S.panel.jevColumns.value}</th>
                <th className={th}>{S.panel.jevColumns.probability}</th>
                <th className={th}>{S.panel.jevColumns.threshold}</th>
              </tr>
            </thead>
            <tbody>
              {jev.judgments.map((j) => (
                <tr key={j.id}>
                  <td className={td}>{S.jevQuestions[j.id] ?? j.id}</td>
                  <td className={td}>{jevValueLabel(j.value)}</td>
                  <td className={td}>
                    {formatPercent(j.probability)}
                    {!j.certain && <span className="ml-1 font-semibold text-brand-error">{S.panel.uncertain}</span>}
                  </td>
                  <td className={td}>{formatPercent(j.threshold)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="border border-[#c8ced6] p-3">
        <h2 className="mb-1 text-[16px] font-semibold">{S.panel.routing}</h2>
        {routing ? (
          <>
            <p className="font-semibold text-brand-primary">{S.route[routing.route] ?? routing.route}</p>
            {routing.reasons.length > 0 && (
              <>
                <p className="mt-1 text-[12px] font-semibold">{S.panel.reasons}</p>
                <ul className="list-disc pl-5">
                  {routing.reasons.map((r) => (
                    <li key={r.code}>{S.reasonLabels[r.code] ?? r.labelPl}</li>
                  ))}
                </ul>
              </>
            )}
            {routing.conflicts.length > 0 && (
              <div className="mt-2 border border-brand-error bg-[#fdecea] p-2">
                <p className="text-[12px] font-semibold">{S.panel.conflicts}</p>
                <ul className="list-disc pl-5">
                  {routing.conflicts.map((c) => (
                    <li key={c.code}>{c.labelPl}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <p className="text-brand-steel">{S.panel.noData}</p>
        )}
      </section>

      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <span title={tooltip} className="inline-block">
          <button type="button" className="btn btn-primary" disabled={closed || !canDecide || confirmDisabled || confirming} onClick={() => void confirm()}>
            {S.panel.confirm}
          </button>
        </span>
        <button type="button" className="btn btn-secondary" disabled={closed || !canDecide} onClick={() => setDialog(true)}>
          {S.panel.override}
        </button>
      </div>

      {dialog && (
        <DecisionDialog
          caseId={detail.id}
          onClose={() => setDialog(false)}
          onSaved={(d) => {
            setDialog(false);
            onDetailChange(d);
          }}
          onConflict={onRefetch}
        />
      )}
      {lightbox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70" role="dialog" aria-modal="true">
          <button type="button" className="btn btn-secondary absolute right-6 top-6" onClick={() => setLightbox(false)} autoFocus>
            {S.panel.closeLightbox}
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt={S.panel.photoAlt} className="max-h-[90vh] max-w-[90vw]" />
        </div>
      )}
    </aside>
  );
}
