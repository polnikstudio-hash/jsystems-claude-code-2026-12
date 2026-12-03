import type { CaseInput, ImageAnalysis, JevResult, OrderSnapshot, RoutingResult, RulesOutput } from '@/domain/types';
import { productsRepo, proposalsRepo, type CaseRow, type Db } from '../../db';
import type { ProductCard } from '../../kb';
import type { Policies } from '../../policies';
import { buildFactsMarkdown, type CaseContext } from '../facts';
import { fillTemplate, readPrompt } from '../prompts';

/** Rebuilds the model-facing case context from the stored case (never contains the customer name). */
export function caseContextFromRow(db: Db, row: CaseRow, cards: Map<number, ProductCard>): CaseContext {
  const rules = row.ruleResultsJson as RulesOutput;
  const snapshot = (row.orderSnapshotJson as OrderSnapshot | null) ?? null;
  const productName = snapshot?.selectedProduct?.name ?? (row.productId != null ? (productsRepo.get(db, row.productId)?.name ?? null) : null);
  const card = row.productId != null ? (cards.get(row.productId)?.entry ?? null) : null;
  return {
    caseInput: row.formJson as CaseInput,
    snapshot,
    productName,
    cardEntry: rules.applicableEntry ?? card,
    image: (row.imageAnalysisJson as ImageAnalysis | null) ?? null,
    rules,
    jev: (row.jevJson as JevResult | null) ?? null,
    routing: (row.routingJson as RoutingResult | null) ?? null,
    businessDate: row.businessDate,
  };
}

/** System prompt: `prompts/chat.md` + both policies + full case context + the latest proposal. */
export function buildChatSystem(db: Db, row: CaseRow, cards: Map<number, ProductCard>, policies: Policies): string {
  const latest = proposalsRepo.latest(db, row.id);
  const context = [
    buildFactsMarkdown(caseContextFromRow(db, row, cards)),
    '',
    `## Current proposal (version ${latest?.version ?? 0}; decision ${latest?.decision ?? 'none'}; route ${latest?.route ?? 'none'})`,
    latest?.markdown ?? '(none)',
  ].join('\n');
  return fillTemplate(readPrompt('chat.md'), {
    policies: [policies.complaintsText, policies.returnsText].join('\n\n'),
    caseContext: context,
  });
}
