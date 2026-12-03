import type { Mismatch } from '@/domain/form/mismatch';
import { formatDatePl, S } from '@/ui/strings.pl';

function show(m: Mismatch, v: string): string {
  if (m.field === 'purchaseDate') return formatDatePl(v);
  if (m.field === 'category') return S.categories[v] ?? v;
  return v;
}

export function MismatchWarnings({ mismatches }: { mismatches: Mismatch[] }) {
  if (mismatches.length === 0) return null;
  return (
    <div role="status" className="border border-brand-green-dark bg-bg-light p-3" data-testid="mismatch-warnings">
      <p className="font-semibold text-brand-primary">{S.form.mismatchTitle}</p>
      <ul className="list-disc pl-5">
        {mismatches.map((m) => (
          <li key={m.field}>
            {S.form.mismatchLine(S.form.mismatchFields[m.field], show(m, m.form), show(m, m.order))}
          </li>
        ))}
      </ul>
    </div>
  );
}
