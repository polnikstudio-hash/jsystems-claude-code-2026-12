import fs from 'node:fs';
import { detectInjection } from '@/domain/injection';
import { guardProposal } from '@/domain/proposal/guard';
import { renderFirstMessage } from '@/domain/proposal/render';
import { computeRules } from '@/domain/rules';
import { route } from '@/domain/routing';
import type {
  CardEntry,
  CaseInput,
  CaseStatus,
  ImageAnalysis,
  JevResult,
  OrderSnapshot,
  PipelineStep,
  ProposalDraft,
  ResolvedProduct,
  RoutingResult,
  RulesOutput,
  Thresholds,
} from '@/domain/types';
import { S } from '@/ui/strings.pl';
import type { JevClient } from '../ai/jev';
import { ModelOutputError, ModelTimeoutError } from '../ai/models';
import type { ProposalClient } from '../ai/proposal';
import type { VisionClient } from '../ai/vision';
import { buildJevState, type CaseContext } from '../ai/facts';
import { casesRepo, messagesRepo, ordersRepo, productsRepo, proposalsRepo, type CaseRow, type Db } from '../db';
import { makeModelCopy, resolveStoredPath, storeOriginal } from '../images';
import type { ProductCard } from '../kb';
import type { Policies } from '../policies';
import { parsePipelineState, type PipelineState, type StepStatus } from './state';

export interface PipelineDeps {
  db: Db;
  uploadsDir: string;
  businessDate: string;
  vision: VisionClient;
  jev: JevClient;
  proposal: ProposalClient;
  cards: Map<number, ProductCard>;
  policies: Policies;
  thresholds: Thresholds;
  /** Optional hook for the evaluation runner: inputs needed to replay routing and the guard (ADR-004 §4). */
  observe?: (o: PipelineObservation) => void;
}

export interface PipelineObservation {
  routing: RoutingResult;
  draft: ProposalDraft;
  injectionHeuristic: boolean;
  cardEntry: CardEntry | null;
}

export interface PipelineEvent {
  step: PipelineStep;
  status: StepStatus;
  message?: string;
}

export class PipelineStepError extends Error {
  constructor(
    readonly step: PipelineStep,
    readonly messagePl: string,
    cause?: unknown,
  ) {
    super(`Pipeline step ${step} failed`, { cause });
  }
}

/** Order snapshot and product resolution (ADR-001 §3.1 step 0); pure lookups, recomputed on resume. */
function resolveCaseFacts(db: Db, input: CaseInput, caseId: number | null) {
  const snapshot: OrderSnapshot | null =
    input.orderId != null ? ordersRepo.getSnapshot(db, input.orderId, { selectedProductId: input.selectedProductId, excludeCaseId: caseId }) : null;
  let product: ResolvedProduct | null = null;
  if (snapshot?.selectedProduct) {
    const p = snapshot.selectedProduct;
    product = { productId: p.productId, name: p.name, category: p.category, status: 'verified' };
  } else {
    const found = productsRepo.findByNormalisedName(db, input.model);
    if (found) product = { ...found, status: 'unverified' };
  }
  return { snapshot, product };
}

/** Creates the case row and stores the original photo (ADR-002 §3.4). Status starts as `analysing`. */
/** `photo` may be null only for evaluation cases that carry a fixed image analysis. */
export async function createCase(
  deps: PipelineDeps,
  input: CaseInput,
  photo: Buffer | null,
  meta: { mime: string; ext: 'jpg' | 'png' | 'webp' } | null,
): Promise<number> {
  const { snapshot, product } = resolveCaseFacts(deps.db, input, null);
  const id = casesRepo.create(deps.db, {
    type: input.type,
    reasonCategory: input.reasonCategory,
    formJson: input,
    status: 'analysing',
    businessDate: deps.businessDate,
    // FK to the sample orders table: only a found order; the typed number stays in formJson (ORDER_NOT_FOUND).
    orderId: snapshot?.orderId ?? null,
    productId: product?.productId ?? null,
    customerId: snapshot?.customerId ?? null,
    orderSnapshotJson: snapshot,
    imageMime: meta?.mime ?? null,
    imageBytes: photo?.length ?? null,
    pipelineJson: { steps: {} },
  });
  if (photo && meta) {
    const rel = await storeOriginal(deps.uploadsDir, id, photo, meta.ext);
    casesRepo.update(deps.db, id, { imageOriginalPath: rel });
  }
  return id;
}

function stepError(step: PipelineStep, e: unknown): PipelineStepError {
  if (e instanceof PipelineStepError) return e;
  if (e instanceof ModelTimeoutError) return new PipelineStepError(step, S.progress.stepErrors.timeout, e);
  if (e instanceof ModelOutputError) return new PipelineStepError(step, S.progress.stepErrors.output, e);
  return new PipelineStepError(step, S.progress.stepErrors.generic, e);
}

/**
 * Runs the remaining steps of a case (ADR-001 §3.1). Each step's output is saved before the next starts;
 * a step with saved output is skipped, so a retry resumes at the first incomplete step (TAC-002-03).
 * Never throws: a failed step is persisted (status `analysis_error`) and emitted.
 */
export async function runPipeline(caseId: number, deps: PipelineDeps, emit: (e: PipelineEvent) => void): Promise<CaseStatus> {
  const { db } = deps;
  const initial = casesRepo.get(db, caseId);
  if (!initial) throw new Error(`Case ${caseId} not found`);
  const state: PipelineState = parsePipelineState(initial.pipelineJson);
  casesRepo.update(db, caseId, { status: 'analysing' });

  const mark = (step: PipelineStep, status: StepStatus, messagePl?: string) => {
    state.steps[step] = messagePl ? { status, messagePl } : { status };
    casesRepo.update(db, caseId, { pipelineJson: state });
    emit(messagePl ? { step, status, message: messagePl } : { step, status });
  };

  const input = initial.formJson as CaseInput;
  const { snapshot, product } = resolveCaseFacts(db, input, caseId);
  const cardEntry: CardEntry | null = product ? (deps.cards.get(product.productId)?.entry ?? null) : null;
  const row = (): CaseRow => casesRepo.get(db, caseId)!;
  let current: PipelineStep = 'image';

  try {
    // 1. Image analysis
    current = 'image';
    mark('image', 'running');
    let image = row().imageAnalysisJson as ImageAnalysis | null;
    if (!image) {
      let original: Buffer;
      try {
        original = fs.readFileSync(resolveStoredPath(deps.uploadsDir, initial.imageOriginalPath ?? ''));
      } catch (e) {
        throw new PipelineStepError('image', S.progress.stepErrors.photo, e);
      }
      const copy = await makeModelCopy(original);
      const wrongItem = input.type === 'return' && input.reasonCategory === 'wrong item delivered';
      const ordered = wrongItem && snapshot?.selectedProduct ? { name: snapshot.selectedProduct.name, category: snapshot.selectedProduct.category } : null;
      image = await deps.vision.analyse({ image: copy, caseInput: input, orderedProduct: ordered });
      casesRepo.update(db, caseId, { imageAnalysisJson: image });
    }
    mark('image', 'done');

    // 2. Rules (pure)
    current = 'rules';
    mark('rules', 'running');
    let rules = row().ruleResultsJson as RulesOutput | null;
    if (!rules) {
      rules = computeRules({
        caseInput: input,
        snapshot,
        product,
        cardEntry,
        image: { deviceVisible: image.deviceVisible, matchesDeclaredCategory: image.matchesDeclaredCategory },
        businessDate: initial.businessDate,
      });
      casesRepo.update(db, caseId, { ruleResultsJson: rules });
    }
    mark('rules', 'done');

    const injectionHeuristic = detectInjection(input.description, image.visibleText);
    const ctx: CaseContext = {
      caseInput: input,
      snapshot,
      productName: product?.name ?? null,
      cardEntry: rules.applicableEntry ?? cardEntry,
      image,
      rules,
      jev: null,
      routing: null,
      businessDate: initial.businessDate,
    };

    // 3. Jev (the client never throws; unavailable is a valid result)
    current = 'jev';
    mark('jev', 'running');
    let jev = row().jevJson as JevResult | null;
    if (!jev) {
      jev = await deps.jev.judge(buildJevState(ctx));
      casesRepo.update(db, caseId, { jevJson: jev });
    }
    mark('jev', 'done');

    // 4. Routing (pure) + 5. agent proposal, guard and first message
    current = 'agent';
    mark('agent', 'running');
    const routing: RoutingResult = route({
      caseType: input.type,
      reasonCategory: input.reasonCategory,
      orderProvided: input.orderId != null,
      rules,
      image,
      jev,
      injectionSuspected: injectionHeuristic,
      thresholds: deps.thresholds,
    });
    casesRepo.update(db, caseId, { routingJson: routing, injectionFlag: injectionHeuristic });

    const result = await deps.proposal.propose({ ...ctx, jev, routing });
    const guarded = guardProposal({
      caseType: input.type,
      reasonCategory: input.reasonCategory,
      draft: result.draft,
      routing,
      rules,
      validRuleIds: new Set(deps.policies.ruleIds),
      cardEntry: ctx.cardEntry,
    });
    deps.observe?.({ routing, draft: result.draft, injectionHeuristic, cardEntry: ctx.cardEntry });
    const markdown = renderFirstMessage(guarded);

    db.exec('BEGIN IMMEDIATE');
    try {
      const version = proposalsRepo.insert(db, caseId, {
        decision: guarded.decision,
        route: guarded.routing.route,
        markdown,
        citedRuleIds: guarded.citedRuleIds,
        knownIssueQuote: guarded.knownIssue?.quote ?? null,
        conflicts: guarded.routing.conflicts,
        source: 'pipeline',
        model: result.model,
        promptVariant: result.promptVariant,
      });
      messagesRepo.append(db, caseId, {
        role: 'assistant',
        uiMessage: { id: `case-${caseId}-proposal-${version}`, role: 'assistant', parts: [{ type: 'text', text: markdown }] },
        proposalVersion: version,
      });
      casesRepo.update(db, caseId, {
        routingJson: guarded.routing,
        injectionFlag: injectionHeuristic || result.draft.injectionSuspected,
        status: 'to_decide',
      });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    mark('agent', 'done');
    return 'to_decide';
  } catch (e) {
    const err = stepError(current, e);
    console.error(`[pipeline] case ${caseId} step ${err.step}:`, e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    state.steps[err.step] = { status: 'error', messagePl: err.messagePl };
    casesRepo.update(db, caseId, { pipelineJson: state, status: 'analysis_error' });
    emit({ step: err.step, status: 'error', message: err.messagePl });
    return 'analysis_error';
  }
}
