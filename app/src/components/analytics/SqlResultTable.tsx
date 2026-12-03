'use client';

import { useId, useState } from 'react';
import { S } from '@/ui/strings.pl';
import type { SqlResultData } from './types';

const th = 'border-b-2 border-brand-primary px-3 py-2 text-left font-semibold text-brand-primary';
const td = 'border-b border-[#e3e6eb] px-3 py-2';

/** Table and "Pokaż SQL" toggle, rendered only from a `data-sql-result` payload (ADR-005 D-502). */
export function SqlResultTable({ result }: { result: SqlResultData }) {
  const [showSql, setShowSql] = useState(false);
  const sqlId = useId();

  return (
    <div className="mt-3">
      {result.rows.length === 0 ? (
        <p className="text-brand-steel">{S.analytics.noRows}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                {result.columns.map((c, i) => (
                  <th key={i} className={th}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} className={td}>
                      {cell === null ? '' : String(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result.truncated && <p className="mt-2 text-[13px] text-brand-steel">{S.analytics.truncatedNote(result.rowCount)}</p>}
      {result.sqlExecuted && (
        <div className="mt-2">
          <button type="button" className="text-[13px] font-semibold text-brand-accent underline" aria-expanded={showSql} aria-controls={sqlId} onClick={() => setShowSql((v) => !v)}>
            {showSql ? S.analytics.hideSql : S.analytics.showSql}
          </button>
          {showSql && (
            <pre id={sqlId} className="mt-2 overflow-x-auto whitespace-pre-wrap border border-[#c8ced6] bg-bg-light p-3 text-[13px]">
              {result.sqlExecuted}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
