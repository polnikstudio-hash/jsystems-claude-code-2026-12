import { caseDetail } from '@/server/api/handlers';
import { toResponse } from '@/server/api/http';
import { getAppDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return toResponse(caseDetail(getAppDb(), id));
}
