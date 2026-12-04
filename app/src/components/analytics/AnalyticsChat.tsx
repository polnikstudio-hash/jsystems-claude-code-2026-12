'use client';

import { useChat } from '@ai-sdk/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { S } from '@/ui/strings.pl';
import { SqlResultTable } from './SqlResultTable';
import { createAnalyticsTransport } from './transport';
import type { AnalyticsUIMessage } from './types';

function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown skipHtml>{text}</ReactMarkdown>
    </div>
  );
}

function ChatSession({ sessionId, onNew }: { sessionId: string; onNew: () => void }) {
  const transport = useMemo(() => createAnalyticsTransport(sessionId), [sessionId]);
  const { messages, sendMessage, regenerate, status, error } = useChat<AnalyticsUIMessage>({ id: sessionId, transport });
  const [input, setInput] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const busy = status === 'submitted' || status === 'streaming';

  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, status]);

  function send(text: string) {
    const value = text.trim();
    if (!value || busy) return;
    void sendMessage({ text: value });
    setInput('');
  }

  return (
    <section className="flex min-h-[560px] w-full flex-col border border-[#c8ced6]">
      <div className="flex items-center justify-between border-b border-[#c8ced6] px-4 py-2">
        <h2 className="text-[16px] font-semibold">{S.analytics.title}</h2>
        <button type="button" className="btn btn-secondary" onClick={onNew}>
          {S.analytics.newConversation}
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {messages.length === 0 && (
          <div className="py-6 text-center">
            <p className="mb-4 text-[16px] font-semibold">{S.analytics.emptyTitle}</p>
            <p className="mb-2 text-[13px] text-brand-steel">{S.analytics.examplesLabel}</p>
            <ul className="mx-auto flex max-w-[640px] flex-col gap-2">
              {S.analytics.examples.map((q) => (
                <li key={q}>
                  <button type="button" className="btn btn-secondary w-full text-left" disabled={busy} onClick={() => send(q)}>
                    {q}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {messages.map((m) => {
          const isUser = m.role === 'user';
          return (
            <div key={m.id} data-role={m.role} className={isUser ? 'flex justify-end' : 'flex justify-start'}>
              <div className={`max-w-[95%] px-4 py-2 ${isUser ? 'bg-bg-light' : 'w-full border border-[#c8ced6] bg-white'}`}>
                <div className="mb-1 text-[12px] font-semibold text-brand-steel">{isUser ? S.analytics.you : S.analytics.agent}</div>
                {m.parts.map((p, i) => {
                  if (p.type === 'text') return p.text ? <Markdown key={i} text={p.text} /> : null;
                  if (p.type === 'data-sql-result') return <SqlResultTable key={p.id ?? i} result={p.data} />;
                  return null;
                })}
              </div>
            </div>
          );
        })}
        {busy && <p className="text-brand-steel">{S.analytics.typing}</p>}
        {error && (
          <div role="alert" className="border border-brand-error p-3">
            <p className="font-semibold text-brand-error">{S.analytics.sendFailed}</p>
            <button type="button" className="btn btn-primary mt-2" onClick={() => void regenerate()}>
              {S.analytics.retry}
            </button>
          </div>
        )}
        <div ref={bottom} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex gap-2 border-t border-[#c8ced6] p-3"
      >
        <textarea
          aria-label={S.analytics.inputLabel}
          className="field-input"
          rows={2}
          maxLength={2000}
          placeholder={S.analytics.placeholder}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !input.trim()}>
          {S.analytics.send}
        </button>
      </form>
    </section>
  );
}

/** Analytics page body: one session per page load and per "Nowa rozmowa" (ADR-005 3.1). */
export function AnalyticsChat() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const start = useCallback(async () => {
    setFailed(false);
    setSessionId(null);
    try {
      const res = await fetch('/api/analytics/sessions', { method: 'POST' });
      if (!res.ok) throw new Error(String(res.status));
      setSessionId(((await res.json()) as { sessionId: string }).sessionId);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void start();
  }, [start]);

  if (failed) {
    return (
      <div role="alert" className="border border-brand-error p-3">
        <p className="font-semibold text-brand-error">{S.analytics.sessionFailed}</p>
        <button type="button" className="btn btn-primary mt-2" onClick={() => void start()}>
          {S.analytics.retry}
        </button>
      </div>
    );
  }
  if (!sessionId) return null;
  return <ChatSession key={sessionId} sessionId={sessionId} onNew={() => void start()} />;
}
