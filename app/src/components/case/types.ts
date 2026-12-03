import type { CaseStatus, CaseType, FinalDecision } from '@/domain/types';

/** Client-side view of GET /api/cases/{id} (ADR-002 CaseDetail). JSON columns may be null. */
export interface CaseDetail {
  id: number;
  displayNo: string;
  type: CaseType;
  reasonCategory: string;
  status: CaseStatus;
  formJson: unknown;
  imageOriginalPath: string | null;
  imageMime: string | null;
  imageAnalysisJson: unknown;
  ruleResultsJson: unknown;
  jevJson: unknown;
  routingJson: unknown;
  finalDecision: FinalDecision | null;
  decisionSource: 'ai' | 'human' | null;
  overrideReason: string | null;
  decidedBusinessDate: string | null;
  businessDate: string;
  createdAt: string;
  messages: {
    id: number;
    seq: number;
    role: 'assistant' | 'user';
    uiMessage: unknown;
    proposalVersion: number | null;
  }[];
  latestProposal: {
    version: number;
    decision: string;
    route: string;
    markdown: string;
    knownIssueQuote: string | null;
  } | null;
  confirmAllowed: boolean;
  running: boolean;
  failedStep: { step: string; messagePl: string } | null;
}

export interface CaseListItem {
  id: number;
  displayNo: string;
  createdAt: string;
  type: string;
  model: string;
  reasonCategory: string;
  status: string;
  finalDecision: string | null;
  decisionSource: string | null;
}
