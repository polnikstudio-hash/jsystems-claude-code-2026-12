import { S, formatPercent } from '@/ui/strings.pl';
import type {
  CaseType,
  Conflict,
  ImageAnalysisCore,
  JevJudgment,
  JevQuestionId,
  JevResult,
  Reason,
  ReasonCode,
  RoutingResult,
  RuleId,
  RuleStatus,
  RulesOutput,
  Thresholds,
} from '../types';

export interface RoutingInput {
  caseType: CaseType;
  reasonCategory: string;
  /** False when the form had no order number. */
  orderProvided: boolean;
  rules: RulesOutput;
  image: ImageAnalysisCore | null;
  jev: JevResult;
  /** Heuristic or agent flag (ADR-001 D-104). */
  injectionSuspected: boolean;
  thresholds: Thresholds;
}

const RETURN_NO_REASON = ['changed mind', 'does not meet expectations'];

const reason = (code: ReasonCode): Reason => ({ code, labelPl: S.reasonLabels[code] ?? code });

/** Jev view with certainty recomputed from the thresholds passed in (so tuning can replay). */
function jevView(jev: JevResult, thresholds: Thresholds) {
  const judgments = jev.status === 'ok' ? jev.judgments : [];
  const get = (id: JevQuestionId): (JevJudgment & { certainNow: boolean }) | null => {
    const j = judgments.find((x) => x.id === id);
    return j ? { ...j, certainNow: j.confidence >= thresholds[id] } : null;
  };
  const is = (id: JevQuestionId, value: boolean | string) => {
    const j = get(id);
    return !!j && j.certainNow && j.value === value;
  };
  return { ok: jev.status === 'ok', get, is, anyUncertain: judgments.some((j) => j.confidence < thresholds[j.id]) };
}

const decisionPl = (d: string) => S.jevValues[d] ?? d;

/** Routing (ADR-001 §3.8). Pure and deterministic. */
export function route(input: RoutingInput): RoutingResult {
  const { rules, image, caseType, reasonCategory } = input;
  const status = (id: RuleId): RuleStatus | undefined => rules.results.find((r) => r.ruleId === id)?.status;
  const jev = jevView(input.jev, input.thresholds);
  const isComplaint = caseType === 'complaint';
  const isTransport = reasonCategory === 'damaged in transport';
  const isWrongItem = reasonCategory === 'wrong item delivered';
  const entryClass = rules.applicableEntry?.classification ?? null;
  const hard = rules.expectedByRules === 'reject';

  const conflicts: Conflict[] = [];
  const rec = jev.get('recommended_decision');

  // Step 1: hard rule.
  if (hard && rec && rec.value !== 'reject') {
    const ids = rules.results.filter((r) => r.hard && r.status === 'fail').map((r) => r.policyRef).join(', ');
    conflicts.push({
      code: 'JEV_VS_HARD_RULE',
      labelPl: S.conflictLabels.jevVsHardRule(decisionPl(String(rec.value)), formatPercent(rec.probability), ids),
    });
  }

  // Rule-based expected decision: the hard rule, else the first automatic row (step 4).
  const ucdYes = jev.is('user_caused_damage', true);
  const ucdNo = jev.is('user_caused_damage', false);
  const kimYes = jev.is('known_issue_match', true);
  let rowDecision: 'accept' | 'reject' | null = null;
  if (hard) rowDecision = 'reject';
  else if (isComplaint && ucdYes && !isTransport) rowDecision = 'reject';
  else if (isComplaint && kimYes && entryClass === 'excluding') rowDecision = 'reject';
  else if (isComplaint && kimYes && entryClass === 'qualifying' && status('KNOWN_ISSUE_WINDOW') === 'pass' && ucdNo)
    rowDecision = 'accept';
  else if (
    !isComplaint &&
    RETURN_NO_REASON.includes(reasonCategory) &&
    status('RETURN_WINDOW') === 'pass' &&
    image?.signsOfUse === 'none' &&
    ucdNo
  )
    rowDecision = 'accept';
  else if (
    !isComplaint &&
    isWrongItem &&
    status('ORDER_FOUND') === 'pass' &&
    image?.matchesOrderedProduct === 'no' &&
    image?.matchesDeclaredCategory === 'no'
  )
    rowDecision = 'accept';
  else if (isComplaint && isTransport && status('TRANSPORT_WINDOW') === 'pass' && image?.likelyCause === 'transport')
    rowDecision = 'accept';

  // Step 2: human triggers.
  const triggers: ReasonCode[] = [];
  if (!input.orderProvided) triggers.push('NO_ORDER');
  if (status('ORDER_FOUND') === 'fail') triggers.push('ORDER_NOT_FOUND');
  if (status('ORDER_STATUS') === 'fail') triggers.push('ORDER_NOT_COMPLETED');
  const consistency = rules.results.find((r) => r.ruleId === 'FORM_CONSISTENCY');
  if (consistency?.details?.humanTrigger === true) triggers.push('FORM_MISMATCH');
  if (!jev.ok) triggers.push('JEV_UNAVAILABLE');
  if (jev.ok && jev.anyUncertain) triggers.push('LOW_CONFIDENCE');
  if (jev.is('next_step', 'human')) triggers.push('JEV_NEXT_STEP_HUMAN');
  const partialRefundSuggested =
    jev.is('recommended_decision', 'partial_refund') ||
    (!isComplaint && RETURN_NO_REASON.includes(reasonCategory) && image?.signsOfUse === 'minor');
  if (partialRefundSuggested) triggers.push('PARTIAL_REFUND');
  if (status('TRANSPORT_WINDOW') === 'fail') triggers.push('TRANSPORT_LATE');
  if (
    isWrongItem &&
    (status('ORDER_FOUND') !== 'pass' || image?.matchesOrderedProduct !== 'no' || image?.matchesDeclaredCategory !== 'no')
  )
    triggers.push('WRONG_ITEM_UNCONFIRMED');
  if (
    isComplaint &&
    status('WARRANTY') === 'pass' &&
    !isTransport &&
    !ucdYes &&
    !(kimYes && (entryClass === 'excluding' || entryClass === 'qualifying'))
  )
    triggers.push('WARRANTY_NO_KNOWN_ISSUE');
  if (input.injectionSuspected) triggers.push('INJECTION_SUSPECTED');

  // Step 3 inputs.
  const moreInfo: ReasonCode[] = [];
  const missingInfo: string[] = [];
  const noDevice = image !== null && !image.deviceVisible;
  const otherDevice = isComplaint && image !== null && image.matchesDeclaredCategory === 'no';
  if (noDevice) moreInfo.push('IMAGE_NO_DEVICE');
  if (otherDevice) moreInfo.push('IMAGE_OTHER_DEVICE');
  if (noDevice || otherDevice) missingInfo.push(S.missingInfo.newPhoto);
  if (jev.is('next_step', 'ask_info')) {
    moreInfo.push('JEV_ASK_INFO');
    missingInfo.push(S.missingInfo.customerInfo);
  }

  const result = (r: Omit<RoutingResult, 'conflicts' | 'missingInfo' | 'partialRefundSuggested'>): RoutingResult => ({
    ...r,
    conflicts,
    missingInfo,
    partialRefundSuggested,
  });

  if (triggers.length > 0) {
    return result({ route: 'human', expectedDecision: rowDecision, reasons: triggers.map(reason) });
  }
  if (moreInfo.length > 0) {
    return result({ route: 'more_info', expectedDecision: rowDecision, reasons: moreInfo.map(reason) });
  }
  if (rowDecision === null) {
    return result({ route: 'human', expectedDecision: null, reasons: [reason('NO_AUTOMATIC_RULE')] });
  }
  if (!hard && rec && rec.confidence >= input.thresholds.recommended_decision && rec.value !== rowDecision) {
    conflicts.push({
      code: 'JEV_VS_RULES',
      labelPl: S.conflictLabels.jevVsRules(decisionPl(String(rec.value)), formatPercent(rec.probability), decisionPl(rowDecision)),
    });
    return result({ route: 'human', expectedDecision: rowDecision, reasons: [reason('JEV_VS_RULES')] });
  }
  return result({ route: 'auto', expectedDecision: rowDecision, reasons: [reason(hard ? 'HARD_RULE' : 'AUTO_RULE')] });
}
