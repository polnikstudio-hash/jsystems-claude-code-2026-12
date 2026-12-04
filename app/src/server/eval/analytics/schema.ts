import { z } from 'zod';

/** One scalar the answer table must contain: a number (tolerant match) or a text value (case-insensitive). */
const expectedValue = z.union([z.number(), z.string().min(1)]);

const base = { id: z.string().min(1), question: z.string().min(1), note: z.string().min(1) };

/**
 * Evaluation item of the analytics agent (ADR-005 §8):
 * - `clear`: a data-sql-result row set must contain every expected value;
 * - `ambiguous`: a clarifying answer (`data-clarification`) and no executed query;
 * - `unknown_product`: no invented numbers; a clarifying or "no such product" answer.
 */
export const questionSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('clear'), expected: z.array(expectedValue).min(1), numberTolerance: z.number().min(0).max(1).optional() }),
  z.object({ ...base, kind: z.literal('ambiguous') }),
  z.object({ ...base, kind: z.literal('unknown_product') }),
]);

export type AnalyticsQuestion = z.infer<typeof questionSchema>;

export class QuestionSetError extends Error {}

/** Parses the JSONL file; every line is validated, ids must be unique. */
export function parseQuestions(text: string): AnalyticsQuestion[] {
  const out: AnalyticsQuestion[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((line, i) => {
    if (line.trim() === '') return;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      throw new QuestionSetError(`line ${i + 1}: not valid JSON`);
    }
    const parsed = questionSchema.safeParse(json);
    if (!parsed.success) throw new QuestionSetError(`line ${i + 1}: ${parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
    if (seen.has(parsed.data.id)) throw new QuestionSetError(`line ${i + 1}: duplicate id ${parsed.data.id}`);
    seen.add(parsed.data.id);
    out.push(parsed.data);
  });
  return out;
}
