import { DefaultChatTransport, type UIMessage } from 'ai';

/** Sends only the last message; history lives on the server (ADR-002 D-203, TAC-003-03). */
export function createChatTransport(caseId: number, fetchImpl?: typeof fetch) {
  return new DefaultChatTransport<UIMessage>({
    api: `/api/cases/${caseId}/chat`,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    prepareSendMessagesRequest: ({ messages }) => ({ body: { message: messages[messages.length - 1] } }),
  });
}
