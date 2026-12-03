import type { Thresholds } from '@/domain/types';
import type { LanguageModel } from 'ai';
import type { Db } from '../../db';
import type { ProductCard } from '../../kb';
import type { Policies } from '../../policies';

/** Everything the chat endpoint needs; the model is injectable so tests use a mock (ADR-001 §3.11). */
export interface ChatDeps {
  db: Db;
  model: LanguageModel;
  modelId: string;
  reasoningEffort: string;
  cards: Map<number, ProductCard>;
  policies: Policies;
  /** Jev thresholds, used by the revision check (ADR-001 §3.8). */
  thresholds: Thresholds;
  /** Diagnostics sink (time to first text delta); defaults to console.info. */
  log?: (message: string) => void;
}

/** State shared between the tools and the stream finish handler within one turn. */
export interface ChatTurnState {
  /** Proposal version accepted by `submit_revised_proposal` during this turn. */
  acceptedVersion: number | null;
}
