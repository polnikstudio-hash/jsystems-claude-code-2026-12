// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CaseForm } from '@/components/form/CaseForm';
import { S } from '@/ui/strings.pl';

const meta = {
  businessDate: '2026-07-01',
  categories: ['laptop', 'tablet'],
  reasonCategories: {
    complaint: ['battery issue', 'screen defect'],
    return: ['changed mind', 'wrong item delivered'],
  },
  upload: { maxBytes: 10485760, formats: ['image/jpeg', 'image/png', 'image/webp'] },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const label = (s: string) => new RegExp(s);
const requiredRe = /\(wymagany\)/;

function options(l: string) {
  const sel = screen.getByLabelText(label(l)) as HTMLSelectElement;
  return Array.from(sel.options).map((o) => o.value);
}

describe('CaseForm', () => {
  it('switches reason list and resets selection when type changes', () => {
    render(<CaseForm meta={meta} onSubmitted={() => {}} />);
    fireEvent.click(screen.getByRole('radio', { name: S.caseType.return }));
    expect(options(S.form.reason)).toEqual(['', 'changed mind', 'wrong item delivered']);
    fireEvent.change(screen.getByLabelText(label(S.form.reason)), { target: { value: 'changed mind' } });
    fireEvent.click(screen.getByRole('radio', { name: S.caseType.complaint }));
    expect(options(S.form.reason)).toEqual(['', 'battery issue', 'screen defect']);
    expect((screen.getByLabelText(label(S.form.reason)) as HTMLSelectElement).value).toBe('');
  });

  it('marks description as required for complaints only', () => {
    render(<CaseForm meta={meta} onSubmitted={() => {}} />);
    expect(screen.getByText(requiredRe)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: S.caseType.return }));
    expect(screen.queryByText(requiredRe)).toBeNull();
  });

  it('shows field errors on empty submit, keeps values and does not call fetch', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<CaseForm meta={meta} onSubmitted={() => {}} />);
    fireEvent.change(screen.getByLabelText(label(S.form.model)), { target: { value: 'Nexon' } });
    fireEvent.click(screen.getByRole('button', { name: S.form.submit }));
    expect(screen.getByText(S.errors.categoryRequired)).toBeTruthy();
    expect(screen.getByText(S.errors.photoRequired)).toBeTruthy();
    expect(screen.getByText(S.errors.descriptionRequired)).toBeTruthy();
    expect((screen.getByLabelText(label(S.form.model)) as HTMLInputElement).value).toBe('Nexon');
    expect(document.activeElement).toBe(screen.getByLabelText(label(S.form.category)));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the photo type error on selecting a GIF', () => {
    render(<CaseForm meta={meta} onSubmitted={() => {}} />);
    const input = screen.getByLabelText(label(S.form.photo)) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.gif', { type: 'image/gif' })] } });
    expect(screen.getByText(S.errors.photoType)).toBeTruthy();
  });

  it('maps 400 fieldErrors from the server back onto fields', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ code: 'VALIDATION', messagePl: 'x', fieldErrors: { model: 'Serwer: zły model' } }),
        {
          status: 400,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    render(<CaseForm meta={meta} onSubmitted={() => {}} />);
    fireEvent.change(screen.getByLabelText(label(S.form.category)), { target: { value: 'laptop' } });
    fireEvent.change(screen.getByLabelText(label(S.form.model)), { target: { value: 'Nexon' } });
    fireEvent.change(screen.getByLabelText(label(S.form.purchaseDate)), { target: { value: '2026-06-01' } });
    fireEvent.change(screen.getByLabelText(label(S.form.reason)), { target: { value: 'battery issue' } });
    fireEvent.change(screen.getByLabelText(label(S.form.description)), { target: { value: 'Nie działa' } });
    fireEvent.change(screen.getByLabelText(label(S.form.photo)), {
      target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: S.form.submit }));
    await waitFor(() => expect(screen.getByText('Serwer: zły model')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/cases');
    expect((init.body as FormData).get('model')).toBe('Nexon');
  });
});
