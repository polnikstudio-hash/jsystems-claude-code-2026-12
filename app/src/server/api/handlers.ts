import fs from 'node:fs';
import { CASE_STATUSES, CASE_TYPES, CATEGORIES, COMPLAINT_REASONS, RETURN_REASONS, type CaseStatus, type CaseType } from '@/domain/types';
import { decisionRequestSchema, fieldErrorsFrom, MAX_PHOTO_BYTES, type ErrorResponse } from '@/domain/schemas/api';
import { S } from '@/ui/strings.pl';
import { casesRepo, customersRepo, messagesRepo, ordersRepo, proposalsRepo, type CaseRow, type Db } from '../db';
import { resolveStoredPath } from '../images';
import { isRunning } from '../pipeline/locks';
import { failedStep, parsePipelineState } from '../pipeline/state';

/** Framework-free handler result; route files turn it into a `Response`. */
export interface ApiResult<T = unknown> {
  status: number;
  body: T;
}

export function apiError(status: number, code: string, messagePl: string, fieldErrors?: Record<string, string>): ApiResult<ErrorResponse> {
  return { status, body: fieldErrors ? { code, messagePl, fieldErrors } : { code, messagePl } };
}

export const PHOTO_FORMATS = ['image/jpeg', 'image/png', 'image/webp'] as const;

export function metaResponse(businessDate: string) {
  return {
    businessDate,
    categories: [...CATEGORIES],
    reasonCategories: { complaint: [...COMPLAINT_REASONS], return: [...RETURN_REASONS] },
    upload: { maxBytes: MAX_PHOTO_BYTES, formats: [...PHOTO_FORMATS] },
  };
}

/** Strict positive integer from a path segment or query value. */
export function parseId(raw: string | null | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function lookupOrder(db: Db, raw: string, hasCard: (productId: number) => boolean): ApiResult {
  const orderId = parseId(raw);
  if (orderId === null) return apiError(400, 'INVALID_ORDER_ID', S.errors.orderIdInvalid);
  const snap = ordersRepo.getSnapshot(db, orderId, {});
  if (!snap) return apiError(404, 'ORDER_NOT_FOUND', S.errors.orderNotFound);
  return {
    status: 200,
    body: {
      orderId: snap.orderId,
      orderDate: snap.orderDate,
      status: snap.status,
      customerId: snap.customerId,
      items: snap.items.map((i) => ({ ...i, hasCard: hasCard(i.productId) })),
      history: snap.customerHistory.map((h) => ({ date: h.date, productName: h.productName, type: h.type, reasonCategory: h.reasonCategory, source: h.source })),
    },
  };
}

function listItem(c: CaseRow) {
  const form = (c.formJson ?? {}) as { model?: string };
  return {
    id: c.id,
    displayNo: `#${c.id}`,
    createdAt: c.createdAt,
    type: c.type,
    model: form.model ?? '',
    reasonCategory: c.reasonCategory,
    status: c.status,
    finalDecision: c.finalDecision,
    decisionSource: c.decisionSource,
  };
}

export function listCases(db: Db, params: URLSearchParams): ApiResult {
  const status = params.get('status');
  const type = params.get('type');
  const pageRaw = params.get('page');
  if (status && !(CASE_STATUSES as readonly string[]).includes(status)) return apiError(400, 'INVALID_FILTER', S.errors.generic);
  if (type && !(CASE_TYPES as readonly string[]).includes(type)) return apiError(400, 'INVALID_FILTER', S.errors.generic);
  const page = pageRaw === null ? 1 : parseId(pageRaw);
  if (page === null) return apiError(400, 'INVALID_FILTER', S.errors.generic);
  const r = casesRepo.list(db, { status: (status || undefined) as CaseStatus | undefined, type: (type || undefined) as CaseType | undefined, page });
  return { status: 200, body: { items: r.items.map(listItem), total: r.total } };
}

function notFound() {
  return apiError(404, 'CASE_NOT_FOUND', S.errors.caseNotFound);
}

export function buildCaseDetail(db: Db, c: CaseRow) {
  const proposals = proposalsRepo.list(db, c.id);
  const latestProposal = proposals.at(-1) ?? null;
  return {
    ...c,
    displayNo: `#${c.id}`,
    proposals,
    messages: messagesRepo.list(db, c.id),
    latestProposal,
    confirmAllowed: c.status === 'to_decide' && latestProposal?.route === 'auto',
    running: isRunning(c.id),
    failedStep: c.status === 'analysis_error' ? failedStep(parsePipelineState(c.pipelineJson)) : null,
    customerName: c.customerId != null ? customersRepo.displayName(db, c.customerId) : null,
  };
}

export function caseDetail(db: Db, rawId: string): ApiResult {
  const id = parseId(rawId);
  const c = id === null ? null : casesRepo.get(db, id);
  if (!c) return notFound();
  return { status: 200, body: buildCaseDetail(db, c) };
}

export function caseImage(db: Db, uploadsDir: string, rawId: string): ApiResult | { status: 200; bytes: Buffer; mime: string } {
  const id = parseId(rawId);
  const c = id === null ? null : casesRepo.get(db, id);
  if (!c?.imageOriginalPath || !c.imageMime) return notFound();
  try {
    return { status: 200, bytes: fs.readFileSync(resolveStoredPath(uploadsDir, c.imageOriginalPath)), mime: c.imageMime };
  } catch {
    return notFound();
  }
}

/** Confirm or override (ADR-002 §5 decision semantics). The repo update re-checks the status atomically. */
export function decideCase(db: Db, rawId: string, body: unknown, businessDate: string): ApiResult {
  const id = parseId(rawId);
  const c = id === null ? null : casesRepo.get(db, id);
  if (!c) return notFound();
  const parsed = decisionRequestSchema.safeParse(body);
  if (!parsed.success) return apiError(400, 'VALIDATION', S.errors.generic, fieldErrorsFrom(parsed.error));
  if (c.status === 'closed') return apiError(409, 'CASE_CLOSED', S.errors.caseClosed);
  const latest = proposalsRepo.latest(db, c.id);
  if (c.status !== 'to_decide' || !latest) return apiError(409, 'CASE_NOT_READY', S.errors.caseNotReady);
  const req = parsed.data;
  let ok: boolean;
  if (req.action === 'confirm') {
    if (latest.route !== 'auto' || !(['accept', 'reject', 'partial_refund'] as const).includes(latest.decision as never)) {
      return apiError(409, 'CONFIRM_NOT_ALLOWED', S.errors.confirmNotAllowed);
    }
    ok = casesRepo.decide(db, c.id, {
      finalDecision: latest.decision as 'accept' | 'reject' | 'partial_refund',
      decisionSource: 'ai',
      overrideReason: null,
      decidedProposalVersion: latest.version,
      aiDecision: latest.decision,
      decidedBusinessDate: businessDate,
      expectStatus: 'to_decide',
    });
  } else {
    ok = casesRepo.decide(db, c.id, {
      finalDecision: req.decision,
      decisionSource: 'human',
      overrideReason: req.reason,
      decidedProposalVersion: latest.version,
      aiDecision: latest.decision,
      decidedBusinessDate: businessDate,
      expectStatus: 'to_decide',
    });
  }
  if (!ok) return apiError(409, 'CASE_CLOSED', S.errors.caseClosed);
  return { status: 200, body: buildCaseDetail(db, casesRepo.get(db, c.id)!) };
}
