'use client';

import { useState } from 'react';
import { computeMismatches } from '@/domain/form/mismatch';
import { fieldErrorsFrom, makeCaseFormSchema } from '@/domain/schemas/api';
import { S } from '@/ui/strings.pl';
import { MismatchWarnings } from './MismatchWarnings';
import { OrderLookup } from './OrderLookup';
import { PhotoInput } from './PhotoInput';
import { checkPhoto } from './photo';
import type { MetaResponse, OrderLookupResponse } from './types';

type CaseType = 'complaint' | 'return';
type Errors = Record<string, string>;

interface Props {
  meta: MetaResponse;
  /** Called with the SSE response of POST /api/cases once the server accepted the form. */
  onSubmitted: (response: Response) => void;
}

const FOCUS_ORDER = [
  'orderId',
  'selectedProductId',
  'category',
  'model',
  'purchaseDate',
  'reasonCategory',
  'description',
  'photo',
];

export function CaseForm({ meta, onSubmitted }: Props) {
  const [type, setType] = useState<CaseType>('complaint');
  const [orderId, setOrderId] = useState('');
  const [order, setOrder] = useState<OrderLookupResponse | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [category, setCategory] = useState('');
  const [model, setModel] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [reasonCategory, setReasonCategory] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const schema = makeCaseFormSchema(meta.businessDate);
  const reasons = meta.reasonCategories[type];
  const items = order?.items ?? [];
  const selectedItem = items.length === 1 ? items[0] : (items.find((i) => i.productId === selectedProductId) ?? null);
  const mismatches = order ? computeMismatches({ category, model, purchaseDate }, selectedItem, order.orderDate) : [];

  function values(overrides: Partial<Record<string, string>> = {}) {
    return { type, orderId, category, model, purchaseDate, reasonCategory, description, ...overrides };
  }

  function collectErrors(v = values(), file = photo): Errors {
    const r = schema.safeParse(v);
    const out: Errors = r.success ? {} : fieldErrorsFrom(r.error);
    if (order && items.length > 1 && selectedProductId === null)
      out.selectedProductId = S.errors.productSelectionRequired;
    if (!file) out.photo = S.errors.photoRequired;
    return out;
  }

  function validateField(name: string, overrides: Partial<Record<string, string>> = {}) {
    const all = collectErrors(values(overrides));
    setErrors((prev) => {
      const next = { ...prev };
      if (all[name]) next[name] = all[name];
      else delete next[name];
      return next;
    });
  }

  function focusFirst(errs: Errors) {
    const first = FOCUS_ORDER.find((k) => errs[k]);
    if (first) document.getElementById(first)?.focus();
  }

  function selectPhoto(f: File | null) {
    if (!f) {
      setPhoto(null);
      setErrors((p) => ({ ...p, photo: S.errors.photoRequired }));
      return;
    }
    const msg = checkPhoto(f);
    if (msg) {
      setPhoto(null);
      setErrors((p) => ({ ...p, photo: msg }));
    } else {
      setPhoto(f);
      setErrors((p) => {
        const n = { ...p };
        delete n.photo;
        return n;
      });
    }
  }

  function handleOrder(o: OrderLookupResponse | null) {
    setOrder(o);
    setSelectedProductId(null);
    if (o && o.items.length === 1) {
      const it = o.items[0];
      setSelectedProductId(it.productId);
      if (!category && meta.categories.includes(it.category)) setCategory(it.category);
      if (!model.trim()) setModel(it.name);
      if (!purchaseDate) setPurchaseDate(o.orderDate.slice(0, 10));
    }
  }

  function changeType(t: CaseType) {
    setType(t);
    setReasonCategory('');
    setErrors((p) => {
      const n = { ...p };
      delete n.reasonCategory;
      delete n.description;
      return n;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const errs = collectErrors();
    setErrors(errs);
    if (Object.keys(errs).length > 0 || !photo) {
      focusFirst(errs);
      return;
    }
    const fd = new FormData();
    fd.set('type', type);
    if (orderId.trim()) fd.set('orderId', orderId.trim());
    if (order && selectedProductId !== null) fd.set('selectedProductId', String(selectedProductId));
    fd.set('category', category);
    fd.set('model', model);
    fd.set('purchaseDate', purchaseDate);
    fd.set('reasonCategory', reasonCategory);
    fd.set('description', description);
    fd.set('photo', photo);

    setSubmitting(true);
    try {
      const res = await fetch('/api/cases', { method: 'POST', body: fd });
      if (res.ok && (res.headers.get('content-type') ?? '').includes('text/event-stream')) {
        onSubmitted(res);
        return;
      }
      let body: { messagePl?: string; fieldErrors?: Errors } = {};
      try {
        body = await res.json();
      } catch {
        /* non-JSON */
      }
      let next: Errors;
      if (res.status === 400 && body.fieldErrors) next = body.fieldErrors;
      else if (res.status === 413 || res.status === 415)
        next = { photo: body.messagePl ?? (res.status === 413 ? S.errors.photoSize : S.errors.photoType) };
      else next = { form: body.messagePl ?? S.errors.generic };
      setErrors(next);
      focusFirst(next);
    } catch {
      setErrors({ form: S.errors.generic });
    } finally {
      setSubmitting(false);
    }
  }

  const err = (k: string) => (errors[k] ? <p className="field-error">{errors[k]}</p> : null);
  const lbl = 'mb-1 block font-semibold text-brand-primary';

  return (
    <form noValidate onSubmit={submit} className="max-w-[720px] space-y-4">
      <h1 className="text-[30px] font-light">{S.form.title}</h1>

      <fieldset>
        <legend className={lbl}>{S.form.type}</legend>
        <div className="flex">
          {(['complaint', 'return'] as const).map((t) => (
            <label
              key={t}
              className={`cursor-pointer border border-[#c8ced6] px-5 py-2 font-semibold ${type === t ? 'bg-brand-primary text-white' : 'bg-white text-brand-primary'}`}
            >
              <input type="radio" name="type" className="sr-only" checked={type === t} onChange={() => changeType(t)} />
              {S.caseType[t]}
            </label>
          ))}
        </div>
      </fieldset>

      <OrderLookup
        orderId={orderId}
        onOrderIdChange={setOrderId}
        order={order}
        onOrder={handleOrder}
        selectedProductId={selectedProductId}
        onSelectProduct={(id) => {
          setSelectedProductId(id);
          setErrors((p) => {
            const n = { ...p };
            delete n.selectedProductId;
            return n;
          });
        }}
        orderIdError={errors.orderId}
        productError={errors.selectedProductId}
      />

      <div>
        <label htmlFor="category" className={lbl}>
          {S.form.category}
        </label>
        <select
          id="category"
          className="field-input"
          value={category}
          aria-invalid={errors.category ? true : undefined}
          onChange={(e) => setCategory(e.target.value)}
          onBlur={() => validateField('category')}
        >
          <option value="">{S.form.choose}</option>
          {meta.categories.map((c) => (
            <option key={c} value={c}>
              {S.categories[c] ?? c}
            </option>
          ))}
        </select>
        {err('category')}
      </div>

      <div>
        <label htmlFor="model" className={lbl}>
          {S.form.model}
        </label>
        <input
          id="model"
          className="field-input"
          value={model}
          aria-invalid={errors.model ? true : undefined}
          onChange={(e) => setModel(e.target.value)}
          onBlur={() => validateField('model')}
        />
        {err('model')}
      </div>

      <div>
        <label htmlFor="purchaseDate" className={lbl}>
          {S.form.purchaseDate}
        </label>
        <input
          id="purchaseDate"
          type="date"
          max={meta.businessDate}
          className="field-input max-w-[240px]"
          value={purchaseDate}
          aria-invalid={errors.purchaseDate ? true : undefined}
          onChange={(e) => setPurchaseDate(e.target.value)}
          onBlur={() => validateField('purchaseDate')}
        />
        {err('purchaseDate')}
      </div>

      <div>
        <label htmlFor="reasonCategory" className={lbl}>
          {S.form.reason}
        </label>
        <select
          id="reasonCategory"
          className="field-input"
          value={reasonCategory}
          aria-invalid={errors.reasonCategory ? true : undefined}
          onChange={(e) => setReasonCategory(e.target.value)}
          onBlur={() => validateField('reasonCategory')}
        >
          <option value="">{S.form.choose}</option>
          {reasons.map((r) => (
            <option key={r} value={r}>
              {S.reasons[r] ?? r}
            </option>
          ))}
        </select>
        {err('reasonCategory')}
      </div>

      <div>
        <label htmlFor="description" className={lbl}>
          {S.form.description}{' '}
          <span className="font-normal text-brand-steel">
            {type === 'complaint' ? S.form.descriptionRequired : S.form.descriptionOptional}
          </span>
        </label>
        <textarea
          id="description"
          rows={5}
          className="field-input"
          value={description}
          aria-invalid={errors.description ? true : undefined}
          onChange={(e) => setDescription(e.target.value)}
          onBlur={() => validateField('description')}
        />
        {err('description')}
      </div>

      <PhotoInput file={photo} error={errors.photo} onSelect={selectPhoto} />

      <MismatchWarnings mismatches={mismatches} />

      {errors.form && (
        <p role="alert" className="field-error">
          {errors.form}
        </p>
      )}

      <button type="submit" className="btn btn-primary" disabled={submitting}>
        {submitting ? S.form.submitting : S.form.submit}
      </button>
    </form>
  );
}
