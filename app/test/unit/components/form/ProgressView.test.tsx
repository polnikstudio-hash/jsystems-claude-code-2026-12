// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProgressView } from '@/components/progress/ProgressView';
import { S } from '@/ui/strings.pl';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

function sseResponse(text: string, status = 200) {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(text));
      c.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream' } });
}

afterEach(() => {
  cleanup();
  push.mockReset();
  vi.unstubAllGlobals();
});

const errorStream =
  'event: case\ndata: {"caseId":9}\n\n' +
  'event: step\ndata: {"step":"image","status":"done"}\n\n' +
  'event: error\ndata: {"caseId":9,"step":"rules","messagePl":"Coś poszło nie tak"}\n\n';

describe('ProgressView', () => {
  it('shows error, calls retry, then navigates on done', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(sseResponse('event: done\ndata: {"caseId":9,"status":"to_decide"}\n\n'));
    vi.stubGlobal('fetch', fetchMock);
    render(<ProgressView initial={sseResponse(errorStream)} />);
    expect(await screen.findByText('Coś poszło nie tak')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: S.progress.retry }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/cases/9'));
    expect(fetchMock).toHaveBeenCalledWith('/api/cases/9/retry', { method: 'POST' });
  });

  it('shows "already running" on 409 from retry', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 'ALREADY_RUNNING', messagePl: 'x' }), {
        status: 409,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ProgressView initial={sseResponse(errorStream)} />);
    fireEvent.click(await screen.findByRole('button', { name: S.progress.retry }));
    expect(await screen.findByText(S.errors.alreadyRunning)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('renders four steps in an aria-live list', async () => {
    render(<ProgressView initial={sseResponse(errorStream)} />);
    await screen.findByText('Coś poszło nie tak');
    const list = screen.getByRole('list');
    expect(list.getAttribute('aria-live')).toBe('polite');
    expect(list.querySelectorAll('li')).toHaveLength(4);
  });
});
