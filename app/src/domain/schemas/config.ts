import { z } from 'zod';
import { JEV_QUESTION_IDS, KNOWN_ISSUE_CLASSES } from '../types';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const threshold = z.number().min(0.5).max(1);

/** config/jev-thresholds.json (ADR-000 D-10). */
export const thresholdsConfigSchema = z.object({
  version: z.literal(1),
  sourceReport: z.string().nullable(),
  thresholds: z.object(Object.fromEntries(JEV_QUESTION_IDS.map((id) => [id, threshold])) as Record<
    (typeof JEV_QUESTION_IDS)[number],
    typeof threshold
  >),
});
export type ThresholdsConfig = z.infer<typeof thresholdsConfigSchema>;

/** config/known-issues.json (ADR-001 §3.3). */
export const knownIssuesConfigSchema = z
  .array(
    z.object({
      productId: z.number().int().positive(),
      entryId: z.string().min(1),
      classification: z.enum(KNOWN_ISSUE_CLASSES),
      symptom: z.string(),
      window: z.object({ purchasedFrom: isoDate.optional(), purchasedTo: isoDate.optional() }).optional(),
      remedy: z.enum(['repair_or_replace', 'replace', 'paid_repair']).nullable().optional(),
    }),
  )
  .superRefine((entries, ctx) => {
    const seen = new Set<number>();
    for (const e of entries) {
      if (seen.has(e.productId)) ctx.addIssue({ code: 'custom', message: `duplicate productId ${e.productId}` });
      seen.add(e.productId);
    }
  });
