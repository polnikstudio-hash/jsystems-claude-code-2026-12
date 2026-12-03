import { CasesTable } from '@/components/list/CasesTable';
import type { CaseListItem } from '@/components/case/types';
import { listCases } from '@/server/api/handlers';
import { getAppDb } from '@/server/db';
import { S } from '@/ui/strings.pl';

export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

export default async function CasesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const status = first(sp.status);
  const type = first(sp.type);
  const pageRaw = first(sp.page);
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (type) params.set('type', type);
  if (pageRaw) params.set('page', pageRaw);
  const r = listCases(getAppDb(), params);

  return (
    <section>
      <h1 className="mb-4 text-[30px] font-light">{S.list.title}</h1>
      {r.status === 200 ? (
        <CasesTable
          items={(r.body as { items: CaseListItem[] }).items}
          total={(r.body as { total: number }).total}
          page={Number(pageRaw) > 0 ? Number(pageRaw) : 1}
          status={status}
          type={type}
        />
      ) : (
        <p role="alert" className="text-brand-error">
          {S.list.loadError}
        </p>
      )}
    </section>
  );
}
