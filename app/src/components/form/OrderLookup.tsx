'use client';

import { useState } from 'react';
import { formatDatePl, S } from '@/ui/strings.pl';
import type { OrderLookupResponse } from './types';

interface Props {
  orderId: string;
  onOrderIdChange: (v: string) => void;
  order: OrderLookupResponse | null;
  onOrder: (o: OrderLookupResponse | null) => void;
  selectedProductId: number | null;
  onSelectProduct: (id: number) => void;
  orderIdError?: string;
  productError?: string;
}

export function OrderLookup(p: Props) {
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const { order } = p;

  async function load() {
    const id = p.orderId.trim();
    if (!id) return;
    setLoading(true);
    setLookupError(null);
    p.onOrder(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(id)}`);
      if (res.ok) {
        p.onOrder((await res.json()) as OrderLookupResponse);
      } else {
        let msg: string = res.status === 404 ? S.errors.orderNotFound : S.errors.generic;
        try {
          const j = (await res.json()) as { messagePl?: string };
          if (j.messagePl) msg = j.messagePl;
        } catch {
          /* keep default */
        }
        setLookupError(msg);
      }
    } catch {
      setLookupError(S.errors.generic);
    } finally {
      setLoading(false);
    }
  }

  const error = lookupError ?? p.orderIdError;

  return (
    <div>
      <label htmlFor="orderId" className="mb-1 block font-semibold text-brand-primary">
        {S.form.orderId} <span className="font-normal text-brand-steel">{S.form.orderIdHint}</span>
      </label>
      <div className="flex gap-2">
        <input
          id="orderId"
          className="field-input max-w-[240px]"
          inputMode="numeric"
          value={p.orderId}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            p.onOrderIdChange(e.target.value);
            setLookupError(null);
            if (order) p.onOrder(null);
          }}
        />
        <button type="button" className="btn btn-primary" disabled={loading || !p.orderId.trim()} onClick={load}>
          {loading ? S.form.orderLoading : S.form.loadOrder}
        </button>
      </div>
      {error && <p className="field-error">{error}</p>}

      {order && (
        <div className="mt-3 border border-[#c8ced6] bg-bg-light p-4" data-testid="order-box">
          <dl className="grid grid-cols-[180px_1fr] gap-y-1">
            <dt className="text-brand-steel">{S.form.orderBox.date}</dt>
            <dd>{formatDatePl(order.orderDate)}</dd>
            <dt className="text-brand-steel">{S.form.orderBox.status}</dt>
            <dd>{S.form.orderStatus[order.status] ?? order.status}</dd>
            <dt className="text-brand-steel">{S.form.orderBox.customer}</dt>
            <dd>{order.customerId}</dd>
          </dl>
          {order.status !== 'completed' && (
            <p role="alert" className="mt-2 font-semibold text-brand-error">
              {S.form.orderBox.statusWarning(S.form.orderStatus[order.status] ?? order.status)}
            </p>
          )}
          <fieldset id="selectedProductId" tabIndex={-1} className="mt-3">
            <legend className="font-semibold text-brand-primary">
              {order.items.length > 1 ? S.form.orderBox.selectProduct : S.form.orderBox.products}
            </legend>
            {order.items.map((it) =>
              order.items.length > 1 ? (
                <label key={it.productId} className="flex items-center gap-2 py-1">
                  <input
                    type="radio"
                    name="selectedProduct"
                    checked={p.selectedProductId === it.productId}
                    onChange={() => p.onSelectProduct(it.productId)}
                  />
                  {it.name} ({S.categories[it.category] ?? it.category}, {S.form.quantity(it.quantity)})
                </label>
              ) : (
                <p key={it.productId} className="py-1">
                  {it.name} ({S.categories[it.category] ?? it.category}, {S.form.quantity(it.quantity)})
                </p>
              ),
            )}
            {p.productError && <p className="field-error">{p.productError}</p>}
          </fieldset>
          <div className="mt-3">
            <button
              type="button"
              className="text-brand-accent underline"
              aria-expanded={showHistory}
              onClick={() => setShowHistory((v) => !v)}
            >
              {S.form.orderBox.history(order.history.length)}
            </button>
            {showHistory &&
              (order.history.length === 0 ? (
                <p className="mt-1">{S.form.orderBox.historyEmpty}</p>
              ) : (
                <ul className="mt-1 list-disc pl-5">
                  {order.history.map((h, i) => (
                    <li key={i}>
                      {formatDatePl(h.date)} — {h.productName}, {S.caseType[h.type] ?? h.type},{' '}
                      {S.reasons[h.reasonCategory] ?? h.reasonCategory}
                    </li>
                  ))}
                </ul>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
