import { addMonths, daysBetween, formatMonthsPl, monthsBetween } from '../dates';
import { isInsideWindow, knownIssuePolicyRef } from '../known-issues';
import type {
  CardEntry,
  CaseInput,
  OrderSnapshot,
  ResolvedProduct,
  RuleId,
  RuleResult,
  RulesOutput,
} from '../types';

export interface RulesInput {
  caseInput: CaseInput;
  /** null when no order number or order not found. */
  snapshot: OrderSnapshot | null;
  product: ResolvedProduct | null;
  /** Entry for product.productId, any classification. */
  cardEntry: CardEntry | null;
  image: { deviceVisible: boolean; matchesDeclaredCategory: 'yes' | 'no' | 'unclear' } | null;
  businessDate: string;
}

const NA = '—';
const WINDOW_DAYS = 14;
const WARRANTY_MONTHS = 24;
const STATUS_PL = { completed: 'zrealizowane', cancelled: 'anulowane', pending: 'oczekujące' } as const;

const normaliseModel = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function result(
  ruleId: RuleId,
  policyRef: string | null,
  hard: boolean,
  status: RuleResult['status'],
  valuePl: string,
  details?: Record<string, unknown>,
): RuleResult {
  return details ? { ruleId, policyRef, hard, status, valuePl, details } : { ruleId, policyRef, hard, status, valuePl };
}

interface Mismatch {
  field: 'category' | 'model' | 'purchaseDate';
  form: string;
  order: string;
}

function formConsistency(c: CaseInput, snapshot: OrderSnapshot | null): RuleResult {
  const sel = snapshot?.selectedProduct;
  if (!snapshot || !sel) return result('FORM_CONSISTENCY', null, false, 'not_applicable', NA);
  const mismatches: Mismatch[] = [];
  if (c.category !== sel.category) mismatches.push({ field: 'category', form: c.category, order: sel.category });
  if (normaliseModel(c.model) !== normaliseModel(sel.name)) {
    mismatches.push({ field: 'model', form: c.model, order: sel.name });
  }
  const humanTrigger = mismatches.length > 0;
  if (c.purchaseDate !== snapshot.orderDate) {
    mismatches.push({ field: 'purchaseDate', form: c.purchaseDate, order: snapshot.orderDate });
  }
  const status = humanTrigger ? 'fail' : mismatches.length > 0 ? 'info' : 'pass';
  const valuePl = mismatches.length === 0 ? 'zgodne' : `rozbieżne: ${mismatches.map((m) => m.field).join(', ')}`;
  return result('FORM_CONSISTENCY', null, false, status, valuePl, { mismatches, humanTrigger });
}

export function computeRules(input: RulesInput): RulesOutput {
  const { caseInput: c, snapshot, product, cardEntry, image, businessDate } = input;
  const purchaseDate = snapshot ? snapshot.orderDate : c.purchaseDate;
  const purchaseDateVerified = snapshot !== null;
  const days = daysBetween(purchaseDate, businessDate);
  const months = monthsBetween(purchaseDate, businessDate);
  const valueStatus = purchaseDateVerified ? 'info' : 'unverified';
  const isComplaint = c.type === 'complaint';
  const results: RuleResult[] = [];

  // Order rows
  const hasOrder = c.orderId !== null;
  results.push(
    hasOrder
      ? result('ORDER_PROVIDED', null, false, 'info', String(c.orderId))
      : result('ORDER_PROVIDED', null, false, 'unverified', 'brak numeru zamówienia'),
  );
  if (!hasOrder) results.push(result('ORDER_FOUND', null, false, 'not_applicable', NA));
  else if (!snapshot) results.push(result('ORDER_FOUND', null, false, 'fail', 'nie znaleziono zamówienia'));
  else results.push(result('ORDER_FOUND', null, false, 'pass', 'znaleziono zamówienie'));
  results.push(
    snapshot
      ? result('ORDER_STATUS', null, false, snapshot.status === 'completed' ? 'pass' : 'fail', STATUS_PL[snapshot.status])
      : result('ORDER_STATUS', null, false, 'not_applicable', NA),
  );
  results.push(formConsistency(c, snapshot));

  // Time rows
  results.push(result('DAYS_SINCE_PURCHASE', null, false, valueStatus, String(days)));
  results.push(result('MONTHS_SINCE_PURCHASE', null, false, valueStatus, formatMonthsPl(months)));

  const returnWindowApplies =
    c.type === 'return' && (c.reasonCategory === 'changed mind' || c.reasonCategory === 'does not meet expectations');
  results.push(
    returnWindowApplies
      ? result('RETURN_WINDOW', 'RET-1', true, days <= WINDOW_DAYS ? 'pass' : 'fail', `${days} dni (limit ${WINDOW_DAYS})`, {
          days,
          limit: WINDOW_DAYS,
        })
      : result('RETURN_WINDOW', 'RET-1', true, 'not_applicable', NA),
  );

  const warrantyEnd = addMonths(purchaseDate, WARRANTY_MONTHS);
  results.push(
    isComplaint
      ? result('WARRANTY', 'CMP-1', true, businessDate <= warrantyEnd ? 'pass' : 'fail', `do ${warrantyEnd}`, {
          warrantyEnd,
        })
      : result('WARRANTY', 'CMP-1', true, 'not_applicable', NA),
  );

  results.push(
    isComplaint && c.reasonCategory === 'damaged in transport'
      ? result('TRANSPORT_WINDOW', 'CMP-5', false, days <= WINDOW_DAYS ? 'pass' : 'fail', `${days} dni (limit ${WINDOW_DAYS})`, {
          days,
          limit: WINDOW_DAYS,
        })
      : result('TRANSPORT_WINDOW', 'CMP-5', false, 'not_applicable', NA),
  );

  // Product card and known issue
  results.push(
    cardEntry
      ? result('PRODUCT_CARD', null, false, 'pass', cardEntry.cardTitle)
      : result('PRODUCT_CARD', null, false, 'info', 'Brak karty produktu'),
  );

  let applicableEntry: CardEntry | null = null;
  if (isComplaint && cardEntry && (cardEntry.classification === 'qualifying' || cardEntry.classification === 'excluding')) {
    const inside = isInsideWindow(cardEntry.window, purchaseDate);
    if (inside) applicableEntry = cardEntry;
    results.push(
      result(
        'KNOWN_ISSUE_WINDOW',
        knownIssuePolicyRef(cardEntry.classification),
        false,
        inside ? 'pass' : 'fail',
        inside ? 'w partii objętej problemem' : 'poza partią objętą problemem',
        { entryId: cardEntry.entryId, classification: cardEntry.classification, window: cardEntry.window ?? null },
      ),
    );
  } else {
    results.push(result('KNOWN_ISSUE_WINDOW', null, false, 'not_applicable', NA));
  }

  // Customer history
  const history = snapshot?.customerHistory ?? [];
  const productId = product?.productId ?? snapshot?.selectedProduct?.productId ?? null;
  const sameProduct = productId === null ? 0 : history.filter((h) => h.productId === productId).length;
  results.push(
    result('CUSTOMER_HISTORY', null, false, 'info', `${history.length} (ten sam produkt: ${sameProduct})`, {
      count: history.length,
      sameProduct,
    }),
  );

  // Image
  results.push(
    image
      ? result(
          'IMAGE_SHOWS_DEVICE',
          null,
          false,
          image.deviceVisible ? 'pass' : 'fail',
          image.deviceVisible ? 'urządzenie widoczne' : 'brak urządzenia na zdjęciu',
        )
      : result('IMAGE_SHOWS_DEVICE', null, false, 'unverified', 'brak analizy zdjęcia'),
  );

  const hardFailed = results.some((r) => r.hard && r.status === 'fail');
  return {
    results,
    expectedByRules: hardFailed ? 'reject' : null,
    purchaseDate,
    purchaseDateVerified,
    daysSincePurchase: days,
    monthsSincePurchase: months,
    applicableEntry,
  };
}
