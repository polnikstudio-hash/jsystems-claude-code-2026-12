import { DefaultChatTransport } from 'ai';
import type { AnalyticsUIMessage } from './types';

/** Sends the session id and only the last message; history lives on the server (ADR-005 5). */
export function createAnalyticsTransport(sessionId: string, fetchImpl?: typeof fetch) {
  return new DefaultChatTransport<AnalyticsUIMessage>({
    api: '/api/analytics/chat',
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    prepareSendMessagesRequest: ({ messages }) => ({ body: { sessionId, message: messages[messages.length - 1] } }),
  });
}
