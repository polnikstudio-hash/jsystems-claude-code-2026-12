import { describe, expect, it } from 'vitest';
import { fieldErrorsFrom, makeCaseFormSchema } from '@/domain/schemas/api';
import { S } from '@/ui/strings.pl';

const schema = makeCaseFormSchema('2026-07-01');
const base = { category: 'laptop', model: 'Nexon', purchaseDate: '2026-06-01', description: '   ' };

describe('form schema messages (ADR-003 §8)', () => {
  it('complaint with spaces-only description gives the required message', () => {
    const r = schema.safeParse({ ...base, type: 'complaint', reasonCategory: 'battery issue' });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrorsFrom(r.error).description).toBe(S.errors.descriptionRequired);
  });
  it('return with empty description is valid', () => {
    const r = schema.safeParse({ ...base, type: 'return', reasonCategory: 'changed mind', description: '' });
    expect(r.success).toBe(true);
  });
});
