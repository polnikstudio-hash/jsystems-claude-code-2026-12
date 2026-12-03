import { lookupOrder } from '@/server/api/handlers';
import { toResponse } from '@/server/api/http';
import { getAppDb } from '@/server/db';
import { getProductCards } from '@/server/startup';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const cards = getProductCards();
  return toResponse(lookupOrder(getAppDb(), orderId, (id) => cards.has(id)));
}
