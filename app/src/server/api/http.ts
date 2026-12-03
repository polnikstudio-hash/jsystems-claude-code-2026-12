import type { ApiResult } from './handlers';

export function toResponse(r: ApiResult): Response {
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}