import { consumeStream, convertToModelMessages, createIdGenerator, createUIMessageStream, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type UIMessage, type UIMessageChunk } from 'ai';
import { hasClarification, needsClarification } from '@/domain/analytics-ambiguity';
import { S } from '@/ui/strings.pl';
import { analyticsMessagesRepo } from '../../db';
import { reasoningOptions } from '../models';
import { buildAnalyticsSystem } from './prompt';
import { createAnalyticsTools } from './tools';
import type { AnalyticsDeps, AnalyticsTurn } from './types';

export type { AnalyticsDeps, AnalyticsTurn } from './types';
export { buildAnalyticsSystem } from './prompt';
export { MAX_FAILURES, createAnalyticsTools } from './tools';

/** Server-generated message ids. */
export const newMessageId = createIdGenerator({ prefix: 'msg', size: 16 });

/** Starts a turn: `previousWasClarification` is read structurally from the last assistant message. */
export function newTurn(sessionId: string, userQuestion: string, history: UIMessage[]): AnalyticsTurn {
  const lastUser = history.map((m) => m.role).lastIndexOf('user');
  const previous = history.slice(0, Math.max(lastUser, 0)).findLast((m) => m.role === 'assistant');
  const previousWasClarification = previous ? hasClarification(previous.parts) : false;
  // An ambiguous turn never executes SQL, so its answer is the clarifying question whether or not the
  // model called the tool first.
  const clarification = needsClarification(userQuestion, previousWasClarification);
  return { sessionId, userQuestion, previousWasClarification, failures: 0, lastError: null, retryLimit: false, clarification };
}

/**
 * Text appended by the server when the retry budget is spent (AC-63): fixed wording plus the last
 * error, independent of the model.
 */
export function retryLimitText(lastError: string | null): string {
  return lastError ? `${S.analytics.retryLimit}\n\n${S.analytics.lastError(lastError)}` : S.analytics.retryLimit;
}

/**
 * Streams the analytics reply over `history` (stored messages incl. the new user message) and
 * persists the assistant message when the stream ends (ADR-005 3.1, 3.4).
 */
export async function streamAnalyticsChat(deps: AnalyticsDeps, turn: AnalyticsTurn, history: UIMessage[]): Promise<Response> {
  const onError = (e: unknown) => {
    console.error(`[analytics] session ${turn.sessionId}:`, e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    return S.errors.generic;
  };

  const stream = createUIMessageStream({
    originalMessages: history,
    generateId: newMessageId,
    onError,
    execute: async ({ writer }) => {
      const tools = createAnalyticsTools(deps, turn, (toolCallId, result) => writer.write({ type: 'data-sql-result', id: toolCallId, data: result }));
      const result = streamText({
        model: deps.model,
        system: buildAnalyticsSystem(deps.businessDate),
        messages: await convertToModelMessages(history, { tools, ignoreIncompleteToolCalls: true }),
        tools,
        stopWhen: [isStepCount(6), () => turn.retryLimit],
        maxRetries: 1,
        providerOptions: reasoningOptions(deps.reasoningEffort),
      });

      // Server-owned parts go in just before the final `finish` chunk so they belong to this message.
      let injected = false;
      const inject = (controller: TransformStreamDefaultController<UIMessageChunk>) => {
        if (injected) return;
        injected = true;
        if (turn.clarification) controller.enqueue({ type: 'data-clarification', data: { question: true } });
        if (turn.retryLimit) {
          controller.enqueue({ type: 'text-start', id: 'retry-limit' });
          controller.enqueue({ type: 'text-delta', id: 'retry-limit', delta: retryLimitText(turn.lastError) });
          controller.enqueue({ type: 'text-end', id: 'retry-limit' });
        }
      };
      const withServerParts = new TransformStream<UIMessageChunk, UIMessageChunk>({
        transform(chunk, controller) {
          if (chunk.type === 'finish') inject(controller);
          controller.enqueue(chunk);
        },
        flush: inject,
      });

      writer.write({ type: 'start' });
      writer.merge(toUIMessageStream({ stream: result.stream, sendStart: false, onError }).pipeThrough(withServerParts));
    },
    onEnd: ({ responseMessage }) => {
      if (responseMessage.parts.length === 0) return;
      analyticsMessagesRepo.append(deps.db, turn.sessionId, { role: 'assistant', uiMessage: responseMessage });
    },
  });

  return createUIMessageStreamResponse({ stream, consumeSseStream: consumeStream });
}
