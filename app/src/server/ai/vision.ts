import { generateText, Output, type LanguageModel } from 'ai';
import { imageAnalysisCoreSchema } from '@/domain/schemas/model-outputs';
import type { CaseInput, ImageAnalysis } from '@/domain/types';
import { isAbortError, ModelOutputError, ModelTimeoutError } from './models';
import { fillTemplate, readPrompt } from './prompts';

export interface VisionRequest {
  image: { data: Buffer; mediaType: string; width: number; height: number; bytes: number };
  caseInput: Pick<CaseInput, 'type' | 'category' | 'model' | 'reasonCategory'>;
  /** Ordered product, only for "wrong item delivered" with a found order (ADR-001 §3.6). */
  orderedProduct?: { name: string; category: string } | null;
}

export function visionPrompt(req: VisionRequest): { variant: 'vision-complaint' | 'vision-return'; system: string } {
  const variant = req.caseInput.type === 'complaint' ? 'vision-complaint' : 'vision-return';
  const ordered = req.caseInput.type === 'return' && req.caseInput.reasonCategory === 'wrong item delivered' ? req.orderedProduct : null;
  const system = fillTemplate(readPrompt(`${variant}.md`), {
    category: req.caseInput.category,
    model: req.caseInput.model,
    reasonCategory: req.caseInput.reasonCategory,
    orderedProductBlock: ordered ? `- Ordered product (from the order): ${ordered.name}, category ${ordered.category}` : '',
    orderedProductInstruction: ordered
      ? `is the photographed device the ordered product "${ordered.name}" (${ordered.category})? yes / no / unclear.`
      : 'must be null (no ordered product to compare with).',
  });
  return { variant, system };
}

export interface VisionClient {
  analyse(req: VisionRequest): Promise<ImageAnalysis>;
}

export function createVisionClient(opts: { model: LanguageModel; modelId: string; timeoutMs: number }): VisionClient {
  return {
    async analyse(req) {
      const { variant, system } = visionPrompt(req);
      const started = Date.now();
      try {
        const result = await generateText({
          model: opts.model,
          output: Output.object({ schema: imageAnalysisCoreSchema }),
          temperature: 0,
          maxRetries: 1,
          abortSignal: AbortSignal.timeout(opts.timeoutMs),
          system,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Analyse this photo and return the structured result.' },
                { type: 'image', image: req.image.data, mediaType: req.image.mediaType },
              ],
            },
          ],
        });
        const core = result.output;
        if (!core) throw new ModelOutputError('Vision model returned no structured output');
        const ordered = req.caseInput.type === 'return' && req.caseInput.reasonCategory === 'wrong item delivered' && req.orderedProduct;
        return {
          ...core,
          matchesOrderedProduct: ordered ? (core.matchesOrderedProduct ?? 'unclear') : null,
          resaleableAsNew: req.caseInput.type === 'complaint' ? null : core.resaleableAsNew,
          model: opts.modelId,
          promptVariant: variant,
          sentWidth: req.image.width,
          sentHeight: req.image.height,
          sentBytes: req.image.bytes,
          latencyMs: Date.now() - started,
        };
      } catch (e) {
        if (e instanceof ModelOutputError) throw e;
        if (isAbortError(e)) throw new ModelTimeoutError('image');
        throw new ModelOutputError(e instanceof Error ? e.message : String(e));
      }
    },
  };
}
