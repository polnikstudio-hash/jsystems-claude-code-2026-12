'use client';

import { useChat } from '@ai-sdk/react';
import type { UIMessage } from 'ai';
import { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { S } from '@/ui/strings.pl';
import type { CaseDetail } from '../case/types';
import { createChatTransport } from './transport';

interface Props {
  detail: CaseDetail;
  onReplyFinished: () => void;
}

const storageKey = (caseId: number) => `chat-draft-${caseId}`;

function readDraft(caseId: number): string {
  try {
    return window.localStorage.getItem(storageKey(caseId)) ?? '';
  } catch {
    return '';
  }
}

function writeDraft(caseId: number, value: string) {
  try {
    if (value) window.localStorage.setItem(storageKey(caseId), value);
    else window.localStorage.removeItem(storageKey(caseId));
  } catch {
    /* storage unavailable */
  }
}

function textOf(m: UIMessage): string {
  return m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
}

function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        skipHtml
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer" className="text-brand-accent underline">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

export function ChatPane({ detail, onReplyFinished }: Props) {
  const caseId = detail.id;
  const closed = detail.status === 'closed';
  const disabled = closed || detail.status !== 'to_decide';
  const transport = useMemo(() => createChatTransport(caseId), [caseId]);
  const initial = useMemo(() => detail.messages.map((m) => m.uiMessage as UIMessage), []); // eslint-disable-line react-hooks/exhaustive-deps
  const revisionIds = useMemo(
    () =>
      new Set(
        detail.messages.filter((m) => (m.proposalVersion ?? 0) > 1).map((m) => (m.uiMessage as UIMessage).id),
      ),
    [detail.messages],
  );
  const finished = useRef(onReplyFinished);
  useEffect(() => {
    finished.current = onReplyFinished;
  });
  const { messages, sendMessage, regenerate, status, error } = useChat({
    id: String(caseId),
    messages: initial,
    transport,
    onFinish: () => finished.current(),
  });
  const [input, setInput] = useState('');
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Restore after hydration (localStorage is not available during SSR).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setInput(readDraft(caseId));
  }, [caseId]);
  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: 'end' });
  }, [messages, status]);

  const busy = status === 'submitted' || status === 'streaming';

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || busy || disabled) return;
    void sendMessage({ text });
    setInput('');
    writeDraft(caseId, '');
  }

  return (
    <section className="flex min-h-[520px] flex-col border border-[#c8ced6]">
      <h2 className="border-b border-[#c8ced6] px-4 py-2 text-[16px] font-semibold">{S.caseView.chatHeading}</h2>
      <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {messages.map((m) => {
          const isUser = m.role === 'user';
          const isRevision = revisionIds.has(m.id);
          return (
            <div key={m.id} data-role={m.role} className={isUser ? 'flex justify-end' : 'flex justify-start'}>
              <div className={`max-w-[85%] px-4 py-2 ${isUser ? 'bg-bg-light' : 'border border-[#c8ced6] bg-white'}`}>
                <div className="mb-1 text-[12px] font-semibold text-brand-steel">{isUser ? S.chat.you : S.chat.agent}</div>
                {isRevision && <div className="mb-1 text-[12px] font-bold text-brand-green-dark">{S.chat.updatedProposal}</div>}
                <Markdown text={textOf(m)} />
              </div>
            </div>
          );
        })}
        {busy && <p className="text-brand-steel">{S.chat.typing}</p>}
        {error && (
          <div role="alert" className="border border-brand-error p-3">
            <p className="font-semibold text-brand-error">{S.chat.sendFailed}</p>
            <button type="button" className="btn btn-primary mt-2" onClick={() => void regenerate()}>
              {S.chat.retry}
            </button>
          </div>
        )}
        <div ref={bottom} />
      </div>
      {closed && <p className="border-t border-[#c8ced6] px-4 py-2 text-brand-steel">{S.chat.closed}</p>}
      <form onSubmit={submit} className="flex gap-2 border-t border-[#c8ced6] p-3">
        <textarea
          aria-label={S.chat.inputLabel}
          className="field-input"
          rows={2}
          placeholder={S.chat.placeholder}
          value={input}
          disabled={disabled}
          onChange={(e) => {
            setInput(e.target.value);
            writeDraft(caseId, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e);
          }}
        />
        <button type="submit" className="btn btn-primary" disabled={disabled || busy || !input.trim()}>
          {S.chat.send}
        </button>
      </form>
    </section>
  );
}
