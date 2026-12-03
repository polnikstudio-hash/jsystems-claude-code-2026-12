export interface SseEvent {
  event: string;
  data: unknown;
}

/** Incremental text/event-stream parser (handles split chunks, CRLF, missing final blank line). */
export function createSseParser() {
  let buffer = '';

  function parseBlock(block: string): SseEvent | null {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line === '' || line.startsWith(':')) continue;
      const idx = line.indexOf(':');
      const field = idx === -1 ? line : line.slice(0, idx);
      const value = idx === -1 ? '' : line.slice(idx + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length === 0) return null;
    const raw = data.join('\n');
    try {
      return { event, data: JSON.parse(raw) };
    } catch {
      return { event, data: raw };
    }
  }

  return {
    push(chunk: string): SseEvent[] {
      buffer += chunk;
      buffer = buffer.replace(/\r\n/g, '\n').replace(/\r(?!$)/g, '\n');
      const out: SseEvent[] = [];
      let i: number;
      while ((i = buffer.indexOf('\n\n')) !== -1) {
        const ev = parseBlock(buffer.slice(0, i));
        buffer = buffer.slice(i + 2);
        if (ev) out.push(ev);
      }
      return out;
    },
    flush(): SseEvent[] {
      const rest = buffer.replace(/\r\n?/g, '\n');
      buffer = '';
      const ev = rest.trim() ? parseBlock(rest) : null;
      return ev ? [ev] : [];
    },
  };
}

/** Reads a fetch response body to the end, calling onEvent for each parsed event. */
export async function readSseBody(body: ReadableStream<Uint8Array>, onEvent: (e: SseEvent) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const e of parser.push(decoder.decode(value, { stream: true }))) onEvent(e);
  }
  for (const e of parser.push(decoder.decode())) onEvent(e);
  for (const e of parser.flush()) onEvent(e);
}
