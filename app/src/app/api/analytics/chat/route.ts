import { handleAnalyticsChat } from '@/server/ai/analytics/handler';
import { getAnalyticsDeps } from '@/server/ai/analytics/runtime';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  return handleAnalyticsChat(req, getAnalyticsDeps());
}
