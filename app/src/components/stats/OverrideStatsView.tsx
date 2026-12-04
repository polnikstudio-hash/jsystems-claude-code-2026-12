import Link from 'next/link';
import type { OverrideBreakdownRow, OverrideStats } from '@/server/stats/override-stats';
import { S, formatPercent } from '@/ui/strings.pl';

type BreakdownKind = 'type' | 'reason' | 'product';

const th = 'border-b-2 border-brand-primary px-3 py-2 text-left font-semibold text-brand-primary';
const td = 'border-b border-[#e3e6eb] px-3 py-2';

function keyLabel(kind: BreakdownKind, key: string | null): string {
  if (key === null) return S.stats.noProduct;
  if (kind === 'type') return S.caseType[key] ?? key;
  if (kind === 'reason') return S.reasons[key as keyof typeof S.reasons] ?? key;
  return key;
}

function Breakdown({ title, kind, rows }: { title: string; kind: BreakdownKind; rows: OverrideBreakdownRow[] }) {
  const c = S.stats.columns;
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-[20px] font-semibold">{title}</h2>
      <table className="w-full">
        <thead>
          <tr>
            <th className={th}>{c.key}</th>
            <th className={th}>{c.closed}</th>
            <th className={th}>{c.confirmedAi}</th>
            <th className={th}>{c.overridden}</th>
            <th className={th}>{c.humanSame}</th>
            <th className={th}>{c.humanOnly}</th>
            <th className={th}>{c.share}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key ?? ''}>
              <td className={td}>{keyLabel(kind, r.key)}</td>
              <td className={td}>{r.closed}</td>
              <td className={td}>{r.confirmedAi}</td>
              <td className={td}>{r.overridden}</td>
              <td className={td}>{r.humanSame}</td>
              <td className={td}>{r.humanOnly}</td>
              <td className={td}>{formatPercent(r.overrideShare)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function OverrideStatsView({ stats }: { stats: OverrideStats }) {
  const { totals } = stats;
  if (totals.closed === 0) {
    return (
      <div className="border border-[#c8ced6] p-8 text-center">
        <p className="text-[16px] font-semibold">{S.stats.empty}</p>
      </div>
    );
  }
  const rc = S.stats.reasonColumns;
  return (
    <div>
      <p className="mb-6 text-[16px]">{S.stats.summary(totals.closed, totals.overridden, formatPercent(totals.overrideShare))}</p>
      <Breakdown title={S.stats.byType} kind="type" rows={stats.byType} />
      <Breakdown title={S.stats.byReason} kind="reason" rows={stats.byReason} />
      <Breakdown title={S.stats.byProduct} kind="product" rows={stats.byProduct} />

      <section>
        <h2 className="mb-3 text-[20px] font-semibold">{S.stats.reasonsTitle}</h2>
        {stats.reasons.length === 0 ? (
          <p>{S.stats.noReasons}</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>{rc.case}</th>
                <th className={th}>{rc.product}</th>
                <th className={th}>{rc.aiDecision}</th>
                <th className={th}>{rc.finalDecision}</th>
                <th className={th}>{rc.reason}</th>
              </tr>
            </thead>
            <tbody>
              {stats.reasons.map((r) => (
                <tr key={r.caseId}>
                  <td className={td}>
                    <Link href={`/cases/${r.caseId}`} className="font-semibold text-brand-accent" aria-label={S.stats.openCase(r.displayNo)}>
                      {r.displayNo}
                    </Link>
                  </td>
                  <td className={td}>{r.product ?? S.stats.noProduct}</td>
                  <td className={td}>{r.aiDecision ? (S.finalDecision[r.aiDecision] ?? r.aiDecision) : ''}</td>
                  <td className={td}>{r.finalDecision ? (S.finalDecision[r.finalDecision] ?? r.finalDecision) : ''}</td>
                  <td className={td}>{r.reason ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
