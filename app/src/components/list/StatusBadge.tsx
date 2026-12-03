import { S } from '@/ui/strings.pl';

const COLORS: Record<string, string> = {
  analysing: 'bg-brand-accent',
  analysis_error: 'bg-brand-error',
  to_decide: 'bg-brand-primary',
  closed: 'bg-brand-green-dark',
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-block rounded-sm px-2 py-0.5 text-[12px] font-semibold text-white ${COLORS[status] ?? 'bg-brand-steel'}`}>
      {S.status[status] ?? status}
    </span>
  );
}
