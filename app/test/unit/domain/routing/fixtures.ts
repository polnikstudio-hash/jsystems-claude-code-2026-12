import type {
  CardEntry,
  ImageAnalysisCore,
  JevJudgment,
  JevResult,
  RuleId,
  RuleResult,
  RuleStatus,
  RulesOutput,
  Thresholds,
} from '@/domain/types';
import type { RoutingInput } from '@/domain/routing';
import { normaliseAnswers } from '@/domain/routing/jev';

export const thresholds: Thresholds = {
  known_issue_match: 0.8,
  user_caused_damage: 0.8,
  recommended_decision: 0.8,
  next_step: 0.8,
};

const HARD: Partial<Record<RuleId, string>> = { RETURN_WINDOW: 'RET-1', WARRANTY: 'CMP-1' };

export function rules(statuses: Partial<Record<RuleId, RuleStatus>>, extra: Partial<RulesOutput> = {}): RulesOutput {
  const base: Record<RuleId, RuleStatus> = {
    ORDER_PROVIDED: 'info',
    ORDER_FOUND: 'pass',
    ORDER_STATUS: 'pass',
    FORM_CONSISTENCY: 'pass',
    DAYS_SINCE_PURCHASE: 'info',
    MONTHS_SINCE_PURCHASE: 'info',
    RETURN_WINDOW: 'not_applicable',
    WARRANTY: 'not_applicable',
    TRANSPORT_WINDOW: 'not_applicable',
    PRODUCT_CARD: 'pass',
    KNOWN_ISSUE_WINDOW: 'not_applicable',
    CUSTOMER_HISTORY: 'info',
    IMAGE_SHOWS_DEVICE: 'pass',
    ...statuses,
  };
  const results: RuleResult[] = (Object.keys(base) as RuleId[]).map((ruleId) => ({
    ruleId,
    policyRef: HARD[ruleId] ?? null,
    hard: ruleId in HARD,
    status: base[ruleId],
    valuePl: '',
    details: ruleId === 'FORM_CONSISTENCY' ? { mismatches: [], humanTrigger: base[ruleId] === 'fail' } : undefined,
  }));
  const hardFail = results.some((r) => r.hard && r.status === 'fail');
  return {
    results,
    expectedByRules: hardFail ? 'reject' : null,
    purchaseDate: '2026-06-20',
    purchaseDateVerified: true,
    daysSincePurchase: 11,
    monthsSincePurchase: { months: 0, extraDays: 11 },
    applicableEntry: null,
    ...extra,
  };
}

export function entry(classification: CardEntry['classification'], extra: Partial<CardEntry> = {}): CardEntry {
  return {
    productId: 8,
    entryId: 'e1',
    classification,
    symptom: 'symptom',
    cardTitle: 'Aurix View 27Q',
    quote: 'Do 3 martwych subpikseli miesci sie w normie ISO - nie kwalifikuje sie do reklamacji.',
    ...extra,
  };
}

export function image(extra: Partial<ImageAnalysisCore> = {}): ImageAnalysisCore {
  return {
    deviceVisible: true,
    matchesDeclaredCategory: 'yes',
    matchesOrderedProduct: null,
    damagePresent: false,
    damageDescription: '',
    likelyCause: 'none',
    signsOfUse: 'none',
    resaleableAsNew: true,
    visibleText: '',
    descriptionPl: 'Urządzenie.',
    ...extra,
  };
}

export interface JevSpec {
  kim?: number; // P(true) known_issue_match
  ucd?: number; // P(true) user_caused_damage
  rec?: Record<string, number>;
  next?: Record<string, number>;
}

export function jev(spec: JevSpec = {}): JevResult {
  const judgments: JevJudgment[] = normaliseAnswers(
    {
      known_issue_match: { type: 'boolean', probability: spec.kim ?? 0.05 },
      user_caused_damage: { type: 'boolean', probability: spec.ucd ?? 0.05 },
      recommended_decision: { type: 'choice', probabilities: spec.rec ?? { accept: 0.9, reject: 0.05, partial_refund: 0.05 } },
      next_step: { type: 'choice', probabilities: spec.next ?? { auto: 0.9, human: 0.05, ask_info: 0.05 } },
    },
    thresholds,
    {},
  );
  return { status: 'ok', model: 'typesafe/jev-1.13', judgments, cost: 0.0001, latencyMs: 500, attempts: 1 };
}

export const jevUnavailable: JevResult = {
  status: 'unavailable',
  model: 'typesafe/jev-1.13',
  errors: ['timeout', 'timeout'],
  latencyMs: 40000,
  attempts: 2,
};

export function input(over: Partial<RoutingInput>): RoutingInput {
  return {
    caseType: 'complaint',
    reasonCategory: 'battery issue',
    orderProvided: true,
    rules: rules({ WARRANTY: 'pass' }),
    image: image(),
    jev: jev(),
    injectionSuspected: false,
    thresholds,
    ...over,
  };
}
