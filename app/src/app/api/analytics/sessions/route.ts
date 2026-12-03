import { handleCreateSession } from '@/server/ai/analytics/handler';
import { getAnalyticsDeps } from '@/server/ai/analytics/runtime';

export const dynamic = 'force-dynamic';

export function POST() {
  return handleCreateSession(getAnalyticsDeps());
}
