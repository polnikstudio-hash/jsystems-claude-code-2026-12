import { notFound } from 'next/navigation';
import { CaseView } from '@/components/case/CaseView';
import type { CaseDetail } from '@/components/case/types';
import { caseDetail } from '@/server/api/handlers';
import { getAppDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = caseDetail(getAppDb(), id);
  if (r.status !== 200) notFound();
  return <CaseView initial={r.body as CaseDetail} />;
}
