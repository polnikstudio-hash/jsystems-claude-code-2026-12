import { z } from 'zod';
import { S } from '@/ui/strings.pl';
import { CASE_TYPES, CATEGORIES, COMPLAINT_REASONS, FINAL_DECISIONS, RETURN_REASONS } from '../types';

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 485 760
export const MAX_REQUEST_BYTES = 11 * 1024 * 1024;
export const MAX_DESCRIPTION_CHARS = 5000;
export const MAX_CHAT_CHARS = 4000;
export const PHOTO_FORMATS = ['jpeg', 'png', 'webp'] as const;

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Text fields of the case form, shared by client and server (ADR-003 §4).
 * Values arrive as strings (form state / multipart). The photo is validated separately.
 */
export function makeCaseFormSchema(businessDate: string) {
  return z
    .object({
      type: z.enum(CASE_TYPES, { error: S.errors.typeRequired }),
      orderId: z
        .string()
        .trim()
        .optional()
        .transform((v) => (v ? v : null))
        .refine((v) => v === null || /^\d+$/.test(v), { message: S.errors.orderIdInvalid })
        .transform((v) => (v === null ? null : Number(v))),
      selectedProductId: z
        .string()
        .trim()
        .optional()
        .transform((v) => (v && /^\d+$/.test(v) ? Number(v) : null)),
      category: z.string({ error: S.errors.categoryRequired }).refine((v) => (CATEGORIES as readonly string[]).includes(v), {
        message: S.errors.categoryRequired,
      }),
      model: z.string({ error: S.errors.modelRequired }).trim().min(1, S.errors.modelRequired).max(200),
      purchaseDate: z
        .string({ error: S.errors.purchaseDateRequired })
        .regex(isoDate, S.errors.purchaseDateRequired)
        .refine((d) => d <= businessDate, { message: S.errors.purchaseAfterBusiness }),
      reasonCategory: z.string({ error: S.errors.reasonRequired }).min(1, S.errors.reasonRequired),
      description: z.string().max(MAX_DESCRIPTION_CHARS, S.errors.descriptionTooLong).optional().default(''),
    })
    .superRefine((v, ctx) => {
      const allowed: readonly string[] = v.type === 'complaint' ? COMPLAINT_REASONS : RETURN_REASONS;
      if (!allowed.includes(v.reasonCategory)) {
        ctx.addIssue({ code: 'custom', path: ['reasonCategory'], message: S.errors.reasonRequired });
      }
      if (v.type === 'complaint' && v.description.trim() === '') {
        ctx.addIssue({ code: 'custom', path: ['description'], message: S.errors.descriptionRequired });
      }
    });
}

export type CaseFormFields = z.input<ReturnType<typeof makeCaseFormSchema>>;
export type CaseFormParsed = z.output<ReturnType<typeof makeCaseFormSchema>>;

/** Maps Zod issues to {field: first Polish message}. */
export function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export const decisionRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('confirm') }),
  z.object({
    action: z.literal('override'),
    decision: z.enum(FINAL_DECISIONS),
    reason: z
      .string()
      .transform((s) => s.trim())
      .refine((s) => s.length >= 10, { message: S.errors.overrideReason }),
  }),
]);
export type DecisionRequest = z.infer<typeof decisionRequestSchema>;

export interface ErrorResponse {
  code: string;
  messagePl: string;
  fieldErrors?: Record<string, string>;
}
