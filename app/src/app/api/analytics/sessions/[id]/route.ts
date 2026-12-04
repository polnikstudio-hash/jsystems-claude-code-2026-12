import { handleGetSession } from '@/server/ai/analytics/handler';
import { getAppDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handleGetSession(id, { db: getAppDb() });
}
