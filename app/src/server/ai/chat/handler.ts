import type { UIMessage } from 'ai';
import { z } from 'zod';
import { MAX_CHAT_CHARS } from '@/domain/schemas/api';
import { S } from '@/ui/strings.pl';
import { apiError, parseId, type ApiResult } from '../../api/handlers';
import { readJson, toResponse } from '../../api/http';
import { casesRepo, messagesRepo } from '../../db';
import { newMessageId, streamCaseChat } from '.';
import type { ChatDeps } from './types';

const bodySchema = z.object({
  message: z.object({
    role: z.literal('user'),
    parts: z.array(z.object({ type: z.string() }).loose()),
  }),
});

function failure(r: ApiResult): Response {
  return toResponse(r);
}

/** Text of the user message: all text parts joined (other part types are ignored). */
function textOf(parts: { type: string; text?: unknown }[]): string {
  return parts
    .filter((p) => p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
    .trim();
}

/** `POST /api/cases/{id}/chat` (ADR-002 §5): 404, 409, 400, otherwise a UI message stream. */
export async function handleChatRequest(rawId: string, req: Request, deps: ChatDeps): Promise<Response> {
  const id = parseId(rawId);
  const row = id === null ? null : casesRepo.get(deps.db, id);
  if (!row) return failure(apiError(404, 'CASE_NOT_FOUND', S.errors.caseNotFound));
  if (row.status !== 'to_decide') {
    return row.status === 'closed'
      ? failure(apiError(409, 'CASE_CLOSED', S.errors.caseClosed))
      : failure(apiError(409, 'CASE_NOT_READY', S.errors.caseNotReady));
  }

  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return failure(apiError(400, 'VALIDATION', S.errors.chatMessageInvalid, { message: S.errors.chatMessageInvalid }));
  const text = textOf(parsed.data.message.parts as { type: string; text?: unknown }[]);
  if (text === '') return failure(apiError(400, 'VALIDATION', S.errors.chatMessageEmpty, { message: S.errors.chatMessageEmpty }));
  if (text.length > MAX_CHAT_CHARS) return failure(apiError(400, 'VALIDATION', S.errors.chatMessageTooLong, { message: S.errors.chatMessageTooLong }));

  // Persist the user message before streaming. A retry after a failed turn re-sends the same last
  // message: do not store it twice.
  let stored = messagesRepo.list(deps.db, row.id);
  const last = stored.at(-1);
  const lastText = last?.role === 'user' ? textOf((last.uiMessage as UIMessage).parts as { type: string; text?: unknown }[]) : null;
  if (lastText !== text) {
    messagesRepo.append(deps.db, row.id, {
      role: 'user',
      uiMessage: { id: newMessageId(), role: 'user', parts: [{ type: 'text', text }] } satisfies UIMessage,
    });
    stored = messagesRepo.list(deps.db, row.id);
  }

  return streamCaseChat(
    deps,
    row.id,
    stored.map((m) => m.uiMessage as UIMessage),
  );
}
