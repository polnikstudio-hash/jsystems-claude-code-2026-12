import { toResponse } from '@/server/api/http';
import { getAppDb } from '@/server/db';
import { overrideStats } from '@/server/stats/override-stats';

export const dynamic = 'force-dynamic';

export function GET() {
  return toResponse({ status: 200, body: overrideStats(getAppDb()) });
}
