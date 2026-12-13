export interface SsePostOptions {
  url: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
  onStatus?: (message: string) => void;
}

/**
 * Consumes a POST text/event-stream endpoint cleanly with heartbeat tolerance
 * so transient model retries never trigger false proxy disconnects.
 */
export async function readSsePost<TResult>(options: SsePostOptions): Promise<TResult> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 60000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(options.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options.body ?? {}),
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream')) {
      const text = await res.text();
      let errMsg = `Server merespons HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed.error) errMsg = parsed.error;
      } catch {
        if (text.trim()) errMsg = text.trim();
      }
      throw new Error(errMsg);
    }

    if (!res.body) {
      throw new Error('Browser tidak mendukung pembacaan stream respons.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: TResult | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const lines = block.split(/\r?\n/);
        let eventType = 'message';
        const dataLines: string[] = [];

        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventType = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }

        if (dataLines.length === 0) continue;
        const rawData = dataLines.join('\n');

        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(rawData) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (eventType === 'ping') {
          continue;
        }
        if (eventType === 'status' && typeof payload.message === 'string') {
          options.onStatus?.(payload.message);
        } else if (eventType === 'error') {
          throw new Error(
            typeof payload.error === 'string' ? payload.error : 'Analisa AI gagal diproses.'
          );
        } else if (eventType === 'result') {
          finalResult = payload as TResult;
        }
      }
    }

    if (finalResult === null) {
      throw new Error('Aliran analisa AI berakhir sebelum hasil dikirim.');
    }
    return finalResult;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Permintaan ke server analisa AI melebihi batas waktu.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function sanitizeExternalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.toString();
    }
  } catch {
    // Fallback below
  }
  return '#';
}
