import { listCases } from '@/server/api/handlers';
import { toResponse } from '@/server/api/http';
import { getAppDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return toResponse(listCases(getAppDb(), new URL(req.url).searchParams));
}

// POST /api/cases (SSE pipeline) is added with runPipeline once T-02 captures exist.
