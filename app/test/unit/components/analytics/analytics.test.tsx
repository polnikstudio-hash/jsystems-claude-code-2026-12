// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsChat } from '@/components/analytics/AnalyticsChat';
import { SqlResultTable } from '@/components/analytics/SqlResultTable';
import { createAnalyticsTransport } from '@/components/analytics/transport';
import type { SqlResultData } from '@/components/analytics/types';
import { S } from '@/ui/strings.pl';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Shape of the real executor result captured on 2026-12-03 (test/fixtures/captures/analytics-tool.json).
const result: SqlResultData = {
  status: 'ok',
  columns: ['produkt', 'liczba'],
  rows: [
    ['Nexon X15', 12],
    ['Pixelon P9 Pro', null],
  ],
  rowCount: 2,
  truncated: false,
  sqlExecuted: 'SELECT * FROM (SELECT name, 1 FROM products) LIMIT 201',
};

describe('SqlResultTable', () => {
  it('renders columns and rows, no truncation note, SQL hidden until "Pokaż SQL"', () => {
    render(<SqlResultTable result={result} />);
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['produkt', 'liczba']);
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('Nexon X15')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.queryByText(/Wyświetlono pierwsze/)).toBeNull();
    expect(screen.queryByText(result.sqlExecuted!)).toBeNull();

    const toggle = screen.getByRole('button', { name: S.analytics.showSql });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByText(result.sqlExecuted!)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: S.analytics.hideSql }));
    expect(screen.queryByText(result.sqlExecuted!)).toBeNull();
  });

  it('shows the truncation note with the row count', () => {
    render(<SqlResultTable result={{ ...result, truncated: true, rowCount: 200 }} />);
    expect(screen.getByText(S.analytics.truncatedNote(200))).toBeTruthy();
  });

  it('shows a note instead of a table for zero rows', () => {
    render(<SqlResultTable result={{ ...result, rows: [], rowCount: 0 }} />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(S.analytics.noRows)).toBeTruthy();
  });

  it('has no SQL toggle when nothing was executed', () => {
    render(<SqlResultTable result={{ ...result, sqlExecuted: null }} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('createAnalyticsTransport', () => {
  it('posts the session id and only the last message', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200, headers: { 'content-type': 'text/event-stream' } }));
    const transport = createAnalyticsTransport('sess-1', fetchMock as unknown as typeof fetch);
    const messages = [
      { id: 'a', role: 'user' as const, parts: [{ type: 'text' as const, text: 'pierwsze' }] },
      { id: 'b', role: 'user' as const, parts: [{ type: 'text' as const, text: 'drugie' }] },
    ];
    await transport.sendMessages({ chatId: 'sess-1', messages, abortSignal: undefined, trigger: 'submit-message', messageId: undefined });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/analytics/chat');
    expect(JSON.parse(init.body as string)).toEqual({ sessionId: 'sess-1', message: messages[1] });
  });
});

function sse(chunks: unknown[]): Response {
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } });
}

describe('AnalyticsChat', () => {
  function stubFetch() {
    let n = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      void init;
      if (url === '/api/analytics/sessions') return Response.json({ sessionId: `sess-${++n}` });
      return sse([
        { type: 'start', messageId: 'm1' },
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', delta: 'Złożono 12 reklamacji.' },
        { type: 'text-end', id: 't1' },
        { type: 'data-sql-result', id: 'call-1', data: result },
        { type: 'finish' },
      ]);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('creates a session on load and shows the empty state with three example questions', async () => {
    const fetchMock = stubFetch();
    render(<AnalyticsChat />);
    expect(await screen.findByText(S.analytics.emptyTitle)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/analytics/sessions', { method: 'POST' });
    for (const q of S.analytics.examples) expect(screen.getByRole('button', { name: q })).toBeTruthy();
    expect(S.analytics.examples).toHaveLength(3);
  });

  it('sends an example question with the session id and renders the table from the data part', async () => {
    const fetchMock = stubFetch();
    render(<AnalyticsChat />);
    fireEvent.click(await screen.findByRole('button', { name: S.analytics.examples[0] }));

    expect(await screen.findByText('Złożono 12 reklamacji.')).toBeTruthy();
    const chatCall = fetchMock.mock.calls.find((c) => c[0] === '/api/analytics/chat')!;
    const body = JSON.parse(chatCall[1]!.body as string) as { sessionId: string; message: { parts: { text: string }[] } };
    expect(body.sessionId).toBe('sess-1');
    expect(body.message.parts[0].text).toBe(S.analytics.examples[0]);
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByText('Pixelon P9 Pro')).toBeTruthy();
    expect(screen.queryByText(S.analytics.emptyTitle)).toBeNull();
    expect(screen.queryByText(result.sqlExecuted!)).toBeNull();
  });

  it('"Nowa rozmowa" starts a fresh session and clears the conversation', async () => {
    const fetchMock = stubFetch();
    render(<AnalyticsChat />);
    fireEvent.click(await screen.findByRole('button', { name: S.analytics.examples[0] }));
    await screen.findByRole('table');

    fireEvent.click(screen.getByRole('button', { name: S.analytics.newConversation }));
    expect(await screen.findByText(S.analytics.emptyTitle)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/analytics/sessions')).toHaveLength(2);
  });

  it('shows an error with a retry button when the session cannot be created', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('', { status: 500 })).mockResolvedValue(Response.json({ sessionId: 's' }));
    vi.stubGlobal('fetch', fetchMock);
    render(<AnalyticsChat />);
    expect(await screen.findByText(S.analytics.sessionFailed)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: S.analytics.retry }));
    await waitFor(() => expect(screen.getByText(S.analytics.emptyTitle)).toBeTruthy());
  });

  it('typed question is sent with Wyślij and the input is cleared', async () => {
    stubFetch();
    render(<AnalyticsChat />);
    const input = (await screen.findByLabelText(S.analytics.inputLabel)) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'Ile zwrotów?' } });
    fireEvent.click(screen.getByRole('button', { name: S.analytics.send }));
    expect(await screen.findByText('Ile zwrotów?')).toBeTruthy();
    expect(input.value).toBe('');
  });
});
