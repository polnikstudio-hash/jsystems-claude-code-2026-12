import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decisionRequestSchema, fieldErrorsFrom, makeCaseFormSchema } from '@/domain/schemas/api';
import { knownIssuesConfigSchema, thresholdsConfigSchema } from '@/domain/schemas/config';
import { imageAnalysisCoreSchema, proposalDraftSchema } from '@/domain/schemas/model-outputs';

const schema = makeCaseFormSchema('2026-07-01');
const valid = {
  type: 'complaint',
  orderId: '42',
  category: 'laptop',
  model: 'Nexon X15',
  purchaseDate: '2026-01-10',
  reasonCategory: 'battery issue',
  description: 'Laptop wyłącza się przy 25%.',
};

describe('case form schema', () => {
  it('accepts a valid complaint and converts the order number', () => {
    const r = schema.parse(valid);
    expect(r.orderId).toBe(42);
    expect(r.selectedProductId).toBeNull();
  });

  it('requires a non-whitespace description for complaints (AC-03)', () => {
    const r = schema.safeParse({ ...valid, description: '   ' });
    expect(r.success).toBe(false);
    expect(fieldErrorsFrom(r.error!)).toEqual({ description: 'Opis jest wymagany dla reklamacji' });
  });

  it('allows an empty description for returns', () => {
    const r = schema.safeParse({ ...valid, type: 'return', reasonCategory: 'changed mind', description: '' });
    expect(r.success).toBe(true);
  });

  it('rejects a purchase date after the business date (AC-06)', () => {
    const r = schema.safeParse({ ...valid, purchaseDate: '2026-07-02' });
    expect(fieldErrorsFrom(r.error!).purchaseDate).toBe('Data zakupu nie może być późniejsza niż data biznesowa');
    expect(schema.safeParse({ ...valid, purchaseDate: '2026-07-01' }).success).toBe(true);
  });

  it('reports each missing required field separately (AC-07)', () => {
    const r = schema.safeParse({ type: 'return', description: '' });
    const errors = fieldErrorsFrom(r.error!);
    expect(Object.keys(errors).sort()).toEqual(['category', 'model', 'purchaseDate', 'reasonCategory']);
  });

  it('rejects a reason category of the other type (AC-02)', () => {
    const r = schema.safeParse({ ...valid, reasonCategory: 'changed mind' });
    expect(fieldErrorsFrom(r.error!).reasonCategory).toBeDefined();
  });

  it('treats an empty order number as none and rejects non-integers', () => {
    expect(schema.parse({ ...valid, orderId: '' }).orderId).toBeNull();
    expect(fieldErrorsFrom(schema.safeParse({ ...valid, orderId: 'abc' }).error!).orderId).toBeDefined();
  });
});

describe('decision request schema', () => {
  it('accepts confirm and a trimmed override reason of 10+ characters (AC-41)', () => {
    expect(decisionRequestSchema.parse({ action: 'confirm' })).toEqual({ action: 'confirm' });
    const o = decisionRequestSchema.parse({ action: 'override', decision: 'accept', reason: '  Klient ma rację.  ' });
    expect(o).toEqual({ action: 'override', decision: 'accept', reason: 'Klient ma rację.' });
  });

  it('rejects a reason of 10 spaces or fewer than 10 characters', () => {
    expect(decisionRequestSchema.safeParse({ action: 'override', decision: 'reject', reason: '          ' }).success).toBe(false);
    expect(decisionRequestSchema.safeParse({ action: 'override', decision: 'reject', reason: 'za krótko' }).success).toBe(false);
  });

  it('rejects AI-only decisions as an override', () => {
    expect(decisionRequestSchema.safeParse({ action: 'override', decision: 'needs_human', reason: 'x'.repeat(12) }).success).toBe(false);
  });
});

describe('config files', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  it('known-issues.json is valid and covers the 12 product cards', () => {
    const entries = knownIssuesConfigSchema.parse(JSON.parse(readFileSync(path.join(root, 'config/known-issues.json'), 'utf8')));
    expect(entries.map((e) => e.productId).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(entries.find((e) => e.productId === 12)?.classification).toBe('info');
  });

  it('jev-thresholds.json is valid, tuned on a committed report (ADR-000, T-17)', () => {
    const cfg = thresholdsConfigSchema.parse(JSON.parse(readFileSync(path.join(root, 'config/jev-thresholds.json'), 'utf8')));
    for (const v of Object.values(cfg.thresholds)) expect(v >= 0.5 && v <= 1).toBe(true);
    expect(cfg.sourceReport).toMatch(/^eval\/reports\/\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    expect(existsSync(path.join(root, cfg.sourceReport!))).toBe(true);
  });

  it('rejects a threshold below 0.5', () => {
    expect(
      thresholdsConfigSchema.safeParse({
        version: 1,
        sourceReport: null,
        thresholds: { known_issue_match: 0.4, user_caused_damage: 0.8, recommended_decision: 0.8, next_step: 0.8 },
      }).success,
    ).toBe(false);
  });
});

describe('model output schemas', () => {
  it('parse a complete image analysis and proposal draft', () => {
    expect(
      imageAnalysisCoreSchema.safeParse({
        deviceVisible: true,
        matchesDeclaredCategory: 'yes',
        matchesOrderedProduct: null,
        damagePresent: false,
        damageDescription: '',
        likelyCause: 'none',
        signsOfUse: 'none',
        resaleableAsNew: true,
        visibleText: '',
        descriptionPl: 'Laptop w oryginalnym pudełku.',
      }).success,
    ).toBe(true);
    expect(
      proposalDraftSchema.safeParse({
        decision: 'accept',
        headlinePl: 'Akceptacja zwrotu.',
        justificationPl: 'Zgodnie z RET-1.',
        citedRuleIds: ['RET-1'],
        knownIssueQuote: null,
        conflictsPl: [],
        nextStepsPl: ['Sprawdź komplet przy odbiorze.'],
        missingInfoPl: [],
        injectionSuspected: false,
      }).success,
    ).toBe(true);
  });
});
