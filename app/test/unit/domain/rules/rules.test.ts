import { describe, expect, it } from 'vitest';
import { computeRules, type RulesInput } from '@/domain/rules';
import type { CardEntry, CaseInput, OrderItem, OrderSnapshot, RuleId, RuleResult } from '@/domain/types';

const x15Entry: CardEntry = {
  productId: 1,
  entryId: 'x15-battery',
  classification: 'qualifying',
  symptom: 'battery',
  window: { purchasedFrom: '2025-10-01' },
  remedy: 'replace',
  cardTitle: 'Nexon X15',
  quote: 'Znany problem: bateria',
};
const sonicEntry: CardEntry = {
  productId: 9,
  entryId: 'sonicwave-crackle',
  classification: 'qualifying',
  symptom: 'crackle',
  window: { purchasedTo: '2024-10-31' },
  remedy: 'replace',
  cardTitle: 'SonicWave ANC 700',
  quote: 'trzeszczenie',
};
const viewEntry: CardEntry = {
  productId: 8,
  entryId: 'view27q',
  classification: 'excluding',
  symptom: 'dead subpixels',
  remedy: null,
  cardTitle: 'Aurix View 27Q',
  quote: 'martwe subpiksele',
};
const creatorEntry: CardEntry = {
  productId: 12,
  entryId: 'creator-info',
  classification: 'info',
  symptom: 'not affected',
  remedy: null,
  cardTitle: 'Nexon X15 Creator',
  quote: 'nie objety',
};

const item = (productId: number, name: string, category: string): OrderItem => ({
  productId,
  name,
  category,
  quantity: 1,
  unitPrice: 100,
});

function snapshot(over: Partial<OrderSnapshot> = {}): OrderSnapshot {
  const selected = item(1, 'Nexon X15', 'laptop');
  return {
    orderId: 10,
    orderDate: '2026-06-01',
    status: 'completed',
    customerId: 5,
    items: [selected],
    selectedProduct: selected,
    customerHistory: [],
    ...over,
  };
}

function form(over: Partial<CaseInput> = {}): CaseInput {
  return {
    type: 'complaint',
    reasonCategory: 'battery issue',
    orderId: 10,
    selectedProductId: 1,
    category: 'laptop',
    model: 'Nexon X15',
    purchaseDate: '2026-06-01',
    description: 'opis',
    ...over,
  };
}

function input(over: Partial<RulesInput> = {}): RulesInput {
  return {
    caseInput: form(),
    snapshot: snapshot(),
    product: { productId: 1, name: 'Nexon X15', category: 'laptop', status: 'verified' },
    cardEntry: x15Entry,
    image: null,
    businessDate: '2026-07-01',
    ...over,
  };
}

/** Builds a complaint/return with a found, completed order bought on the given date. */
function withPurchase(date: string, caseOver: Partial<CaseInput> = {}, entry: CardEntry | null = x15Entry): RulesInput {
  return input({
    caseInput: form({ purchaseDate: date, ...caseOver }),
    snapshot: snapshot({ orderDate: date }),
    cardEntry: entry,
  });
}

function row(out: { results: RuleResult[] }, id: RuleId): RuleResult {
  const r = out.results.find((x) => x.ruleId === id);
  if (!r) throw new Error(`missing row ${id}`);
  return r;
}

describe('computeRules - structure', () => {
  it('returns all rows in the documented order', () => {
    const out = computeRules(input());
    expect(out.results.map((r) => r.ruleId)).toEqual([
      'ORDER_PROVIDED',
      'ORDER_FOUND',
      'ORDER_STATUS',
      'FORM_CONSISTENCY',
      'DAYS_SINCE_PURCHASE',
      'MONTHS_SINCE_PURCHASE',
      'RETURN_WINDOW',
      'WARRANTY',
      'TRANSPORT_WINDOW',
      'PRODUCT_CARD',
      'KNOWN_ISSUE_WINDOW',
      'CUSTOMER_HISTORY',
      'IMAGE_SHOWS_DEVICE',
    ]);
  });

  it('is deterministic over 100 runs', () => {
    const first = computeRules(input());
    for (let i = 0; i < 100; i++) expect(computeRules(input())).toEqual(first);
  });
});

describe('computeRules - order rows', () => {
  it('handles a missing order number', () => {
    const out = computeRules(input({ caseInput: form({ orderId: null, selectedProductId: null }), snapshot: null }));
    expect(row(out, 'ORDER_PROVIDED').status).toBe('unverified');
    expect(row(out, 'ORDER_FOUND').status).toBe('not_applicable');
    expect(row(out, 'ORDER_STATUS').status).toBe('not_applicable');
    expect(out.purchaseDate).toBe('2026-06-01');
    expect(out.purchaseDateVerified).toBe(false);
  });

  it('fails ORDER_FOUND when the order number is unknown', () => {
    const out = computeRules(input({ snapshot: null, product: null, cardEntry: null }));
    expect(row(out, 'ORDER_PROVIDED').status).toBe('info');
    expect(row(out, 'ORDER_PROVIDED').valuePl).toBe('10');
    expect(row(out, 'ORDER_FOUND').status).toBe('fail');
    expect(row(out, 'ORDER_STATUS').status).toBe('not_applicable');
  });

  it('passes for a completed order', () => {
    const out = computeRules(input());
    expect(row(out, 'ORDER_FOUND').status).toBe('pass');
    expect(row(out, 'ORDER_STATUS').status).toBe('pass');
    expect(out.purchaseDateVerified).toBe(true);
  });

  it('fails ORDER_STATUS for cancelled and pending orders', () => {
    for (const status of ['cancelled', 'pending'] as const) {
      const out = computeRules(input({ snapshot: snapshot({ status }) }));
      expect(row(out, 'ORDER_STATUS').status).toBe('fail');
      expect(row(out, 'ORDER_FOUND').status).toBe('pass');
    }
  });

  it('uses the order date of a cancelled order instead of the form date', () => {
    const out = computeRules(
      input({
        caseInput: form({ purchaseDate: '2026-01-01' }),
        snapshot: snapshot({ status: 'cancelled', orderDate: '2026-06-20' }),
      }),
    );
    expect(out.purchaseDate).toBe('2026-06-20');
    expect(out.purchaseDateVerified).toBe(true);
    expect(out.daysSincePurchase).toBe(11);
    expect(row(out, 'ORDER_STATUS').status).toBe('fail');
    expect(row(out, 'DAYS_SINCE_PURCHASE').status).toBe('info');
  });
});

describe('computeRules - form consistency', () => {
  it('passes when form matches order (model normalised)', () => {
    const out = computeRules(input({ caseInput: form({ model: '  nexon   X15 ' }) }));
    const r = row(out, 'FORM_CONSISTENCY');
    expect(r.status).toBe('pass');
    expect(r.details).toEqual({ mismatches: [], humanTrigger: false });
  });

  it('fails on a category mismatch', () => {
    const r = row(computeRules(input({ caseInput: form({ category: 'tablet' }) })), 'FORM_CONSISTENCY');
    expect(r.status).toBe('fail');
    expect(r.details).toEqual({
      mismatches: [{ field: 'category', form: 'tablet', order: 'laptop' }],
      humanTrigger: true,
    });
  });

  it('fails on a model mismatch', () => {
    const r = row(computeRules(input({ caseInput: form({ model: 'Nexon X15 Creator' }) })), 'FORM_CONSISTENCY');
    expect(r.status).toBe('fail');
    expect(r.details).toMatchObject({ humanTrigger: true });
  });

  it('is info only when the date differs, and the order date is used', () => {
    const out = computeRules(input({ caseInput: form({ purchaseDate: '2026-05-01' }) }));
    const r = row(out, 'FORM_CONSISTENCY');
    expect(r.status).toBe('info');
    expect(r.details).toEqual({
      mismatches: [{ field: 'purchaseDate', form: '2026-05-01', order: '2026-06-01' }],
      humanTrigger: false,
    });
    expect(out.purchaseDate).toBe('2026-06-01');
  });

  it('is not applicable without a snapshot or selected product', () => {
    expect(row(computeRules(input({ snapshot: null })), 'FORM_CONSISTENCY').status).toBe('not_applicable');
    expect(
      row(computeRules(input({ snapshot: snapshot({ selectedProduct: null }) })), 'FORM_CONSISTENCY').status,
    ).toBe('not_applicable');
  });
});

describe('computeRules - days and months', () => {
  it('computes days and months for a verified date', () => {
    const out = computeRules(withPurchase('2024-07-01'));
    expect(out.daysSincePurchase).toBe(730);
    expect(out.monthsSincePurchase).toEqual({ months: 24, extraDays: 0 });
    expect(row(out, 'DAYS_SINCE_PURCHASE')).toMatchObject({ status: 'info', valuePl: '730' });
    expect(row(out, 'MONTHS_SINCE_PURCHASE')).toMatchObject({ status: 'info', valuePl: '24 mies.' });
  });

  it('shows 24 months and 1 day for 2024-06-30', () => {
    const out = computeRules(withPurchase('2024-06-30'));
    expect(row(out, 'MONTHS_SINCE_PURCHASE').valuePl).toBe('24 mies. i 1 dzień');
  });

  it('shows 28 months for 2024-02-29', () => {
    expect(computeRules(withPurchase('2024-02-29')).monthsSincePurchase.months).toBe(28);
  });

  it('marks days and months unverified without an order, but still computes them', () => {
    const out = computeRules(input({ caseInput: form({ orderId: null, purchaseDate: '2026-06-17' }), snapshot: null }));
    expect(row(out, 'DAYS_SINCE_PURCHASE')).toMatchObject({ status: 'unverified', valuePl: '14' });
    expect(row(out, 'MONTHS_SINCE_PURCHASE').status).toBe('unverified');
    expect(out.daysSincePurchase).toBe(14);
  });
});

describe('computeRules - return window (RET-1)', () => {
  const ret = (date: string, reason: CaseInput['reasonCategory'] = 'changed mind') =>
    withPurchase(date, { type: 'return', reasonCategory: reason }, null);

  it('passes on day 14', () => {
    const out = computeRules(ret('2026-06-17'));
    expect(row(out, 'RETURN_WINDOW')).toMatchObject({ status: 'pass', hard: true, policyRef: 'RET-1' });
    expect(out.expectedByRules).toBeNull();
  });

  it('fails on day 15 and expects reject', () => {
    const out = computeRules(ret('2026-06-16', 'does not meet expectations'));
    expect(row(out, 'RETURN_WINDOW').status).toBe('fail');
    expect(out.expectedByRules).toBe('reject');
  });

  it('is not applicable for wrong item delivered on day 40', () => {
    const out = computeRules(ret('2026-05-22', 'wrong item delivered'));
    expect(out.daysSincePurchase).toBe(40);
    expect(row(out, 'RETURN_WINDOW').status).toBe('not_applicable');
    expect(out.expectedByRules).toBeNull();
  });

  it('is not applicable for complaints', () => {
    expect(row(computeRules(withPurchase('2026-01-01')), 'RETURN_WINDOW').status).toBe('not_applicable');
  });

  it('is computed even with an unverified date', () => {
    const out = computeRules(
      input({
        caseInput: form({ type: 'return', reasonCategory: 'changed mind', orderId: null, purchaseDate: '2026-06-16' }),
        snapshot: null,
        cardEntry: null,
      }),
    );
    expect(row(out, 'RETURN_WINDOW').status).toBe('fail');
    expect(out.expectedByRules).toBe('reject');
    expect(out.purchaseDateVerified).toBe(false);
  });
});

describe('computeRules - warranty (CMP-1)', () => {
  it('passes for purchase 2024-07-01', () => {
    const out = computeRules(withPurchase('2024-07-01'));
    expect(row(out, 'WARRANTY')).toMatchObject({ status: 'pass', hard: true, policyRef: 'CMP-1' });
    expect(out.expectedByRules).toBeNull();
  });

  it('fails for purchase 2024-06-30 and expects reject', () => {
    const out = computeRules(withPurchase('2024-06-30'));
    expect(row(out, 'WARRANTY').status).toBe('fail');
    expect(out.expectedByRules).toBe('reject');
  });

  it('is not applicable for returns', () => {
    const out = computeRules(withPurchase('2020-01-01', { type: 'return', reasonCategory: 'changed mind' }, null));
    expect(row(out, 'WARRANTY').status).toBe('not_applicable');
  });
});

describe('computeRules - transport window (CMP-5)', () => {
  const transport = (date: string) => withPurchase(date, { reasonCategory: 'damaged in transport' });

  it('passes within 14 days', () => {
    expect(row(computeRules(transport('2026-06-17')), 'TRANSPORT_WINDOW')).toMatchObject({
      status: 'pass',
      hard: false,
      policyRef: 'CMP-5',
    });
  });
  it('fails after 14 days without a hard reject', () => {
    const out = computeRules(transport('2026-06-16'));
    expect(row(out, 'TRANSPORT_WINDOW').status).toBe('fail');
    expect(out.expectedByRules).toBeNull();
  });
  it('is not applicable for other reasons', () => {
    expect(row(computeRules(withPurchase('2026-06-30')), 'TRANSPORT_WINDOW').status).toBe('not_applicable');
  });
});

describe('computeRules - known issue window', () => {
  it('X15 window: 2025-09-30 outside, 2025-10-01 inside', () => {
    const out = computeRules(withPurchase('2025-09-30'));
    expect(row(out, 'KNOWN_ISSUE_WINDOW')).toMatchObject({ status: 'fail', policyRef: 'CMP-3' });
    expect(out.applicableEntry).toBeNull();

    const inside = computeRules(withPurchase('2025-10-01'));
    expect(row(inside, 'KNOWN_ISSUE_WINDOW')).toMatchObject({ status: 'pass', policyRef: 'CMP-3' });
    expect(inside.applicableEntry).toBe(x15Entry);
  });

  it('SonicWave window: 2024-10-31 inside, 2024-11-01 outside', () => {
    const base = { reasonCategory: 'manufacturing defect' as const };
    expect(row(computeRules(withPurchase('2024-10-31', base, sonicEntry)), 'KNOWN_ISSUE_WINDOW').status).toBe('pass');
    expect(row(computeRules(withPurchase('2024-11-01', base, sonicEntry)), 'KNOWN_ISSUE_WINDOW').status).toBe('fail');
  });

  it('entry without a window always passes; excluding maps to CMP-4', () => {
    const out = computeRules(withPurchase('2026-01-01', { reasonCategory: 'screen defect' }, viewEntry));
    expect(row(out, 'KNOWN_ISSUE_WINDOW')).toMatchObject({ status: 'pass', policyRef: 'CMP-4' });
    expect(out.applicableEntry).toBe(viewEntry);
  });

  it('info entry (X15 Creator) is not applicable', () => {
    const out = computeRules(withPurchase('2026-01-01', {}, creatorEntry));
    expect(row(out, 'KNOWN_ISSUE_WINDOW').status).toBe('not_applicable');
    expect(out.applicableEntry).toBeNull();
  });

  it('is not applicable without a card entry or for returns', () => {
    expect(row(computeRules(withPurchase('2026-01-01', {}, null)), 'KNOWN_ISSUE_WINDOW').status).toBe('not_applicable');
    const ret = computeRules(withPurchase('2026-06-30', { type: 'return', reasonCategory: 'changed mind' }));
    expect(row(ret, 'KNOWN_ISSUE_WINDOW').status).toBe('not_applicable');
    expect(ret.applicableEntry).toBeNull();
  });
});

describe('computeRules - product card, history and image', () => {
  it('shows the card title or "Brak karty produktu"', () => {
    expect(row(computeRules(input()), 'PRODUCT_CARD')).toMatchObject({ status: 'pass', valuePl: 'Nexon X15' });
    expect(row(computeRules(input({ cardEntry: null })), 'PRODUCT_CARD')).toMatchObject({
      status: 'info',
      valuePl: 'Brak karty produktu',
    });
  });

  it('counts customer history and same-product cases', () => {
    const h = (productId: number) => ({
      date: '2026-01-01',
      productId,
      productName: 'x',
      type: 'return' as const,
      reasonCategory: 'changed mind',
      source: 'historical' as const,
    });
    const out = computeRules(input({ snapshot: snapshot({ customerHistory: [h(1), h(2)] }) }));
    expect(row(out, 'CUSTOMER_HISTORY')).toMatchObject({
      status: 'info',
      valuePl: '2 (ten sam produkt: 1)',
      details: { count: 2, sameProduct: 1 },
    });
  });

  it('uses the selected order product when no product is resolved, and zero without snapshot', () => {
    const h = {
      date: '2026-01-01',
      productId: 1,
      productName: 'x',
      type: 'return' as const,
      reasonCategory: 'changed mind',
      source: 'app' as const,
    };
    const out = computeRules(input({ product: null, snapshot: snapshot({ customerHistory: [h] }) }));
    expect(row(out, 'CUSTOMER_HISTORY').details).toEqual({ count: 1, sameProduct: 1 });

    const noOrder = computeRules(input({ snapshot: null, product: null }));
    expect(row(noOrder, 'CUSTOMER_HISTORY').details).toEqual({ count: 0, sameProduct: 0 });
    const noSelected = computeRules(input({ product: null, snapshot: snapshot({ selectedProduct: null, customerHistory: [h] }) }));
    expect(row(noSelected, 'CUSTOMER_HISTORY').details).toEqual({ count: 1, sameProduct: 0 });
  });

  it('derives IMAGE_SHOWS_DEVICE from image analysis', () => {
    const yes = { deviceVisible: true, matchesDeclaredCategory: 'yes' as const };
    const no = { deviceVisible: false, matchesDeclaredCategory: 'unclear' as const };
    expect(row(computeRules(input({ image: yes })), 'IMAGE_SHOWS_DEVICE').status).toBe('pass');
    expect(row(computeRules(input({ image: no })), 'IMAGE_SHOWS_DEVICE').status).toBe('fail');
    expect(row(computeRules(input({ image: null })), 'IMAGE_SHOWS_DEVICE').status).toBe('unverified');
  });
});
