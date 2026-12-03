import { metaResponse } from '@/server/api/handlers';
import { getEnv } from '@/server/env';

export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(metaResponse(getEnv().BUSINESS_DATE), { headers: { 'Cache-Control': 'no-store' } });
}