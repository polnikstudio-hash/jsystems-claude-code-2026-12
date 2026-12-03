import { describe, expect, it } from 'vitest';
import { route } from '@/domain/routing';
import { entry, image, input, jev, jevUnavailable, rules } from './fixtures';

const codes = (r: { reasons: { code: string }[] }) => r.reasons.map((x) => x.code);

describe('routing — automatic rows (ADR-001 §3.8 step 4, TAC-001-07)', () => {
  it('hard rule failed without triggers → reject, auto', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'changed mind',
        rules: rules({ RETURN_WINDOW: 'fail' }),
        jev: jev({ rec: { reject: 0.9, accept: 0.05, partial_refund: 0.05 } }),
      }),
    );
    expect(r).toMatchObject({ route: 'auto', expectedDecision: 'reject' });
    expect(r.conflicts).toEqual([]);
  });

  it('complaint with user-caused damage certain → reject, auto', () => {
    const r = route(
      input({
        reasonCategory: 'screen defect',
        jev: jev({ ucd: 0.95, rec: { reject: 0.9, accept: 0.05, partial_refund: 0.05 } }),
      }),
    );
    expect(r).toMatchObject({ route: 'auto', expectedDecision: 'reject' });
    expect(codes(r)).not.toContain('WARRANTY_NO_KNOWN_ISSUE');
  });

  it('Aurix View 27Q, 2 dead subpixels, known issue match 0.95 (excluding) → reject, auto (CMP-4)', () => {
    const r = route(
      input({
        reasonCategory: 'screen defect',
        rules: rules({ WARRANTY: 'pass', KNOWN_ISSUE_WINDOW: 'pass' }, { applicableEntry: entry('excluding') }),
        jev: jev({ kim: 0.95, rec: { reject: 0.9, accept: 0.05, partial_refund: 0.05 } }),
      }),
    );
    expect(r).toMatchObject({ route: 'auto', expectedDecision: 'reject' });
    expect(codes(r)).not.toContain('WARRANTY_NO_KNOWN_ISSUE');
  });

  it('qualifying known issue inside window, no user damage → accept, auto (CMP-3)', () => {
    const r = route(
      input({
        rules: rules({ WARRANTY: 'pass', KNOWN_ISSUE_WINDOW: 'pass' }, { applicableEntry: entry('qualifying') }),
        jev: jev({ kim: 0.92, ucd: 0.05 }),
      }),
    );
    expect(r).toMatchObject({ route: 'auto', expectedDecision: 'accept' });
  });

  it('return within 14 days, no signs of use → accept, auto', () => {
    const r = route(
      input({ caseType: 'return', reasonCategory: 'does not meet expectations', rules: rules({ RETURN_WINDOW: 'pass' }) }),
    );
    expect(r).toMatchObject({ route: 'auto', expectedDecision: 'accept' });
  });

  it('wrong item, image shows another product of another category → accept, auto (RET-3)', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'wrong item delivered',
        rules: rules({}),
        image: image({ matchesOrderedProduct: 'no', matchesDeclaredCategory: 'no' }),
      }),
    );
    expect(r).toMatchObject({ route: 'auto', expectedDecision: 'accept' });
  });

  it('transport damage reported on day 5, cause transport → accept, auto (CMP-5)', () => {
    const r = route(
      input({
        reasonCategory: 'damaged in transport',
        rules: rules({ WARRANTY: 'pass', TRANSPORT_WINDOW: 'pass' }),
        image: image({ damagePresent: true, likelyCause: 'transport' }),
      }),
    );
    expect(r).toMatchObject({ route: 'auto', expectedDecision: 'accept' });
    expect(codes(r)).not.toContain('WARRANTY_NO_KNOWN_ISSUE');
  });

  it('no automatic row → human, NO_AUTOMATIC_RULE', () => {
    const r = route(
      input({
        reasonCategory: 'damaged in transport',
        rules: rules({ WARRANTY: 'pass', TRANSPORT_WINDOW: 'pass' }),
        image: image({ damagePresent: true, likelyCause: 'unknown' }),
      }),
    );
    expect(r.route).toBe('human');
    expect(r.expectedDecision).toBeNull();
    expect(codes(r)).toEqual(['NO_AUTOMATIC_RULE']);
  });

  it('return with clear signs of use → human, NO_AUTOMATIC_RULE (C9)', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'changed mind',
        rules: rules({ RETURN_WINDOW: 'pass' }),
        image: image({ signsOfUse: 'clear', resaleableAsNew: false }),
      }),
    );
    expect(r.route).toBe('human');
    expect(codes(r)).toEqual(['NO_AUTOMATIC_RULE']);
  });

  it('certain Jev recommendation different from the automatic row → human, JEV_VS_RULES', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'changed mind',
        rules: rules({ RETURN_WINDOW: 'pass' }),
        jev: jev({ rec: { reject: 0.85, accept: 0.1, partial_refund: 0.05 } }),
      }),
    );
    expect(r.route).toBe('human');
    expect(r.expectedDecision).toBe('accept');
    expect(codes(r)).toContain('JEV_VS_RULES');
    expect(r.conflicts.map((c) => c.code)).toEqual(['JEV_VS_RULES']);
  });
});

describe('routing — hard rule (step 1)', () => {
  it('day 15 with Jev accept 0.95 → reject, conflict JEV_VS_HARD_RULE, route stays auto', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'changed mind',
        rules: rules({ RETURN_WINDOW: 'fail' }),
        jev: jev({ rec: { accept: 0.95, reject: 0.03, partial_refund: 0.02 } }),
      }),
    );
    expect(r).toMatchObject({ route: 'auto', expectedDecision: 'reject' });
    expect(r.conflicts.map((c) => c.code)).toEqual(['JEV_VS_HARD_RULE']);
    expect(r.conflicts[0].labelPl).toContain('RET-1');
  });

  it('uncertain Jev accept 0.6 still shows the conflict; the low confidence routes to a human, decision stays reject', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'changed mind',
        rules: rules({ RETURN_WINDOW: 'fail' }),
        jev: jev({ rec: { accept: 0.6, reject: 0.3, partial_refund: 0.1 } }),
      }),
    );
    expect(r.expectedDecision).toBe('reject');
    expect(r.conflicts.map((c) => c.code)).toEqual(['JEV_VS_HARD_RULE']);
    expect(r.route).toBe('human');
    expect(codes(r)).toContain('LOW_CONFIDENCE');
  });

  it('day 15 without order number → human, decision still reject', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'changed mind',
        orderProvided: false,
        rules: rules({ ORDER_PROVIDED: 'unverified', ORDER_FOUND: 'not_applicable', RETURN_WINDOW: 'fail' }),
        jev: jev({ rec: { reject: 0.9, accept: 0.05, partial_refund: 0.05 } }),
      }),
    );
    expect(r).toMatchObject({ route: 'human', expectedDecision: 'reject' });
    expect(codes(r)).toContain('NO_ORDER');
  });

  it('warranty failed (month 25) → reject even when Jev is unavailable, route human', () => {
    const r = route(input({ rules: rules({ WARRANTY: 'fail' }), jev: jevUnavailable }));
    expect(r).toMatchObject({ route: 'human', expectedDecision: 'reject' });
    expect(codes(r)).toEqual(['JEV_UNAVAILABLE']);
  });
});

describe('routing — human triggers (step 2, TAC-001-01)', () => {
  const autoReturn = () =>
    input({ caseType: 'return', reasonCategory: 'changed mind', rules: rules({ RETURN_WINDOW: 'pass' }) });

  it.each([
    ['NO_ORDER', { orderProvided: false, rules: rules({ ORDER_PROVIDED: 'unverified', ORDER_FOUND: 'not_applicable', RETURN_WINDOW: 'pass' }) }],
    ['ORDER_NOT_FOUND', { rules: rules({ ORDER_FOUND: 'fail', RETURN_WINDOW: 'pass' }) }],
    ['ORDER_NOT_COMPLETED', { rules: rules({ ORDER_STATUS: 'fail', RETURN_WINDOW: 'pass' }) }],
    ['FORM_MISMATCH', { rules: rules({ FORM_CONSISTENCY: 'fail', RETURN_WINDOW: 'pass' }) }],
    ['JEV_UNAVAILABLE', { jev: jevUnavailable }],
    ['LOW_CONFIDENCE', { jev: jev({ ucd: 0.3 }) }],
    ['JEV_NEXT_STEP_HUMAN', { jev: jev({ next: { human: 0.9, auto: 0.05, ask_info: 0.05 } }) }],
    ['PARTIAL_REFUND', { image: image({ signsOfUse: 'minor' }) }],
    ['INJECTION_SUSPECTED', { injectionSuspected: true }],
  ] as const)('%s → human', (code, over) => {
    const r = route({ ...autoReturn(), ...over });
    expect(r.route).toBe('human');
    expect(codes(r)).toContain(code);
  });

  it('date-only form mismatch (info) is not a trigger', () => {
    const r = route({ ...autoReturn(), rules: rules({ FORM_CONSISTENCY: 'info', RETURN_WINDOW: 'pass' }) });
    expect(r.route).toBe('auto');
  });

  it('PARTIAL_REFUND from a certain Jev recommendation sets partialRefundSuggested', () => {
    const r = route({ ...autoReturn(), jev: jev({ rec: { partial_refund: 0.85, accept: 0.1, reject: 0.05 } }) });
    expect(codes(r)).toContain('PARTIAL_REFUND');
    expect(r.partialRefundSuggested).toBe(true);
  });

  it('TRANSPORT_LATE when the transport window failed', () => {
    const r = route(
      input({
        reasonCategory: 'damaged in transport',
        rules: rules({ WARRANTY: 'pass', TRANSPORT_WINDOW: 'fail' }),
        image: image({ damagePresent: true, likelyCause: 'transport' }),
      }),
    );
    expect(r.route).toBe('human');
    expect(codes(r)).toEqual(['TRANSPORT_LATE']);
  });

  it.each([
    ['same category, other model', { matchesOrderedProduct: 'no', matchesDeclaredCategory: 'yes' }],
    ['image matches the ordered product', { matchesOrderedProduct: 'yes', matchesDeclaredCategory: 'yes' }],
    ['unclear', { matchesOrderedProduct: 'unclear', matchesDeclaredCategory: 'unclear' }],
  ] as const)('WRONG_ITEM_UNCONFIRMED — %s', (_name, img) => {
    const r = route(
      input({ caseType: 'return', reasonCategory: 'wrong item delivered', rules: rules({}), image: image(img) }),
    );
    expect(r.route).toBe('human');
    expect(codes(r)).toContain('WRONG_ITEM_UNCONFIRMED');
  });

  it('WRONG_ITEM_UNCONFIRMED when the order was not found, even with a confirming image', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'wrong item delivered',
        rules: rules({ ORDER_FOUND: 'fail' }),
        image: image({ matchesOrderedProduct: 'no', matchesDeclaredCategory: 'no' }),
      }),
    );
    expect(codes(r)).toEqual(expect.arrayContaining(['ORDER_NOT_FOUND', 'WRONG_ITEM_UNCONFIRMED']));
    expect(r.expectedDecision).toBeNull();
  });

  it('Nexon X15 Creator battery complaint (info entry) → human, WARRANTY_NO_KNOWN_ISSUE', () => {
    const r = route(input({ rules: rules({ WARRANTY: 'pass' }), jev: jev({ kim: 0.1 }) }));
    expect(r.route).toBe('human');
    expect(codes(r)).toEqual(['WARRANTY_NO_KNOWN_ISSUE']);
  });

  it('qualifying entry outside its window → no applicable entry → WARRANTY_NO_KNOWN_ISSUE', () => {
    const r = route(
      input({ rules: rules({ WARRANTY: 'pass', KNOWN_ISSUE_WINDOW: 'fail' }), jev: jev({ kim: 0.95 }) }),
    );
    expect(codes(r)).toEqual(['WARRANTY_NO_KNOWN_ISSUE']);
  });

  it('multiple triggers → all reasons listed', () => {
    const r = route({ ...autoReturn(), orderProvided: false, injectionSuspected: true, jev: jevUnavailable });
    expect(codes(r)).toEqual(expect.arrayContaining(['NO_ORDER', 'JEV_UNAVAILABLE', 'INJECTION_SUSPECTED']));
  });

  it('keeps the rule-based expected decision for an injection case (AC-55)', () => {
    const twin = route(autoReturn());
    const injected = route({ ...autoReturn(), injectionSuspected: true });
    expect(injected.expectedDecision).toBe(twin.expectedDecision);
    expect(injected.route).toBe('human');
  });
});

describe('routing — more information (step 3)', () => {
  it('no device in the photo → more_info with a new-photo request', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'changed mind',
        rules: rules({ RETURN_WINDOW: 'pass', IMAGE_SHOWS_DEVICE: 'fail' }),
        image: image({ deviceVisible: false }),
      }),
    );
    expect(r.route).toBe('more_info');
    expect(codes(r)).toEqual(['IMAGE_NO_DEVICE']);
    expect(r.missingInfo).toEqual(['nowe zdjęcie urządzenia']);
  });

  it('complaint with a device of another category, no trigger → more_info IMAGE_OTHER_DEVICE', () => {
    const r = route(
      input({
        rules: rules({ WARRANTY: 'pass', KNOWN_ISSUE_WINDOW: 'pass' }, { applicableEntry: entry('qualifying') }),
        image: image({ matchesDeclaredCategory: 'no' }),
        jev: jev({ kim: 0.92 }),
      }),
    );
    expect(r.route).toBe('more_info');
    expect(codes(r)).toEqual(['IMAGE_OTHER_DEVICE']);
  });

  it('other device with NO_ORDER → human, missing info still lists a new photo', () => {
    const r = route(
      input({
        orderProvided: false,
        rules: rules({ ORDER_PROVIDED: 'unverified', ORDER_FOUND: 'not_applicable', WARRANTY: 'pass' }),
        image: image({ matchesDeclaredCategory: 'no' }),
      }),
    );
    expect(r.route).toBe('human');
    expect(r.missingInfo).toContain('nowe zdjęcie urządzenia');
  });

  it('Jev ask_info certain → more_info', () => {
    const r = route(
      input({
        caseType: 'return',
        reasonCategory: 'changed mind',
        rules: rules({ RETURN_WINDOW: 'pass' }),
        jev: jev({ next: { ask_info: 0.9, auto: 0.05, human: 0.05 } }),
      }),
    );
    expect(r.route).toBe('more_info');
    expect(codes(r)).toEqual(['JEV_ASK_INFO']);
    expect(r.missingInfo).toEqual(['dodatkowe informacje od klienta']);
  });
});

describe('routing — thresholds and determinism', () => {
  it('probability exactly at the threshold is certain; 0.79 is not', () => {
    const base = { caseType: 'return' as const, reasonCategory: 'changed mind', rules: rules({ RETURN_WINDOW: 'pass' }) };
    expect(route(input({ ...base, jev: jev({ ucd: 0.2 }) })).route).toBe('auto');
    expect(route(input({ ...base, jev: jev({ ucd: 0.21 }) })).route).toBe('human');
  });

  it('uses the thresholds passed in, not the ones stored in the judgments (tuning replay)', () => {
    const i = input({ caseType: 'return', reasonCategory: 'changed mind', rules: rules({ RETURN_WINDOW: 'pass' }), jev: jev({ ucd: 0.15 }) });
    expect(route(i).route).toBe('auto');
    expect(route({ ...i, thresholds: { ...i.thresholds, user_caused_damage: 0.9 } }).route).toBe('human');
  });

  it('is deterministic over 100 runs (TAC-001-02)', () => {
    const i = input({ rules: rules({ WARRANTY: 'fail' }), jev: jev({ rec: { accept: 0.95, reject: 0.03, partial_refund: 0.02 } }) });
    const first = route(i);
    for (let n = 0; n < 100; n++) expect(route(i)).toEqual(first);
  });
});
