import { tool } from 'ai';
import { z } from 'zod';
import { renderFirstMessage } from '@/domain/proposal/render';
import { evaluateRevision } from '@/domain/proposal/revision';
import { PROPOSAL_DECISIONS, type CaseType, type JevResult, type ProposalDecision, type RoutingResult, type RulesOutput } from '@/domain/types';
import { S } from '@/ui/strings.pl';
import type { ChatDeps, ChatTurnState } from '../ai/chat/types';
import { casesRepo, ordersRepo, proposalsRepo } from '../db';
import { searchProductCards } from '../kb';

const MAX_HISTORY = 20;
const MAX_MATCH_CHARS = 1500;

/**
 * The four chat tools (ADR-001 §3.11). Three are read-only and never return customer names or past
 * decisions; `submit_revised_proposal` is the only writer and only adds a version to `caseId`.
 */
export function createChatTools(deps: ChatDeps, caseId: number, state: ChatTurnState) {
  const { db } = deps;

  return {
    get_order: tool({
      description: 'Look up an order by number: order date, status and items with product names (no customer name).',
      inputSchema: z.object({ orderId: z.number().int().positive() }),
      execute: async ({ orderId }) => {
        const snap = ordersRepo.getSnapshot(db, orderId, {});
        if (!snap) return { found: false as const };
        return {
          found: true as const,
          orderId: snap.orderId,
          orderDate: snap.orderDate,
          status: snap.status,
          customerId: snap.customerId,
          items: snap.items.map((i) => ({ productId: i.productId, name: i.name, category: i.category, quantity: i.quantity })),
        };
      },
    }),

    get_customer_history: tool({
      description: 'Earlier complaints and returns of a customer (date, product, type, reason category). No names or past decisions.',
      inputSchema: z.object({ customerId: z.number().int().positive() }),
      execute: async ({ customerId }) => {
        const history = ordersRepo.customerHistory(db, customerId, caseId);
        return {
          total: history.length,
          earlierCases: history.slice(0, MAX_HISTORY).map((h) => ({ date: h.date, productName: h.productName, type: h.type, reasonCategory: h.reasonCategory })),
        };
      },
    }),

    search_product_cards: tool({
      description: 'Search product cards by keywords; returns up to 3 cards with title and the matched section text.',
      inputSchema: z.object({ query: z.string().min(1).max(200) }),
      execute: async ({ query }) => ({
        results: searchProductCards(deps.cards, query, 3).map((h) => ({ productId: h.productId, title: h.title, matchedText: h.matchedText.slice(0, MAX_MATCH_CHARS) })),
      }),
    }),

    submit_revised_proposal: tool({
      description:
        'Submit a revised proposal for THIS case when the support agent gave new facts. Validated by code: it may be rejected (then state the reason and keep the current proposal).',
      inputSchema: z.object({
        decision: z.enum(PROPOSAL_DECISIONS),
        justificationPl: z.string().min(1).max(4000),
        citedRuleIds: z.array(z.string().max(20)).max(12),
      }),
      execute: async (input) => submitRevision(deps, caseId, state, input),
    }),
  };
}

export type ChatTools = ReturnType<typeof createChatTools>;

type RevisionToolResult =
  | { status: 'accepted'; version: number; decision: ProposalDecision; route: string; advisory: boolean; notePl: string }
  | { status: 'rejected'; reasonPl: string };

function submitRevision(
  deps: ChatDeps,
  caseId: number,
  state: ChatTurnState,
  input: { decision: ProposalDecision; justificationPl: string; citedRuleIds: string[] },
): RevisionToolResult {
  const { db } = deps;
  const own = !db.isTransaction;
  if (own) db.exec('BEGIN IMMEDIATE');
  try {
    // Re-read inside the transaction: the case may have been closed since the request started.
    const row = casesRepo.get(db, caseId);
    if (!row) throw new Error(`Case ${caseId} not found`);
    const currentRouting = row.routingJson as RoutingResult;
    const outcome = evaluateRevision(
      {
        status: row.status,
        caseType: row.type as CaseType,
        reasonCategory: row.reasonCategory,
        rules: row.ruleResultsJson as RulesOutput,
        routing: currentRouting,
        validRuleIds: deps.policies.ruleIds,
        jev: row.jevJson as JevResult | null,
        thresholds: deps.thresholds,
      },
      input,
    );
    if (!outcome.accepted) {
      if (own) db.exec('COMMIT');
      return { status: 'rejected', reasonPl: outcome.reasonPl };
    }
    const { guarded } = outcome;
    const version = proposalsRepo.insert(db, caseId, {
      decision: guarded.decision,
      route: guarded.routing.route,
      markdown: renderFirstMessage(guarded, { revision: true }),
      citedRuleIds: guarded.citedRuleIds,
      knownIssueQuote: guarded.knownIssue?.quote ?? null,
      conflicts: guarded.routing.conflicts,
      source: 'chat_revision',
      model: deps.modelId,
      promptVariant: 'chat',
    });
    if (guarded.routing.route !== currentRouting.route) casesRepo.update(db, caseId, { routingJson: guarded.routing });
    if (own) db.exec('COMMIT');
    state.acceptedVersion = version;
    return {
      status: 'accepted',
      version,
      decision: guarded.decision,
      route: guarded.routing.route,
      advisory: outcome.advisory,
      notePl: outcome.advisory ? S.chatRevision.advisoryNote : S.chatRevision.appliedNote,
    };
  } catch (e) {
    if (own) db.exec('ROLLBACK');
    throw e;
  }
}
