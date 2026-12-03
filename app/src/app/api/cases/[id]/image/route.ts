import { caseImage } from '@/server/api/handlers';
import { toResponse } from '@/server/api/http';
import { getAppDb } from '@/server/db';
import { getEnv } from '@/server/env';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = caseImage(getAppDb(), getEnv().UPLOADS_DIR, id);
  if ('bytes' in r) {
    return new Response(new Uint8Array(r.bytes), {
      headers: { 'Content-Type': r.mime, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
    });
  }
  return toResponse(r);
}
