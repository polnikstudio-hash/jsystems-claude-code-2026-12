import { fieldErrorsFrom, makeCaseFormSchema, MAX_PHOTO_BYTES, MAX_REQUEST_BYTES } from '@/domain/schemas/api';
import type { CaseInput } from '@/domain/types';
import { S } from '@/ui/strings.pl';
import { casesRepo, ordersRepo } from '../db';
import { PhotoValidationError, validatePhoto } from '../images';
import { createCase, runPipeline, type PipelineDeps, type PipelineEvent } from '../pipeline';
import { isRunning, tryLock, unlock } from '../pipeline/locks';
import { apiError, parseId, type ApiResult } from './handlers';

function json(r: ApiResult): Response {
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
}

const TEXT_FIELDS = ['type', 'orderId', 'selectedProductId', 'category', 'model', 'purchaseDate', 'reasonCategory', 'description'] as const;

/**
 * Starts the pipeline as an independent promise (it is not cancelled when the client disconnects)
 * and returns an SSE response that replays and follows its events (ADR-002 §3.5).
 */
function pipelineStream(caseId: number, deps: PipelineDeps): Response {
  const encoder = new TextEncoder();
  const buffered: string[] = [];
  let listener: ((chunk: string | null) => void) | null = null;
  let ended = false;
  const push = (chunk: string | null) => {
    if (chunk === null) ended = true;
    else buffered.push(chunk);
    listener?.(chunk);
  };
  const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

  push(frame('case', { caseId }));
  let failed: PipelineEvent | null = null;
  void runPipeline(caseId, deps, (e) => {
    if (e.status === 'error') failed = e;
    push(frame('step', e.message ? { step: e.step, status: e.status, message: e.message } : { step: e.step, status: e.status }));
  })
    .then((status) => {
      const f = failed as PipelineEvent | null;
      push(status === 'to_decide' || !f ? frame('done', { caseId, status }) : frame('error', { caseId, step: f.step, messagePl: f.message ?? S.errors.generic }));
    })
    .catch(() => push(frame('error', { caseId, step: null, messagePl: S.progress.stepErrors.generic })))
    .finally(() => {
      unlock(caseId);
      push(null);
    });

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of buffered) controller.enqueue(encoder.encode(c));
      if (ended) {
        controller.close();
        return;
      }
      listener = (chunk) => {
        try {
          if (chunk === null) controller.close();
          else controller.enqueue(encoder.encode(chunk));
        } catch {
          listener = null; // client went away; the pipeline keeps running
        }
      };
    },
    cancel() {
      listener = null;
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' } });
}

/** POST /api/cases (ADR-002 §5): validates the multipart form, stores the case and streams the pipeline. */
export async function createCaseRequest(req: Request, deps: PipelineDeps): Promise<Response> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > MAX_REQUEST_BYTES) return json(apiError(413, 'PHOTO_TOO_LARGE', S.errors.photoSize, { photo: S.errors.photoSize }));

  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return json(apiError(400, 'VALIDATION', S.errors.generic));
  }
  const raw: Record<string, string | undefined> = {};
  for (const k of TEXT_FIELDS) {
    const v = fd.get(k);
    raw[k] = typeof v === 'string' ? v : undefined;
  }
  const parsed = makeCaseFormSchema(deps.businessDate).safeParse(raw);
  const fieldErrors: Record<string, string> = parsed.success ? {} : fieldErrorsFrom(parsed.error);

  const file = fd.get('photo');
  let photo: Buffer | null = null;
  if (!(file instanceof Blob) || file.size === 0) fieldErrors.photo = S.errors.photoRequired;
  else if (file.size > MAX_PHOTO_BYTES) return json(apiError(413, 'PHOTO_TOO_LARGE', S.errors.photoSize, { photo: S.errors.photoSize }));
  else photo = Buffer.from(await file.arrayBuffer());

  let input: CaseInput | null = null;
  if (parsed.success) {
    const v = parsed.data;
    input = {
      type: v.type,
      reasonCategory: v.reasonCategory as CaseInput['reasonCategory'],
      orderId: v.orderId,
      selectedProductId: v.selectedProductId,
      category: v.category,
      model: v.model,
      purchaseDate: v.purchaseDate,
      description: v.description,
    };
    if (input.orderId != null) {
      const snap = ordersRepo.getSnapshot(deps.db, input.orderId, {});
      if (snap) {
        if (input.selectedProductId != null && !snap.items.some((i) => i.productId === input!.selectedProductId)) {
          fieldErrors.selectedProductId = S.errors.selectedProductNotInOrder;
        } else if (input.selectedProductId == null && snap.items.length > 1) {
          fieldErrors.selectedProductId = S.errors.productSelectionRequired;
        }
      }
    }
  }
  if (Object.keys(fieldErrors).length > 0 || !input || !photo) {
    return json(apiError(400, 'VALIDATION', S.errors.generic, fieldErrors));
  }

  let meta: Awaited<ReturnType<typeof validatePhoto>>;
  try {
    meta = await validatePhoto(photo);
  } catch (e) {
    if (e instanceof PhotoValidationError) return json(apiError(e.status, e.code, e.messagePl, { photo: e.messagePl }));
    throw e;
  }

  const caseId = await createCase(deps, input, photo, { mime: meta.mime, ext: meta.ext });
  tryLock(caseId);
  return pipelineStream(caseId, deps);
}

/** POST /api/cases/{id}/retry: allowed for `analysis_error` and for an interrupted `analysing` run. */
export async function retryCaseRequest(rawId: string, deps: PipelineDeps): Promise<Response> {
  const id = parseId(rawId);
  const c = id === null ? null : casesRepo.get(deps.db, id);
  if (!c) return json(apiError(404, 'CASE_NOT_FOUND', S.errors.caseNotFound));
  if (isRunning(c.id)) return json(apiError(409, 'ALREADY_RUNNING', S.errors.alreadyRunning));
  if (c.status !== 'analysis_error' && c.status !== 'analysing') return json(apiError(409, 'NOTHING_TO_RETRY', S.errors.nothingToRetry));
  if (!tryLock(c.id)) return json(apiError(409, 'ALREADY_RUNNING', S.errors.alreadyRunning));
  return pipelineStream(c.id, deps);
}
