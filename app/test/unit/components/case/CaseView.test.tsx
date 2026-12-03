// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CaseView } from '@/components/case/CaseView';
import { createChatTransport } from '@/components/chat/transport';
import { S } from '@/ui/strings.pl';
import { makeDetail } from './fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('CaseView banners', () => {
  it('analysis_error: step name, stored message and Ponów calls retry', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('', { status: 200, headers: { 'content-type': 'text/event-stream' } }));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <CaseView
        initial={makeDetail({ status: 'analysis_error', failedStep: { step: 'image', messagePl: 'Model nie odpowiedział' } })}
      />,
    );
    expect(screen.getByText(S.caseView.analysisFailed(S.progress.steps.image))).toBeTruthy();
    expect(screen.getByText('Model nie odpowiedział')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: S.caseView.retry }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/cases/7/retry', { method: 'POST' }));
  });

  it('interrupted analysing shows the interrupted banner with Ponów', () => {
    render(<CaseView initial={makeDetail({ status: 'analysing', running: false })} />);
    expect(screen.getByText(S.caseView.analysisInterrupted)).toBeTruthy();
    expect(screen.getByRole('button', { name: S.caseView.retry })).toBeTruthy();
  });

  it('analysing + running polls every 3 s', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(Response.json(makeDetail({ status: 'analysing', running: true })));
    vi.stubGlobal('fetch', fetchMock);
    render(<CaseView initial={makeDetail({ status: 'analysing', running: true })} />);
    expect(screen.getByText(S.caseView.analysisRunning)).toBeTruthy();
    await vi.advanceTimersByTimeAsync(3100);
    expect(fetchMock).toHaveBeenCalledWith('/api/cases/7', expect.anything());
  });
});

describe('ChatPane in CaseView', () => {
  it('closed case disables the input and shows the final decision box', () => {
    render(
      <CaseView
        initial={makeDetail({ status: 'closed', finalDecision: 'accept', decisionSource: 'ai', decidedBusinessDate: '2026-07-02' })}
      />,
    );
    expect((screen.getByLabelText(S.chat.inputLabel) as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByText(S.panel.finalDecision)).toBeTruthy();
  });

  it('renders initial markdown messages', () => {
    render(<CaseView initial={makeDetail()} />);
    expect(screen.getByText('Odrzucenie')).toBeTruthy();
  });

  it('labels revision messages', () => {
    const d = makeDetail();
    d.messages.push({
      id: 2,
      seq: 2,
      role: 'assistant',
      uiMessage: { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'Nowa' }] },
      proposalVersion: 2,
    });
    render(<CaseView initial={d} />);
    expect(screen.getAllByText(S.chat.updatedProposal)).toHaveLength(1);
  });
});

describe('chat transport (TAC-003-03)', () => {
  it('sends only the last message in the body, case id in the path', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    const transport = createChatTransport(7, fetchMock as unknown as typeof fetch);
    const messages = [
      { id: 'a', role: 'assistant', parts: [{ type: 'text', text: 'stara' }] },
      { id: 'b', role: 'user', parts: [{ type: 'text', text: 'nowa' }] },
    ];
    await transport.sendMessages({
      chatId: '7',
      messages,
      trigger: 'submit-message',
      messageId: undefined,
      abortSignal: undefined,
    } as never);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('/api/cases/7/chat');
    expect(JSON.parse(init.body)).toEqual({ message: messages[1] });
  });
});
