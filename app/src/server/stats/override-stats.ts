import type { Db } from '../db';

/** ADR-005 3.5 / section 4: override statistics over closed cases. */
export interface OverrideTotals {
  closed: number;
  confirmedAi: number;
  overridden: number;
  humanSame: number;
  humanOnly: number;
  /** overridden / closed; 0 when there are no closed cases. */
  overrideShare: number;
}

export interface OverrideBreakdownRow {
  /** Type, reason category or product name (null when the case has no product). */
  key: string | null;
  closed: number;
  confirmedAi: number;
  overridden: number;
  humanSame: number;
  humanOnly: number;
  overrideShare: number;
}

export interface OverrideReason {
  caseId: number;
  displayNo: string;
  product: string | null;
  aiDecision: string | null;
  finalDecision: string | null;
  reason: string | null;
}

export interface OverrideStats {
  totals: OverrideTotals;
  byType: OverrideBreakdownRow[];
  byReason: OverrideBreakdownRow[];
  byProduct: OverrideBreakdownRow[];
  reasons: OverrideReason[];
}

/**
 * Bucket of one closed case (ADR-005 3.5). Uses `cases.ai_decision`, the decision of the proposal
 * shown at decision time. A closed case that matches none of these (not produced by the decide path)
 * gets NULL and is counted in `closed` only.
 */
const BUCKET_SQL = `CASE
  WHEN decision_source = 'ai' THEN 'confirmed_ai'
  WHEN decision_source = 'human' AND ai_decision IN ('accept', 'reject', 'partial_refund') AND final_decision <> ai_decision THEN 'overridden'
  WHEN decision_source = 'human' AND ai_decision IN ('accept', 'reject', 'partial_refund') AND final_decision = ai_decision THEN 'human_same'
  WHEN decision_source = 'human' AND ai_decision IN ('needs_human', 'needs_info') THEN 'human_only'
  ELSE NULL END`;

/** One row per closed case with its bucket and product name. */
const CLOSED_SQL = `SELECT c.id, c.type, c.reason_category, c.final_decision, c.ai_decision, c.override_reason,
    p.name AS product_name, ${BUCKET_SQL} AS bucket
  FROM cases c LEFT JOIN products p ON p.id = c.product_id
  WHERE c.status = 'closed'`;

const COUNTS_SQL = `COUNT(*) AS closed,
  COUNT(CASE WHEN bucket = 'confirmed_ai' THEN 1 END) AS confirmed_ai,
  COUNT(CASE WHEN bucket = 'overridden' THEN 1 END) AS overridden,
  COUNT(CASE WHEN bucket = 'human_same' THEN 1 END) AS human_same,
  COUNT(CASE WHEN bucket = 'human_only' THEN 1 END) AS human_only`;

interface CountRow {
  closed: number;
  confirmed_ai: number;
  overridden: number;
  human_same: number;
  human_only: number;
}

function share(overridden: number, closed: number): number {
  return closed > 0 ? overridden / closed : 0;
}

function toTotals(r: CountRow): OverrideTotals {
  return {
    closed: r.closed,
    confirmedAi: r.confirmed_ai,
    overridden: r.overridden,
    humanSame: r.human_same,
    humanOnly: r.human_only,
    overrideShare: share(r.overridden, r.closed),
  };
}

/** Groups closed cases by a fixed SQL expression (column name or product name), most closed first. */
function breakdown(db: Db, keyExpr: string): OverrideBreakdownRow[] {
  const rows = db
    .prepare(`SELECT ${keyExpr} AS key, ${COUNTS_SQL} FROM (${CLOSED_SQL}) GROUP BY key ORDER BY closed DESC, key ASC`)
    .all() as unknown as (CountRow & { key: string | null })[];
  return rows.map((r) => ({
    key: r.key,
    closed: r.closed,
    confirmedAi: r.confirmed_ai,
    overridden: r.overridden,
    humanSame: r.human_same,
    humanOnly: r.human_only,
    overrideShare: share(r.overridden, r.closed),
  }));
}

export function overrideStats(db: Db): OverrideStats {
  const totals = toTotals(db.prepare(`SELECT ${COUNTS_SQL} FROM (${CLOSED_SQL})`).get() as unknown as CountRow);

  const reasons = (
    db
      .prepare(
        `SELECT id, product_name, ai_decision, final_decision, override_reason
         FROM (${CLOSED_SQL}) WHERE bucket = 'overridden' ORDER BY id DESC`,
      )
      .all() as {
      id: number;
      product_name: string | null;
      ai_decision: string | null;
      final_decision: string | null;
      override_reason: string | null;
    }[]
  ).map<OverrideReason>((r) => ({
    caseId: r.id,
    displayNo: `#${r.id}`,
    product: r.product_name,
    aiDecision: r.ai_decision,
    finalDecision: r.final_decision,
    reason: r.override_reason,
  }));

  return {
    totals,
    byType: breakdown(db, 'type'),
    byReason: breakdown(db, 'reason_category'),
    byProduct: breakdown(db, 'product_name'),
    reasons,
  };
}
