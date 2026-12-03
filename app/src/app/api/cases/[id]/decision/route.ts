import { decideCase } from '@/server/api/handlers';
import { readJson, toResponse } from '@/server/api/http';
import { getAppDb } from '@/server/db';
import { getEnv } from '@/server/env';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return toResponse(decideCase(getAppDb(), id, await readJson(req), getEnv().BUSINESS_DATE));
}
