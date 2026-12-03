// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DecisionDialog } from '@/components/panel/DecisionDialog';
import { DecisionPanel } from '@/components/panel/DecisionPanel';
import { S } from '@/ui/strings.pl';
import { makeDetail } from './fixtures';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DecisionPanel', () => {
  it('disables Confirm with a tooltip listing routing reasons when route is not auto', () => {
    render(<DecisionPanel detail={makeDetail()} onDetailChange={vi.fn()} onRefetch={vi.fn()} />);
    const btn = screen.getByRole('button', { name: S.panel.confirm }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    const tip = btn.closest('[title]')?.getAttribute('title') ?? '';
    expect(tip).toContain(S.reasonLabels.NO_ORDER);
  });

  it('enables Confirm when confirmAllowed and posts confirm', async () => {
    const closed = makeDetail({ status: 'closed', finalDecision: 'accept', decisionSource: 'ai' });
    const fetchMock = vi.fn().mockResolvedValue(Response.json(closed));
    vi.stubGlobal('fetch', fetchMock);
    const onDetailChange = vi.fn();
    render(
      <DecisionPanel
        detail={makeDetail({ confirmAllowed: true, routingJson: { route: 'auto', reasons: [], conflicts: [] } })}
        onDetailChange={onDetailChange}
        onRefetch={vi.fn()}
      />,
    );
    const btn = screen.getByRole('button', { name: S.panel.confirm }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    await waitFor(() => expect(onDetailChange).toHaveBeenCalledWith(closed));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/cases/7/decision');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: 'confirm' });
  });

  it('shows rules, Jev table with "niepewne", and routing label', () => {
    render(<DecisionPanel detail={makeDetail()} onDetailChange={vi.fn()} onRefetch={vi.fn()} />);
    expect(screen.getByText(S.ruleNames.RETURN_WINDOW)).toBeTruthy();
    expect(screen.getByText(S.ruleStatus.fail)).toBeTruthy();
    expect(screen.getByText(S.panel.uncertain)).toBeTruthy();
    expect(screen.getByText('91%')).toBeTruthy();
    expect(screen.getByText(S.route.human)).toBeTruthy();
  });

  it('shows "Jev niedostępny" and tolerates null JSON columns', () => {
    render(
      <DecisionPanel
        detail={makeDetail({
          jevJson: { status: 'unavailable', model: 'm', errors: [], latencyMs: 1, attempts: 1 },
          ruleResultsJson: null,
          routingJson: null,
          imageAnalysisJson: null,
        })}
        onDetailChange={vi.fn()}
        onRefetch={vi.fn()}
      />,
    );
    expect(screen.getAllByText(S.panel.jevUnavailable).length).toBeGreaterThan(0);
  });

  it('closed case: FinalDecisionBox shown, buttons disabled', () => {
    render(
      <DecisionPanel
        detail={makeDetail({
          status: 'closed',
          finalDecision: 'partial_refund',
          decisionSource: 'human',
          overrideReason: 'Powód decyzji pracownika',
          decidedBusinessDate: '2026-07-02',
        })}
        onDetailChange={vi.fn()}
        onRefetch={vi.fn()}
      />,
    );
    expect(screen.getByText(S.finalDecision.partial_refund)).toBeTruthy();
    expect(screen.getByText(S.source.human)).toBeTruthy();
    expect(screen.getByText('Powód decyzji pracownika')).toBeTruthy();
    expect(screen.getByText('02.07.2026')).toBeTruthy();
    expect((screen.getByRole('button', { name: S.panel.confirm }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: S.panel.override }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('DecisionDialog', () => {
  const setup = () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(makeDetail({ status: 'closed' })));
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    render(<DecisionDialog caseId={7} onClose={vi.fn()} onSaved={onSaved} onConflict={vi.fn()} />);
    return { fetchMock, onSaved };
  };

  it('blocks a reason of 10 spaces and a short reason', () => {
    const { fetchMock } = setup();
    const ta = screen.getByLabelText(S.dialog.reason);
    for (const v of ['          ', 'krótki', '   krótki   ']) {
      fireEvent.change(ta, { target: { value: v } });
      fireEvent.click(screen.getByRole('button', { name: S.dialog.save }));
      expect(screen.getByText(S.errors.overrideReason)).toBeTruthy();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the trimmed reason and chosen decision', async () => {
    const { fetchMock, onSaved } = setup();
    fireEvent.click(screen.getByLabelText(S.finalDecision.reject));
    fireEvent.change(screen.getByLabelText(S.dialog.reason), { target: { value: '  Uzasadnienie dłuższe  ' } });
    fireEvent.click(screen.getByRole('button', { name: S.dialog.save }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      action: 'override',
      decision: 'reject',
      reason: 'Uzasadnienie dłuższe',
    });
  });

  it('shows messagePl and refetches on 409', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ code: 'CASE_CLOSED', messagePl: 'Zamknięte już' }, { status: 409 }));
    vi.stubGlobal('fetch', fetchMock);
    const onConflict = vi.fn();
    render(<DecisionDialog caseId={7} onClose={vi.fn()} onSaved={vi.fn()} onConflict={onConflict} />);
    fireEvent.change(screen.getByLabelText(S.dialog.reason), { target: { value: 'Uzasadnienie dłuższe' } });
    fireEvent.click(screen.getByRole('button', { name: S.dialog.save }));
    expect(await screen.findByText('Zamknięte już')).toBeTruthy();
    expect(onConflict).toHaveBeenCalled();
  });
});
