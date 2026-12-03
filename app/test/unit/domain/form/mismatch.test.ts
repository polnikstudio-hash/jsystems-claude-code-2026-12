import { describe, expect, it } from 'vitest';
import { computeMismatches } from '@/domain/form/mismatch';

const item = { productId: 1, name: 'Nexon X15', category: 'laptop', quantity: 1, unitPrice: 100 };
const form = { category: 'laptop', model: 'Nexon X15', purchaseDate: '2026-06-01' };

describe('computeMismatches', () => {
  it('returns nothing when everything matches (model case/space-insensitive)', () => {
    expect(computeMismatches({ ...form, model: '  nexon x15 ' }, item, '2026-06-01')).toEqual([]);
  });
  it('flags model difference as one entry', () => {
    const r = computeMismatches({ ...form, model: 'Nexon X13 Air' }, item, '2026-06-01');
    expect(r).toEqual([{ field: 'model', form: 'Nexon X13 Air', order: 'Nexon X15' }]);
  });
  it('flags date-only difference', () => {
    const r = computeMismatches({ ...form, purchaseDate: '2026-05-30' }, item, '2026-06-01');
    expect(r).toEqual([{ field: 'purchaseDate', form: '2026-05-30', order: '2026-06-01' }]);
  });
  it('flags category difference', () => {
    expect(computeMismatches({ ...form, category: 'tablet' }, item, '2026-06-01')).toEqual([
      { field: 'category', form: 'tablet', order: 'laptop' },
    ]);
  });
  it('skips empty form fields and missing item', () => {
    expect(computeMismatches({ category: '', model: '', purchaseDate: '' }, item, '2026-06-01')).toEqual([]);
    expect(computeMismatches({ ...form, model: 'Other' }, null, '2026-06-01')).toEqual([]);
  });
});
