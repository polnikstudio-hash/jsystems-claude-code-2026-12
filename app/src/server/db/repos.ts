import type { CaseType, HistoryEntry, OrderItem, OrderSnapshot, OrderStatus } from '@/domain/types';
import type { Db } from './connection';
import type {
  CaseListFilter,
  CaseRow,
  CaseRowColumns,
  DecideInput,
  MessageRow,
  NewCaseRow,
  NewMessage,
  NewProposalRow,
  ProposalRow,
} from './types';

type Sql = string | number | null;
type Raw = Record<string, unknown>;

const PAGE_SIZE = 50;
const now = () => new Date().toISOString();
const toJson = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));
const fromJson = (v: unknown): unknown => (typeof v === 'string' ? JSON.parse(v) : null);

// ---- meta -----------------------------------------------------------------

export const metaRepo = {
  categories(db: Db): string[] {
    return (db.prepare('SELECT DISTINCT category FROM products ORDER BY category').all() as { category: string }[]).map((r) => r.category);
  },
};

// ---- products -------------------------------------------------------------

const normalise = (s: string) => s.toLowerCase().trim().replace(/\s+/g, ' ');

export const productsRepo = {
  findByNormalisedName(db: Db, model: string): { productId: number; name: string; category: string } | null {
    const target = normalise(model);
    if (!target) return null;
    const rows = db.prepare('SELECT id, name, category FROM products').all() as { id: number; name: string; category: string }[];
    const exact = rows.filter((r) => normalise(r.name) === target);
    return exact.length === 1 ? { productId: exact[0].id, name: exact[0].name, category: exact[0].category } : null;
  },
  get(db: Db, productId: number): { productId: number; name: string; category: string } | null {
    const r = db.prepare('SELECT id, name, category FROM products WHERE id = ?').get(productId) as
      | { id: number; name: string; category: string }
      | undefined;
    return r ? { productId: r.id, name: r.name, category: r.category } : null;
  },
};

// ---- orders ---------------------------------------------------------------

export const ordersRepo = {
  getSnapshot(db: Db, orderId: number, opts: { selectedProductId?: number | null; excludeCaseId?: number | null }): OrderSnapshot | null {
    const order = db.prepare('SELECT id, customer_id, order_date, status FROM orders WHERE id = ?').get(orderId) as
      | { id: number; customer_id: number; order_date: string; status: OrderStatus }
      | undefined;
    if (!order) return null;
    const items = (
      db
        .prepare(
          `SELECT oi.product_id, p.name, p.category, oi.quantity, oi.unit_price
           FROM order_items oi JOIN products p ON p.id = oi.product_id
           WHERE oi.order_id = ? ORDER BY oi.id`,
        )
        .all(orderId) as { product_id: number; name: string; category: string; quantity: number; unit_price: number }[]
    ).map<OrderItem>((r) => ({ productId: r.product_id, name: r.name, category: r.category, quantity: r.quantity, unitPrice: r.unit_price }));
    const selectedProduct =
      opts.selectedProductId != null
        ? (items.find((i) => i.productId === opts.selectedProductId) ?? null)
        : items.length === 1
          ? items[0]
          : null;
    return {
      orderId: order.id,
      orderDate: order.order_date,
      status: order.status,
      customerId: order.customer_id,
      items,
      selectedProduct,
      customerHistory: ordersRepo.customerHistory(db, order.customer_id, opts.excludeCaseId),
    };
  },

  /** Sample complaints (historical) + all app cases of the customer (any status), newest first. */
  customerHistory(db: Db, customerId: number, excludeCaseId?: number | null): HistoryEntry[] {
    const rows = db
      .prepare(
        `SELECT date, product_id, product_name, type, reason_category, source FROM (
           SELECT c.created_at AS date, c.product_id, p.name AS product_name, c.type, c.reason_category,
                  'historical' AS source, c.id AS sort_id, 0 AS app
           FROM complaints c
           JOIN orders o ON o.id = c.order_id
           JOIN products p ON p.id = c.product_id
           WHERE o.customer_id = ?
           UNION ALL
           SELECT k.business_date, k.product_id, p.name, k.type, k.reason_category, 'app', k.id, 1
           FROM cases k
           JOIN products p ON p.id = k.product_id
           WHERE k.customer_id = ? AND k.id <> ?
         ) ORDER BY date DESC, app DESC, sort_id DESC`,
      )
      .all(customerId, customerId, excludeCaseId ?? -1) as {
      date: string;
      product_id: number;
      product_name: string;
      type: CaseType;
      reason_category: string;
      source: 'historical' | 'app';
    }[];
    return rows.map((r) => ({
      date: r.date,
      productId: r.product_id,
      productName: r.product_name,
      type: r.type,
      reasonCategory: r.reason_category,
      source: r.source,
    }));
  },
};

// ---- cases ----------------------------------------------------------------

type ColKind = 'json' | 'bool' | 'plain';
/** camelCase property -> [column, kind]. Doubles as the whitelist for dynamic column names. */
const CASE_COLUMNS: Record<keyof CaseRowColumns, [string, ColKind]> = {
  type: ['type', 'plain'],
  reasonCategory: ['reason_category', 'plain'],
  orderId: ['order_id', 'plain'],
  productId: ['product_id', 'plain'],
  customerId: ['customer_id', 'plain'],
  formJson: ['form_json', 'json'],
  orderSnapshotJson: ['order_snapshot_json', 'json'],
  imageOriginalPath: ['image_original_path', 'plain'],
  imageMime: ['image_mime', 'plain'],
  imageBytes: ['image_bytes', 'plain'],
  imageAnalysisJson: ['image_analysis_json', 'json'],
  ruleResultsJson: ['rule_results_json', 'json'],
  jevJson: ['jev_json', 'json'],
  routingJson: ['routing_json', 'json'],
  injectionFlag: ['injection_flag', 'bool'],
  status: ['status', 'plain'],
  pipelineJson: ['pipeline_json', 'json'],
  finalDecision: ['final_decision', 'plain'],
  decisionSource: ['decision_source', 'plain'],
  overrideReason: ['override_reason', 'plain'],
  decidedProposalVersion: ['decided_proposal_version', 'plain'],
  aiDecision: ['ai_decision', 'plain'],
  businessDate: ['business_date', 'plain'],
  decidedBusinessDate: ['decided_business_date', 'plain'],
  createdAt: ['created_at', 'plain'],
  updatedAt: ['updated_at', 'plain'],
  closedAt: ['closed_at', 'plain'],
};
const CASE_ENTRIES = Object.entries(CASE_COLUMNS) as [keyof CaseRowColumns, [string, ColKind]][];

function encode(kind: ColKind, v: unknown): Sql {
  if (v === undefined || v === null) return null;
  if (kind === 'json') return JSON.stringify(v);
  if (kind === 'bool') return v ? 1 : 0;
  return v as Sql;
}

function mapCase(r: Raw): CaseRow {
  const out: Record<string, unknown> = { id: r.id };
  for (const [prop, [col, kind]] of CASE_ENTRIES) {
    const v = r[col];
    out[prop] = kind === 'json' ? fromJson(v) : kind === 'bool' ? v === 1 : (v ?? null);
  }
  return out as unknown as CaseRow;
}

export const casesRepo = {
  create(db: Db, row: NewCaseRow): number {
    const ts = now();
    const full: Record<string, unknown> = { ...row, createdAt: ts, updatedAt: ts };
    if (full.pipelineJson === undefined) full.pipelineJson = {};
    const entries = CASE_ENTRIES.filter(([prop]) => full[prop] !== undefined);
    const cols = entries.map(([, [col]]) => col);
    const sql = `INSERT INTO cases (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
    const res = db.prepare(sql).run(...entries.map(([prop, [, kind]]) => encode(kind, full[prop])));
    return Number(res.lastInsertRowid);
  },

  update(db: Db, id: number, patch: Partial<CaseRowColumns>): void {
    const full: Record<string, unknown> = { ...patch, updatedAt: now() };
    const entries = CASE_ENTRIES.filter(([prop]) => full[prop] !== undefined);
    const sets = entries.map(([, [col]]) => `${col} = ?`).join(', ');
    db.prepare(`UPDATE cases SET ${sets} WHERE id = ?`).run(...entries.map(([prop, [, kind]]) => encode(kind, full[prop])), id);
  },

  get(db: Db, id: number): CaseRow | null {
    const r = db.prepare('SELECT * FROM cases WHERE id = ?').get(id) as Raw | undefined;
    return r ? mapCase(r) : null;
  },

  list(db: Db, filter: CaseListFilter): { items: CaseRow[]; total: number } {
    const where: string[] = [];
    const params: Sql[] = [];
    if (filter.status) {
      where.push('status = ?');
      params.push(filter.status);
    }
    if (filter.type) {
      where.push('type = ?');
      params.push(filter.type);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM cases ${w}`).get(...params) as { n: number }).n;
    const page = Math.max(1, Math.floor(filter.page ?? 1));
    const rows = db
      .prepare(`SELECT * FROM cases ${w} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, PAGE_SIZE, (page - 1) * PAGE_SIZE) as Raw[];
    return { items: rows.map(mapCase), total };
  },

  /** Atomic close: only succeeds while the status is still `to_decide`. */
  decide(db: Db, id: number, d: DecideInput): boolean {
    const ts = now();
    const own = !db.isTransaction;
    if (own) db.exec('BEGIN IMMEDIATE');
    try {
      const res = db
        .prepare(
          `UPDATE cases SET status = 'closed', final_decision = ?, decision_source = ?, override_reason = ?,
             decided_proposal_version = ?, ai_decision = ?, decided_business_date = ?, closed_at = ?, updated_at = ?
           WHERE id = ? AND status = ?`,
        )
        .run(d.finalDecision, d.decisionSource, d.overrideReason, d.decidedProposalVersion, d.aiDecision, d.decidedBusinessDate, ts, ts, id, d.expectStatus);
      if (own) db.exec('COMMIT');
      return Number(res.changes) > 0;
    } catch (e) {
      if (own) db.exec('ROLLBACK');
      throw e;
    }
  },
};

// ---- proposals ------------------------------------------------------------

function mapProposal(r: Raw): ProposalRow {
  return {
    id: r.id as number,
    caseId: r.case_id as number,
    version: r.version as number,
    decision: r.decision as ProposalRow['decision'],
    route: r.route as ProposalRow['route'],
    markdown: r.markdown as string,
    citedRuleIds: fromJson(r.cited_rule_ids_json),
    knownIssueQuote: (r.known_issue_quote as string | null) ?? null,
    conflicts: fromJson(r.conflicts_json),
    source: r.source as ProposalRow['source'],
    model: r.model as string,
    promptVariant: r.prompt_variant as ProposalRow['promptVariant'],
    createdAt: r.created_at as string,
  };
}

export const proposalsRepo = {
  /** Inserts the next version for the case atomically and returns it. */
  insert(db: Db, caseId: number, p: NewProposalRow): number {
    const row = db
      .prepare(
        `INSERT INTO case_proposals (case_id, version, decision, route, markdown, cited_rule_ids_json, known_issue_quote, conflicts_json, source, model, prompt_variant, created_at)
         SELECT ?, COALESCE(MAX(version), 0) + 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM case_proposals WHERE case_id = ?
         RETURNING version`,
      )
      .get(caseId, p.decision, p.route, p.markdown, toJson(p.citedRuleIds ?? []), p.knownIssueQuote, toJson(p.conflicts ?? []), p.source, p.model, p.promptVariant, p.createdAt ?? now(), caseId) as {
      version: number;
    };
    return row.version;
  },
  list(db: Db, caseId: number): ProposalRow[] {
    return (db.prepare('SELECT * FROM case_proposals WHERE case_id = ? ORDER BY version').all(caseId) as Raw[]).map(mapProposal);
  },
  latest(db: Db, caseId: number): ProposalRow | null {
    const r = db.prepare('SELECT * FROM case_proposals WHERE case_id = ? ORDER BY version DESC LIMIT 1').get(caseId) as Raw | undefined;
    return r ? mapProposal(r) : null;
  },
};

// ---- messages -------------------------------------------------------------

export const messagesRepo = {
  /** Appends with the next seq for the case and returns it. */
  append(db: Db, caseId: number, m: NewMessage): number {
    const row = db
      .prepare(
        `INSERT INTO case_messages (case_id, seq, role, ui_message_json, proposal_version, created_at)
         SELECT ?, COALESCE(MAX(seq), 0) + 1, ?, ?, ?, ? FROM case_messages WHERE case_id = ?
         RETURNING seq`,
      )
      .get(caseId, m.role, JSON.stringify(m.uiMessage), m.proposalVersion ?? null, now(), caseId) as { seq: number };
    return row.seq;
  },
  list(db: Db, caseId: number): MessageRow[] {
    return (db.prepare('SELECT * FROM case_messages WHERE case_id = ? ORDER BY seq').all(caseId) as Raw[]).map((r) => ({
      id: r.id as number,
      caseId: r.case_id as number,
      seq: r.seq as number,
      role: r.role as MessageRow['role'],
      uiMessage: fromJson(r.ui_message_json),
      proposalVersion: (r.proposal_version as number | null) ?? null,
      createdAt: r.created_at as string,
    }));
  },
};

// ---- customers (sample table, read-only) ------------------------------------

export const customersRepo = {
  /** Display name for the UI only; never sent to a model (PRD privacy rule). */
  displayName(db: Db, customerId: number): string | null {
    const r = db.prepare('SELECT name FROM customers WHERE id = ?').get(customerId) as { name: string } | undefined;
    return r?.name ?? null;
  },
};
