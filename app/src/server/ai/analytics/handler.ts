import type { UIMessage } from 'ai';
import { z } from 'zod';
import { S } from '@/ui/strings.pl';
import { apiError, type ApiResult } from '../../api/handlers';
import { readJson, toResponse } from '../../api/http';
import { analyticsMessagesRepo, analyticsSessionsRepo } from '../../db';
import { newMessageId, newTurn, streamAnalyticsChat } from '.';
import type { AnalyticsDeps } from './types';

export const MAX_ANALYTICS_CHARS = 2000;

const bodySchema = z.object({
  sessionId: z.string().min(1),
  message: z.object({
    role: z.literal('user'),
    parts: z.array(z.object({ type: z.string() }).loose()),
  }),
});

const failure = (r: ApiResult): Response => toResponse(r);
const notFound = () => failure(apiError(404, 'SESSION_NOT_FOUND', S.analytics.sessionNotFound));
const invalid = (messagePl: string) => failure(apiError(400, 'VALIDATION', messagePl, { message: messagePl }));

type Parts = { type: string; text?: unknown }[];
const textOf = (parts: Parts): string =>
  parts
    .filter((p) => p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
    .trim();

/** `POST /api/analytics/sessions`: a new chat session (ADR-005 3.1). */
export function handleCreateSession(deps: Pick<AnalyticsDeps, 'db'>): Response {
  return toResponse({ status: 200, body: { sessionId: analyticsSessionsRepo.create(deps.db) } });
}

/** `GET /api/analytics/sessions/{id}`: stored messages, 404 for an unknown session. */
export function handleGetSession(sessionId: string, deps: Pick<AnalyticsDeps, 'db'>): Response {
  if (!analyticsSessionsRepo.exists(deps.db, sessionId)) return notFound();
  const messages = analyticsMessagesRepo.list(deps.db, sessionId).map((m) => ({ seq: m.seq, role: m.role, uiMessage: m.uiMessage, createdAt: m.createdAt }));
  return toResponse({ status: 200, body: { sessionId, messages } });
}

/** `POST /api/analytics/chat` (ADR-005 §5): 400 empty / too long, 404 unknown session, otherwise a UI message stream. */
export async function handleAnalyticsChat(req: Request, deps: AnalyticsDeps): Promise<Response> {
  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return invalid(S.analytics.messageInvalid);
  const { sessionId } = parsed.data;
  const text = textOf(parsed.data.message.parts as Parts);
  if (text === '') return invalid(S.analytics.messageEmpty);
  if (text.length > MAX_ANALYTICS_CHARS) return invalid(S.analytics.messageTooLong);
  if (!analyticsSessionsRepo.exists(deps.db, sessionId)) return notFound();

  // Persist the user message before streaming. A retry after a failed turn re-sends the same last
  // message: do not store it twice.
  let stored = analyticsMessagesRepo.list(deps.db, sessionId);
  const last = stored.at(-1);
  const lastText = last?.role === 'user' ? textOf((last.uiMessage as UIMessage).parts as Parts) : null;
  if (lastText !== text) {
    analyticsMessagesRepo.append(deps.db, sessionId, {
      role: 'user',
      uiMessage: { id: newMessageId(), role: 'user', parts: [{ type: 'text', text }] } satisfies UIMessage,
    });
    stored = analyticsMessagesRepo.list(deps.db, sessionId);
  }
  const history = stored.map((m) => m.uiMessage as UIMessage);
  return streamAnalyticsChat(deps, newTurn(sessionId, text, history), history);
}
