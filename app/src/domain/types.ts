/**
 * Shared domain types (ADR-001 §4, ADR-002 §4). Pure TypeScript: no I/O.
 * Zod schemas for data crossing a trust boundary live in ./schemas.
 */

export const CASE_TYPES = ['complaint', 'return'] as const;
export type CaseType = (typeof CASE_TYPES)[number];

export const COMPLAINT_REASONS = [
  'battery issue',
  'connectivity issues',
  'damaged in transport',
  'manufacturing defect',
  'performance issues',
  'screen defect',
] as const;
export const RETURN_REASONS = ['changed mind', 'does not meet expectations', 'wrong item delivered'] as const;
export const REASON_CATEGORIES = [...COMPLAINT_REASONS, ...RETURN_REASONS] as const;
export type ReasonCategory = (typeof REASON_CATEGORIES)[number];

export const CATEGORIES = ['headphones', 'laptop', 'monitor', 'router', 'smartphone', 'smartwatch', 'tablet'] as const;
export type Category = (typeof CATEGORIES)[number];

export const ORDER_STATUSES = ['completed', 'cancelled', 'pending'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export function reasonsFor(type: CaseType): readonly ReasonCategory[] {
  return type === 'complaint' ? COMPLAINT_REASONS : RETURN_REASONS;
}

/** Form data as entered (ADR-001 §4 CaseInput). */
export interface CaseInput {
  type: CaseType;
  reasonCategory: ReasonCategory;
  orderId: number | null;
  selectedProductId: number | null;
  category: string;
  model: string;
  purchaseDate: string; // YYYY-MM-DD
  description: string;
}

export interface OrderItem {
  productId: number;
  name: string;
  category: string;
  quantity: number;
  unitPrice: number;
}

export interface HistoryEntry {
  date: string;
  productId: number;
  productName: string;
  type: CaseType;
  reasonCategory: string;
  source: 'historical' | 'app';
}

export interface OrderSnapshot {
  orderId: number;
  orderDate: string;
  status: OrderStatus;
  customerId: number;
  items: OrderItem[];
  selectedProduct: OrderItem | null;
  customerHistory: HistoryEntry[];
}

export interface ResolvedProduct {
  productId: number;
  name: string;
  category: string;
  /** verified = taken from a found order; unverified = matched by form model name. */
  status: 'verified' | 'unverified';
}

export const KNOWN_ISSUE_CLASSES = ['qualifying', 'excluding', 'info', 'none'] as const;
export type KnownIssueClass = (typeof KNOWN_ISSUE_CLASSES)[number];
export type Remedy = 'repair_or_replace' | 'replace' | 'paid_repair' | null;

export interface IssueWindow {
  purchasedFrom?: string;
  purchasedTo?: string;
}

/** Entry of config/known-issues.json (ADR-001 §3.3). */
export interface KnownIssueConfigEntry {
  productId: number;
  entryId: string;
  classification: KnownIssueClass;
  symptom: string;
  window?: IssueWindow;
  remedy?: Remedy;
}

/** Card entry = config entry + card title and quote from the card file. */
export interface CardEntry extends KnownIssueConfigEntry {
  cardTitle: string;
  quote: string;
}

export const RULE_STATUSES = ['pass', 'fail', 'not_applicable', 'unverified', 'info'] as const;
export type RuleStatus = (typeof RULE_STATUSES)[number];

export type RuleId =
  | 'ORDER_PROVIDED'
  | 'ORDER_FOUND'
  | 'ORDER_STATUS'
  | 'FORM_CONSISTENCY'
  | 'DAYS_SINCE_PURCHASE'
  | 'MONTHS_SINCE_PURCHASE'
  | 'RETURN_WINDOW'
  | 'WARRANTY'
  | 'TRANSPORT_WINDOW'
  | 'PRODUCT_CARD'
  | 'KNOWN_ISSUE_WINDOW'
  | 'CUSTOMER_HISTORY'
  | 'IMAGE_SHOWS_DEVICE';

export interface RuleResult {
  ruleId: RuleId;
  policyRef: string | null;
  hard: boolean;
  status: RuleStatus;
  /** Polish display value, e.g. "15" or "24 mies. i 1 dzień". */
  valuePl: string;
  details?: Record<string, unknown>;
}

export interface RulesOutput {
  results: RuleResult[];
  expectedByRules: 'reject' | null;
  purchaseDate: string;
  purchaseDateVerified: boolean;
  daysSincePurchase: number;
  monthsSincePurchase: { months: number; extraDays: number };
  /** Card entry that applies to this case (null when none or outside its window). */
  applicableEntry: CardEntry | null;
}

export type YesNoUnclear = 'yes' | 'no' | 'unclear';
export type LikelyCause = 'user' | 'transport' | 'manufacturing' | 'wear' | 'unknown' | 'none';
export type SignsOfUse = 'none' | 'minor' | 'clear';

/** Model output of the vision step (ADR-001 §3.6). */
export interface ImageAnalysisCore {
  deviceVisible: boolean;
  matchesDeclaredCategory: YesNoUnclear;
  matchesOrderedProduct: YesNoUnclear | null;
  damagePresent: boolean;
  damageDescription: string;
  likelyCause: LikelyCause;
  signsOfUse: SignsOfUse;
  resaleableAsNew: boolean | null;
  visibleText: string;
  descriptionPl: string;
}

export interface ImageAnalysis extends ImageAnalysisCore {
  model: string;
  promptVariant: string;
  sentWidth: number | null;
  sentHeight: number | null;
  sentBytes: number | null;
  latencyMs?: number;
}

export const JEV_QUESTION_IDS = ['known_issue_match', 'user_caused_damage', 'recommended_decision', 'next_step'] as const;
export type JevQuestionId = (typeof JEV_QUESTION_IDS)[number];

export interface JevJudgment {
  id: JevQuestionId;
  /** boolean for yes/no questions, option key for choice questions. */
  value: boolean | string;
  /** Probability of the selected value (equals confidence). */
  probability: number;
  distribution: Record<string, number>;
  confidence: number;
  threshold: number;
  certain: boolean;
  providerConfidence: number | null;
}

export interface JevOk {
  status: 'ok';
  model: string;
  judgments: JevJudgment[];
  cost: number | null;
  latencyMs: number;
  attempts: number;
}

export interface JevUnavailable {
  status: 'unavailable';
  model: string;
  errors: string[];
  latencyMs: number;
  attempts: number;
}

export type JevResult = JevOk | JevUnavailable;

export type Thresholds = Record<JevQuestionId, number>;

export const ROUTES = ['auto', 'human', 'more_info'] as const;
export type Route = (typeof ROUTES)[number];

export type ReasonCode =
  | 'NO_ORDER'
  | 'ORDER_NOT_FOUND'
  | 'ORDER_NOT_COMPLETED'
  | 'FORM_MISMATCH'
  | 'JEV_UNAVAILABLE'
  | 'LOW_CONFIDENCE'
  | 'JEV_NEXT_STEP_HUMAN'
  | 'PARTIAL_REFUND'
  | 'TRANSPORT_LATE'
  | 'WRONG_ITEM_UNCONFIRMED'
  | 'WARRANTY_NO_KNOWN_ISSUE'
  | 'INJECTION_SUSPECTED'
  | 'AGENT_CONFLICT'
  | 'NO_AUTOMATIC_RULE'
  | 'JEV_VS_RULES'
  | 'IMAGE_NO_DEVICE'
  | 'IMAGE_OTHER_DEVICE'
  | 'JEV_ASK_INFO'
  | 'HARD_RULE'
  | 'AUTO_RULE';

export type ConflictCode = 'JEV_VS_HARD_RULE' | 'JEV_VS_RULES' | 'AGENT_CONTRADICTION';

export interface Reason {
  code: ReasonCode;
  labelPl: string;
}

export interface Conflict {
  code: ConflictCode;
  labelPl: string;
}

export interface RoutingResult {
  route: Route;
  expectedDecision: 'accept' | 'reject' | null;
  reasons: Reason[];
  conflicts: Conflict[];
  missingInfo: string[];
  partialRefundSuggested: boolean;
}

export const PROPOSAL_DECISIONS = ['accept', 'reject', 'partial_refund', 'needs_human', 'needs_info'] as const;
export type ProposalDecision = (typeof PROPOSAL_DECISIONS)[number];

export const FINAL_DECISIONS = ['accept', 'reject', 'partial_refund'] as const;
export type FinalDecision = (typeof FINAL_DECISIONS)[number];

/** Model output of the proposal step (ADR-001 §3.9). */
export interface ProposalDraft {
  decision: ProposalDecision;
  headlinePl: string;
  justificationPl: string;
  citedRuleIds: string[];
  knownIssueQuote: string | null;
  conflictsPl: string[];
  nextStepsPl: string[];
  missingInfoPl: string[];
  injectionSuspected: boolean;
}

export interface CaseProposal {
  version: number;
  decision: ProposalDecision;
  route: Route;
  markdown: string;
  citedRuleIds: string[];
  knownIssueQuote: string | null;
  conflicts: Conflict[];
  source: 'pipeline' | 'chat_revision';
  model: string;
  promptVariant: 'agent-return' | 'agent-complaint' | 'chat';
  createdAt: string;
}

export const CASE_STATUSES = ['analysing', 'analysis_error', 'to_decide', 'closed'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const PIPELINE_STEPS = ['image', 'rules', 'jev', 'agent'] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];
