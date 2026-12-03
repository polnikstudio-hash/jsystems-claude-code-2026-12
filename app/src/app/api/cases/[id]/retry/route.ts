import { retryCaseRequest } from '@/server/api/cases';
import { getPipelineDeps } from '@/server/pipeline/runtime';

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return retryCaseRequest(id, getPipelineDeps());
}
