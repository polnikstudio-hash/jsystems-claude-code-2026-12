import { createCaseRequest } from '@/server/api/cases';
import { listCases } from '@/server/api/handlers';
import { toResponse } from '@/server/api/http';
import { getAppDb } from '@/server/db';
import { getPipelineDeps } from '@/server/pipeline/runtime';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return toResponse(listCases(getAppDb(), new URL(req.url).searchParams));
}

export function POST(req: Request) {
  return createCaseRequest(req, getPipelineDeps());
}
