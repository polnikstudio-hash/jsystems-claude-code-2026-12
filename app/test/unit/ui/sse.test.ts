import { describe, expect, it } from 'vitest';
import { createSseParser, readSseBody } from '@/ui/sse';

describe('SSE parser', () => {
  it('parses events split across chunks', () => {
    const p = createSseParser();
    const out = [
      ...p.push('event: case\ndata: {"caseI'),
      ...p.push('d":7}\n\nevent: step\ndata: {"step":"image","status":"running"}\n'),
      ...p.push('\n'),
    ];
    expect(out).toEqual([
      { event: 'case', data: { caseId: 7 } },
      { event: 'step', data: { step: 'image', status: 'running' } },
    ]);
  });

  it('handles CRLF line endings', () => {
    const p = createSseParser();
    const out = p.push('event: done\r\ndata: {"caseId":1,"status":"to_decide"}\r\n\r\n');
    expect(out).toEqual([{ event: 'done', data: { caseId: 1, status: 'to_decide' } }]);
  });

  it('flushes a final event without trailing blank line', () => {
    const p = createSseParser();
    expect(p.push('event: done\ndata: {"caseId":2}\n')).toEqual([]);
    expect(p.flush()).toEqual([{ event: 'done', data: { caseId: 2 } }]);
  });

  it('ignores comments and joins multi-line data', () => {
    const p = createSseParser();
    const out = p.push(': keep-alive\n\nevent: x\ndata: {"a":\ndata: 1}\n\n');
    expect(out).toEqual([{ event: 'x', data: { a: 1 } }]);
  });

  it('reads a ReadableStream body byte by byte', async () => {
    const text = 'event: case\ndata: {"caseId":5}\n\nevent: done\ndata: {"caseId":5,"status":"to_decide"}';
    const bytes = new TextEncoder().encode(text);
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const b of bytes) c.enqueue(new Uint8Array([b]));
        c.close();
      },
    });
    const events: string[] = [];
    await readSseBody(body, (e) => events.push(e.event));
    expect(events).toEqual(['case', 'done']);
  });
});
