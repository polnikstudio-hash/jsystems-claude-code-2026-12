import { handleChatRequest } from '@/server/ai/chat/handler';
import { getChatDeps } from '@/server/ai/chat/runtime';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handleChatRequest(id, req, getChatDeps());
}
