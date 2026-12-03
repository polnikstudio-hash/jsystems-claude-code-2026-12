import { S, formatDatePl } from '@/ui/strings.pl';
import type { CaseDetail } from '../case/types';

export function FinalDecisionBox({ detail }: { detail: CaseDetail }) {
  return (
    <div className="mb-4 border-2 border-brand-primary bg-bg-light p-4" data-testid="final-decision">
      <h2 className="mb-2 text-[16px] font-semibold">{S.panel.finalDecision}</h2>
      <p className="text-[18px] font-bold text-brand-primary">
        {detail.finalDecision ? S.finalDecision[detail.finalDecision] : ''}
      </p>
      <dl className="mt-2 space-y-1">
        <div className="flex gap-2">
          <dt className="font-semibold">{S.panel.decidedBy}:</dt>
          <dd>{detail.decisionSource ? S.source[detail.decisionSource] : ''}</dd>
        </div>
        {detail.overrideReason && (
          <div className="flex gap-2">
            <dt className="font-semibold">{S.panel.reason}:</dt>
            <dd>{detail.overrideReason}</dd>
          </div>
        )}
        {detail.decidedBusinessDate && (
          <div className="flex gap-2">
            <dt className="font-semibold">{S.panel.decidedAt}:</dt>
            <dd>{formatDatePl(detail.decidedBusinessDate)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
