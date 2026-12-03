import type { CaseStatus, CaseType, FinalDecision, ProposalDecision, Route } from '@/domain/types';

/** Row of `cases` (camelCase). JSON columns are `unknown`; callers validate them (Zod). */
export interface CaseRow {
  id: number;
  type: CaseType;
  reasonCategory: string;
  orderId: number | null;
  productId: number | null;
  customerId: number | null;
  formJson: unknown;
  orderSnapshotJson: unknown;
  imageOriginalPath: string | null;
  imageMime: string | null;
  imageBytes: number | null;
  imageAnalysisJson: unknown;
  ruleResultsJson: unknown;
  jevJson: unknown;
  routingJson: unknown;
  injectionFlag: boolean;
  status: CaseStatus;
  pipelineJson: unknown;
  finalDecision: FinalDecision | null;
  decisionSource: 'ai' | 'human' | null;
  overrideReason: string | null;
  decidedProposalVersion: number | null;
  aiDecision: string | null;
  businessDate: string;
  decidedBusinessDate: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export type CaseRowColumns = Omit<CaseRow, 'id'>;

/** Required: type, reasonCategory, formJson, status, businessDate. Everything else defaults to null/false. */
export type NewCaseRow = Pick<CaseRow, 'type' | 'reasonCategory' | 'formJson' | 'status' | 'businessDate'> &
  Partial<Omit<CaseRowColumns, 'type' | 'reasonCategory' | 'formJson' | 'status' | 'businessDate' | 'createdAt' | 'updatedAt'>>;

export interface DecideInput {
  finalDecision: FinalDecision;
  decisionSource: 'ai' | 'human';
  overrideReason: string | null;
  decidedProposalVersion: number | null;
  aiDecision: string | null;
  decidedBusinessDate: string;
  expectStatus: 'to_decide';
}

export interface CaseListFilter {
  status?: CaseStatus;
  type?: CaseType;
  /** 1-based, 50 per page. */
  page?: number;
}

export interface NewProposalRow {
  decision: ProposalDecision;
  route: Route;
  markdown: string;
  citedRuleIds: unknown;
  knownIssueQuote: string | null;
  conflicts: unknown;
  source: 'pipeline' | 'chat_revision';
  model: string;
  promptVariant: 'agent-return' | 'agent-complaint' | 'chat';
  createdAt?: string;
}

export interface ProposalRow extends Omit<NewProposalRow, 'createdAt'> {
  id: number;
  caseId: number;
  version: number;
  createdAt: string;
}

export interface NewMessage {
  role: 'assistant' | 'user';
  uiMessage: unknown;
  proposalVersion?: number | null;
}

export interface MessageRow {
  id: number;
  caseId: number;
  seq: number;
  role: 'assistant' | 'user';
  uiMessage: unknown;
  proposalVersion: number | null;
  createdAt: string;
}
