import { consumeStream, convertToModelMessages, createIdGenerator, isStepCount, streamText, type UIMessage } from 'ai';
import { S } from '@/ui/strings.pl';
import { casesRepo, messagesRepo } from '../../db';
import { createChatTools } from '../../tools';
import { reasoningOptions } from '../models';
import { buildChatSystem } from './prompt';
import type { ChatDeps, ChatTurnState } from './types';

export type { ChatDeps, ChatTurnState } from './types';
export { buildChatSystem } from './prompt';

/** Server-generated message ids (ADR-002 D-203). */
export const newMessageId = createIdGenerator({ prefix: 'msg', size: 16 });

/**
 * Streams the agent reply for `caseId` over `history` (stored messages incl. the new user message) and
 * persists the assistant message when the stream ends (ADR-001 §3.11, ADR-002 D-203).
 */
export async function streamCaseChat(deps: ChatDeps, caseId: number, history: UIMessage[]): Promise<Response> {
  const log = deps.log ?? ((m: string) => console.info(m));
  const row = casesRepo.get(deps.db, caseId);
  if (!row) throw new Error(`Case ${caseId} not found`);

  const state: ChatTurnState = { acceptedVersion: null };
  const tools = createChatTools(deps, caseId, state);
  const started = Date.now();
  let firstDelta = false;

  const result = streamText({
    model: deps.model,
    system: buildChatSystem(deps.db, row, deps.cards, deps.policies),
    messages: await convertToModelMessages(history, { tools, ignoreIncompleteToolCalls: true }),
    tools,
    stopWhen: isStepCount(5),
    maxRetries: 1,
    providerOptions: reasoningOptions(deps.reasoningEffort),
    onChunk: ({ chunk }) => {
      if (!firstDelta && chunk.type === 'text-delta') {
        firstDelta = true;
        log(`[chat] case ${caseId} first text delta after ${Date.now() - started} ms`);
      }
    },
  });

  return result.toUIMessageStreamResponse({
    originalMessages: history,
    generateMessageId: newMessageId,
    consumeSseStream: consumeStream,
    onError: (e) => {
      console.error(`[chat] case ${caseId}:`, e instanceof Error ? `${e.name}: ${e.message}` : String(e));
      return S.errors.generic;
    },
    onEnd: ({ responseMessage }) => {
      if (responseMessage.parts.length === 0) return;
      messagesRepo.append(deps.db, caseId, { role: 'assistant', uiMessage: responseMessage, proposalVersion: state.acceptedVersion });
    },
  });
}
