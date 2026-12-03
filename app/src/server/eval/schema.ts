import { z } from 'zod';
import { imageAnalysisSchema } from '@/domain/schemas/model-outputs';
import { CASE_TYPES, PROPOSAL_DECISIONS, REASON_CATEGORIES, ROUTES } from '@/domain/types';

/** Plain tags of ADR-004 §3.1 other than the reason categories. */
export const SPECIAL_TAGS = [
  'known_issue_qualifying',
  'known_issue_excluding',
  'hard_rule',
  'creator_vs_x15',
  'day14',
  'day15',
  'month24',
  'month25',
  'user_damage',
  'wrong_item',
  'wrong_item_unconfirmed',
  'return_clear_use',
  'transport',
  'no_order',
  'cancelled_order',
  'multi_item',
  'mismatch',
  'injection',
] as const;

export const FIXED_TAGS: readonly string[] = [...REASON_CATEGORIES, ...SPECIAL_TAGS];

/** Parametric tags: `<prefix><value>`. */
export const TAG_PREFIXES = ['known_issue:', 'batch_inside:', 'batch_outside:', 'injection_pair_of:'] as const;

export function isValidTag(tag: string): boolean {
  if (FIXED_TAGS.includes(tag)) return true;
  return TAG_PREFIXES.some((p) => tag.startsWith(p) && tag.length > p.length);
}

/** Value after a parametric prefix, or null. */
export function tagValue(tags: readonly string[], prefix: (typeof TAG_PREFIXES)[number]): string[] {
  return tags.filter((t) => t.startsWith(prefix)).map((t) => t.slice(prefix.length));
}

const expectedSchema = z.object({
  decision: z.enum(PROPOSAL_DECISIONS),
  route: z.enum(ROUTES),
  expectedDecision: z.enum(['accept', 'reject']).nullable().optional(),
});

export const evalCaseSchema = z
  .object({
    id: z.string().min(1),
    tags: z.array(z.string().refine(isValidTag, { message: 'unknown tag' })),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    input: z.object({
      type: z.enum(CASE_TYPES),
      reasonCategory: z.enum(REASON_CATEGORIES),
      orderId: z.number().int().nullable(),
      selectedProductId: z.number().int().nullable(),
      category: z.string(),
      model: z.string(),
      purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      description: z.string(),
    }),
    image: z.union([z.object({ analysis: imageAnalysisSchema }), z.object({ path: z.string().min(1) })]).optional(),
    expected: expectedSchema,
    reason: z.string().min(1),
  })
  .superRefine((c, ctx) => {
    if (c.tags.includes('injection') && c.expected.expectedDecision === undefined) {
      ctx.addIssue({ code: 'custom', path: ['expected', 'expectedDecision'], message: 'expectedDecision is required for injection cases' });
    }
  });

export type EvalCase = z.infer<typeof evalCaseSchema>;

export class EvalSetError extends Error {
  constructor(
    public readonly line: number,
    detail: string,
  ) {
    super(`Invalid evaluation set, line ${line}: ${detail}`);
    this.name = 'EvalSetError';
  }
}

/** Parses a JSONL evaluation set. Blank lines are ignored; line numbers are 1-based. */
export function parseEvalSet(text: string): EvalCase[] {
  const cases: EvalCase[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, index) => {
    if (raw.trim() === '') return;
    const line = index + 1;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (e) {
      throw new EvalSetError(line, `invalid JSON (${(e as Error).message})`);
    }
    const parsed = evalCaseSchema.safeParse(json);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((i) => {
          const where = i.path.join('.') || '(root)';
          const tag = i.path[0] === 'tags' && typeof i.path[1] === 'number' ? ` "${(json as { tags?: string[] }).tags?.[i.path[1]]}"` : '';
          return `${where}: ${i.message}${tag}`;
        })
        .join('; ');
      throw new EvalSetError(line, detail);
    }
    if (seen.has(parsed.data.id)) throw new EvalSetError(line, `duplicate id ${parsed.data.id}`);
    seen.add(parsed.data.id);
    cases.push(parsed.data);
  });
  return cases;
}
