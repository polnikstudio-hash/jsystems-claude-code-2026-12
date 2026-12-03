'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CASE_STATUSES, CASE_TYPES } from '@/domain/types';
import { S, formatDatePl } from '@/ui/strings.pl';
import type { CaseListItem } from '../case/types';
import { StatusBadge } from './StatusBadge';

export const PAGE_SIZE = 50;

interface Props {
  items: CaseListItem[];
  total: number;
  page: number;
  status: string;
  type: string;
}

function href(params: { status: string; type: string; page: number }) {
  const q = new URLSearchParams();
  if (params.status) q.set('status', params.status);
  if (params.type) q.set('type', params.type);
  if (params.page > 1) q.set('page', String(params.page));
  const s = q.toString();
  return s ? `/cases?${s}` : '/cases';
}

export function CasesTable({ items, total, page, status, type }: Props) {
  const router = useRouter();
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const th = 'border-b-2 border-brand-primary px-3 py-2 text-left font-semibold text-brand-primary';
  const td = 'border-b border-[#e3e6eb] px-3 py-2';

  return (
    <div>
      <div role="search" aria-label={S.list.filterLabel} className="mb-4 flex items-end gap-4">
        <label className="block">
          <span className="mb-1 block font-semibold">{S.list.filterStatus}</span>
          <select
            className="field-input"
            value={status}
            onChange={(e) => router.push(href({ status: e.target.value, type, page: 1 }))}
          >
            <option value="">{S.list.all}</option>
            {CASE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {S.status[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block font-semibold">{S.list.filterType}</span>
          <select
            className="field-input"
            value={type}
            onChange={(e) => router.push(href({ status, type: e.target.value, page: 1 }))}
          >
            <option value="">{S.list.all}</option>
            {CASE_TYPES.map((t) => (
              <option key={t} value={t}>
                {S.caseType[t]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {items.length === 0 ? (
        <div className="border border-[#c8ced6] p-8 text-center">
          <p className="mb-2 text-[16px] font-semibold">{S.list.empty}</p>
          <Link href="/" className="text-brand-accent underline">
            {S.list.emptyLink}
          </Link>
        </div>
      ) : (
        <table className="w-full">
          <thead>
            <tr>
              {(['id', 'createdAt', 'type', 'model', 'reason', 'status', 'decision', 'source'] as const).map((c) => (
                <th key={c} className={th}>
                  {S.list.columns[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr
                key={c.id}
                className="cursor-pointer hover:bg-bg-light"
                tabIndex={0}
                onClick={() => router.push(`/cases/${c.id}`)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') router.push(`/cases/${c.id}`);
                }}
              >
                <td className={td}>
                  <Link href={`/cases/${c.id}`} className="font-semibold text-brand-accent" onClick={(e) => e.stopPropagation()}>
                    {c.displayNo}
                  </Link>
                </td>
                <td className={td}>{formatDatePl(c.createdAt)}</td>
                <td className={td}>{S.caseType[c.type] ?? c.type}</td>
                <td className={td}>{c.model}</td>
                <td className={td}>{S.reasons[c.reasonCategory] ?? c.reasonCategory}</td>
                <td className={td}>
                  <StatusBadge status={c.status} />
                </td>
                <td className={td}>{c.finalDecision ? (S.finalDecision[c.finalDecision] ?? c.finalDecision) : ''}</td>
                <td className={td}>{c.decisionSource ? (S.source[c.decisionSource] ?? c.decisionSource) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {pages > 1 && (
        <nav className="mt-4 flex items-center gap-4">
          {page > 1 && (
            <Link href={href({ status, type, page: page - 1 })} className="text-brand-accent underline">
              {S.list.prev}
            </Link>
          )}
          <span>{S.list.pageOf(page, pages)}</span>
          {page < pages && (
            <Link href={href({ status, type, page: page + 1 })} className="text-brand-accent underline">
              {S.list.next}
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
