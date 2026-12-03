import { generateText, Output, type LanguageModel } from 'ai';
import { proposalDraftSchema } from '@/domain/schemas/model-outputs';
import type { ProposalDraft } from '@/domain/types';
import type { Policies } from '../policies';
import { buildFactsMarkdown, type CaseContext } from './facts';
import { isAbortError, ModelOutputError, ModelTimeoutError, reasoningOptions } from './models';
import { fillTemplate, readPrompt } from './prompts';

export type ProposalVariant = 'agent-return' | 'agent-complaint';

export function proposalPrompt(ctx: CaseContext, policies: Policies): { variant: ProposalVariant; system: string; user: string } {
  const variant: ProposalVariant = ctx.caseInput.type === 'complaint' ? 'agent-complaint' : 'agent-return';
  const system = fillTemplate(readPrompt(`${variant}.md`), {
    complaintsPolicy: policies.complaintsText,
    returnsPolicy: policies.returnsText,
  });
  const user = `Prepare the proposal for this case. Facts:\n\n${buildFactsMarkdown(ctx)}`;
  return { variant, system, user };
}

export interface ProposalResult {
  draft: ProposalDraft;
  model: string;
  promptVariant: ProposalVariant;
  latencyMs: number;
}

export interface ProposalClient {
  propose(ctx: CaseContext): Promise<ProposalResult>;
}

export function createProposalClient(opts: {
  model: LanguageModel;
  modelId: string;
  timeoutMs: number;
  reasoningEffort: string;
  policies: () => Policies;
}): ProposalClient {
  return {
    async propose(ctx) {
      const { variant, system, user } = proposalPrompt(ctx, opts.policies());
      const started = Date.now();
      try {
        const result = await generateText({
          model: opts.model,
          output: Output.object({ schema: proposalDraftSchema }),
          maxRetries: 1,
          abortSignal: AbortSignal.timeout(opts.timeoutMs),
          providerOptions: reasoningOptions(opts.reasoningEffort),
          system,
          prompt: user,
        });
        if (!result.output) throw new ModelOutputError('Agent returned no structured output');
        return { draft: result.output, model: opts.modelId, promptVariant: variant, latencyMs: Date.now() - started };
      } catch (e) {
        if (e instanceof ModelOutputError) throw e;
        if (isAbortError(e)) throw new ModelTimeoutError('agent');
        throw new ModelOutputError(e instanceof Error ? e.message : String(e));
      }
    },
  };
}
