import type { CaseDetail } from '@/components/case/types';

export function makeDetail(over: Partial<CaseDetail> = {}): CaseDetail {
  return {
    id: 7,
    displayNo: '#7',
    type: 'return',
    reasonCategory: 'changed mind',
    status: 'to_decide',
    formJson: { model: 'Nexon X13 Air' },
    imageOriginalPath: 'x.png',
    imageMime: 'image/png',
    imageAnalysisJson: { descriptionPl: 'Laptop bez uszkodzeń', sentWidth: 800, sentHeight: 600, sentBytes: 20480 },
    ruleResultsJson: {
      results: [
        { ruleId: 'DAYS_SINCE_PURCHASE', policyRef: null, hard: false, status: 'info', valuePl: '15' },
        { ruleId: 'RETURN_WINDOW', policyRef: 'RET-1', hard: true, status: 'fail', valuePl: '15 dni' },
      ],
    },
    jevJson: {
      status: 'ok',
      model: 'm',
      judgments: [
        { id: 'user_caused_damage', value: false, probability: 0.91, distribution: {}, confidence: 0.91, threshold: 0.8, certain: true, providerConfidence: null },
        { id: 'recommended_decision', value: 'reject', probability: 0.55, distribution: {}, confidence: 0.55, threshold: 0.8, certain: false, providerConfidence: null },
      ],
      cost: null,
      latencyMs: 1,
      attempts: 1,
    },
    routingJson: {
      route: 'human',
      expectedDecision: 'reject',
      reasons: [{ code: 'NO_ORDER', labelPl: 'x' }],
      conflicts: [],
      missingInfo: [],
      partialRefundSuggested: false,
    },
    finalDecision: null,
    decisionSource: null,
    overrideReason: null,
    decidedBusinessDate: null,
    businessDate: '2026-07-01',
    createdAt: '2026-07-01T10:00:00Z',
    proposals: [],
    messages: [
      {
        id: 1,
        caseId: 7,
        seq: 1,
        role: 'assistant',
        uiMessage: { id: 'm1', role: 'assistant', parts: [{ type: 'text', text: '## Decyzja\nOdrzucenie' }] },
        proposalVersion: 1,
        createdAt: '2026-07-01T10:00:00Z',
      },
    ],
    latestProposal: { version: 1, decision: 'needs_human', route: 'human', markdown: '', knownIssueQuote: null },
    confirmAllowed: false,
    running: false,
    failedStep: null,
    ...over,
  } as CaseDetail;
}
