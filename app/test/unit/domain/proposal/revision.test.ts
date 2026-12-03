import { describe, expect, it } from 'vitest';
import { evaluateRevision, type RevisionContext } from '@/domain/proposal/revision';
import type { RoutingResult } from '@/domain/types';
import { S } from '@/ui/strings.pl';
import { entry, rules } from '../routing/fixtures';

const IDS = new Set(['RET-1', 'RET-2', 'RET-3', 'CMP-1', 'CMP-2']);

const routing = (over: Partial<RoutingResult> = {}): RoutingResult => ({
  route: 'auto',
  expectedDecision: 'accept',
  reasons: [{ code: 'AUTO_RULE', labelPl: 'Reguła automatyczna' }],
  conflicts: [],
  missingInfo: [],
  partialRefundSuggested: false,
  ...over,
});

const ctx = (over: Partial<RevisionContext> = {}): RevisionContext => ({
  status: 'to_decide',
  caseType: 'return',
  reasonCategory: 'changed mind',
  rules: rules({ RETURN_WINDOW: 'pass' }),
  routing: routing(),
  validRuleIds: IDS,
  ...over,
});

const req = (over: Partial<Parameters<typeof evaluateRevision>[1]> = {}) => ({
  decision: 'accept' as const,
  justificationPl: 'Zwrot w terminie (RET-1).',
  citedRuleIds: ['RET-1'],
  ...over,
});

describe('evaluateRevision (ADR-001 §3.11 revision rules)', () => {
  it('rejects when the case is closed', () => {
    const r = evaluateRevision(ctx({ status: 'closed' }), req());
    expect(r).toMatchObject({ accepted: false, code: 'closed', reasonPl: S.chatRevision.closed });
  });

  it('rejects when the case is not to_decide', () => {
    expect(evaluateRevision(ctx({ status: 'analysing' }), req())).toMatchObject({ accepted: false, code: 'closed' });
  });

  it('rejects an empty justification', () => {
    expect(evaluateRevision(ctx(), req({ justificationPl: '   ' }))).toMatchObject({ accepted: false, code: 'empty' });
  });

  it('hard-rule reject: any other decision is rejected', () => {
    const c = ctx({ rules: rules({ RETURN_WINDOW: 'fail' }), routing: routing({ expectedDecision: 'reject' }) });
    expect(evaluateRevision(c, req({ decision: 'accept' }))).toMatchObject({ accepted: false, code: 'hard_rule', reasonPl: S.chatRevision.hardRule });
    expect(evaluateRevision(c, req({ decision: 'needs_human' }))).toMatchObject({ accepted: false, code: 'hard_rule' });
  });

  it('hard-rule reject: reject is accepted, also on route human (advisory, route unchanged)', () => {
    const c = ctx({ rules: rules({ RETURN_WINDOW: 'fail' }), routing: routing({ route: 'human', expectedDecision: 'reject' }) });
    const r = evaluateRevision(c, req({ decision: 'reject', citedRuleIds: ['RET-1'] }));
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.advisory).toBe(true);
      expect(r.guarded.routing.route).toBe('human');
      expect(r.guarded.decision).toBe('reject');
    }
  });

  it('never accepts partial_refund as an AI decision', () => {
    for (const route of ['auto', 'human', 'more_info'] as const) {
      const r = evaluateRevision(ctx({ routing: routing({ route, expectedDecision: null }) }), req({ decision: 'partial_refund' }));
      expect(r).toMatchObject({ accepted: false, code: 'partial_refund', reasonPl: S.chatRevision.partialRefund });
    }
  });

  describe('route auto', () => {
    it('rejects a decision different from expectedDecision', () => {
      const r = evaluateRevision(ctx(), req({ decision: 'reject' }));
      expect(r).toMatchObject({ accepted: false, code: 'auto_locked', reasonPl: S.chatRevision.autoLocked('Akceptacja') });
    });

    it('rejects needs_human on route auto', () => {
      expect(evaluateRevision(ctx(), req({ decision: 'needs_human' }))).toMatchObject({ accepted: false, code: 'auto_locked' });
    });

    it('accepts the same decision with a better justification, route stays auto, not advisory', () => {
      const r = evaluateRevision(ctx(), req({ justificationPl: 'Nowe uzasadnienie.' }));
      expect(r.accepted).toBe(true);
      if (r.accepted) {
        expect(r.advisory).toBe(false);
        expect(r.guarded.routing.route).toBe('auto');
        expect(r.guarded.decision).toBe('accept');
        expect(r.guarded.justificationPl).toBe('Nowe uzasadnienie.');
      }
    });
  });

  describe('route more_info', () => {
    const more = (expectedDecision: 'accept' | 'reject' | null) =>
      ctx({ routing: routing({ route: 'more_info', expectedDecision, reasons: [{ code: 'IMAGE_NO_DEVICE', labelPl: 'x' }], missingInfo: ['nowe zdjęcie urządzenia'] }) });

    it('decision consistent with an automatic row sets route auto and clears missing info', () => {
      const r = evaluateRevision(more('accept'), req({ decision: 'accept' }));
      expect(r.accepted).toBe(true);
      if (r.accepted) {
        expect(r.advisory).toBe(false);
        expect(r.guarded.routing.route).toBe('auto');
        expect(r.guarded.routing.missingInfo).toEqual([]);
        expect(r.guarded.routing.reasons.map((x) => x.code)).toEqual(['AUTO_RULE']);
      }
    });

    it('uses HARD_RULE reason when the hard rule decided', () => {
      const c = { ...more('reject'), rules: rules({ RETURN_WINDOW: 'fail' }) };
      const r = evaluateRevision(c, req({ decision: 'reject' }));
      expect(r.accepted && r.guarded.routing.reasons.map((x) => x.code)).toEqual(['HARD_RULE']);
    });

    it('rejects accept/reject not supported by an automatic row', () => {
      expect(evaluateRevision(more('accept'), req({ decision: 'reject' }))).toMatchObject({ accepted: false, code: 'no_automatic_row' });
      expect(evaluateRevision(more(null), req({ decision: 'accept' }))).toMatchObject({ accepted: false, code: 'no_automatic_row' });
    });

    it('needs_info is accepted as advisory and the route stays more_info', () => {
      const r = evaluateRevision(more('accept'), req({ decision: 'needs_info' }));
      expect(r.accepted).toBe(true);
      if (r.accepted) {
        expect(r.advisory).toBe(true);
        expect(r.guarded.routing.route).toBe('more_info');
      }
    });
  });

  describe('route human', () => {
    const human = ctx({ routing: routing({ route: 'human', expectedDecision: null, reasons: [{ code: 'LOW_CONFIDENCE', labelPl: 'Niska pewność' }] }) });

    it('is stored as advisory and the route stays human', () => {
      const r = evaluateRevision(human, req({ decision: 'accept' }));
      expect(r.accepted).toBe(true);
      if (r.accepted) {
        expect(r.advisory).toBe(true);
        expect(r.guarded.routing.route).toBe('human');
        expect(r.guarded.routing.reasons.map((x) => x.code)).toEqual(['LOW_CONFIDENCE']);
      }
    });
  });

  describe('cited rule IDs', () => {
    it('drops unknown IDs and de-duplicates', () => {
      const r = evaluateRevision(ctx(), req({ citedRuleIds: ['RET-1', 'RET-1', 'XXX-9'] }));
      expect(r.accepted && r.guarded.citedRuleIds).toEqual(['RET-1']);
      expect(r.accepted && r.guarded.droppedRuleIds).toEqual(['XXX-9']);
    });

    it('falls back to the deciding policy IDs when none is valid', () => {
      const r = evaluateRevision(ctx(), req({ citedRuleIds: ['XXX-9'] }));
      expect(r.accepted && r.guarded.citedRuleIds).toEqual(['RET-1', 'RET-2']);
    });
  });

  it('carries the applicable known-issue quote', () => {
    const e = entry('qualifying', { cardTitle: 'Nexon X15', quote: 'Znany problem z baterią.' });
    const c = ctx({ caseType: 'complaint', reasonCategory: 'battery issue', rules: rules({ WARRANTY: 'pass' }, { applicableEntry: e }) });
    const r = evaluateRevision(c, req());
    expect(r.accepted && r.guarded.knownIssue).toEqual({ cardTitle: 'Nexon X15', quote: 'Znany problem z baterią.' });
  });
});
