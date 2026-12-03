import type { OrderItem } from '../types';

export interface MismatchInput {
  category: string;
  model: string;
  purchaseDate: string;
}

export interface Mismatch {
  field: 'category' | 'model' | 'purchaseDate';
  form: string;
  order: string;
}

/** Differences between the form and the selected order item/date (empty form fields are skipped). */
export function computeMismatches(form: MismatchInput, item: OrderItem | null, orderDate: string): Mismatch[] {
  if (!item) return [];
  const out: Mismatch[] = [];
  if (form.category && form.category !== item.category) {
    out.push({ field: 'category', form: form.category, order: item.category });
  }
  if (form.model.trim() && form.model.trim().toLowerCase() !== item.name.trim().toLowerCase()) {
    out.push({ field: 'model', form: form.model.trim(), order: item.name });
  }
  if (form.purchaseDate && form.purchaseDate !== orderDate.slice(0, 10)) {
    out.push({ field: 'purchaseDate', form: form.purchaseDate, order: orderDate.slice(0, 10) });
  }
  return out;
}
