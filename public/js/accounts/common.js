// Small helpers shared by account files. No keys are ever logged or returned in errors.

export function memoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
}

function webStorage(name) {
  try {
    const s = globalThis[name];
    if (s) { const probe = '__phalanstere_probe__'; s.setItem(probe, '1'); s.removeItem(probe); return s; }
  } catch { /* private mode or sandboxed frame */ }
  return memoryStorage();
}

export const defaultSession = () => webStorage('sessionStorage');
export const defaultLocal = () => webStorage('localStorage');

export function storeGet(storage, key) { try { return storage.getItem(key); } catch { return null; } }
export function storeSet(storage, key, value) { try { storage.setItem(key, value); return true; } catch { return false; } }
export function storeRemove(storage, key) { try { storage.removeItem(key); } catch { /* ignore */ } }

export function b64url(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const base64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function randomToken(bytes = 32, cryptoImpl = globalThis.crypto) {
  const arr = new Uint8Array(bytes);
  cryptoImpl.getRandomValues(arr);
  return b64url(arr);
}

export async function sha256Challenge(verifier, cryptoImpl = globalThis.crypto) {
  const digest = await cryptoImpl.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

export function normalizeUsage(usage) {
  if (!usage || typeof usage !== 'object') return { inputTokens: null, outputTokens: null, costUsd: null };
  const inp = Number(usage.prompt_tokens ?? usage.input_tokens ?? usage.promptTokens);
  const out = Number(usage.completion_tokens ?? usage.output_tokens ?? usage.completionTokens);
  const cost = Number(usage.cost ?? usage.cost_usd);
  return {
    inputTokens: Number.isFinite(inp) ? inp : null,
    outputTokens: Number.isFinite(out) ? out : null,
    costUsd: Number.isFinite(cost) && cost >= 0 ? cost : null,
  };
}

export function retrySeconds(headers, now = Date.now()) {
  const ra = headers?.get?.('Retry-After') ?? headers?.get?.('retry-after');
  if (ra) {
    const n = Number(ra);
    if (Number.isFinite(n)) return Math.max(1, Math.ceil(n));
    const at = Date.parse(ra);
    if (!Number.isNaN(at)) return Math.max(1, Math.ceil((at - now) / 1000));
  }
  const reset = headers?.get?.('X-RateLimit-Reset') ?? headers?.get?.('x-ratelimit-reset');
  if (reset) {
    const n = Number(reset);
    if (Number.isFinite(n)) {
      const ms = n > 1e12 ? n : n * 1000;
      return Math.max(1, Math.ceil((ms - now) / 1000));
    }
  }
  return 10;
}

export function providerFromPayload(payload, fallback = 'The provider') {
  const meta = payload?.error?.metadata || payload?.metadata || {};
  return meta.provider_name || payload?.provider || fallback;
}

// Reads an OpenAI-compatible chat completion, streamed as SSE or as one JSON body.
// onText is called with the cumulative text so far, never a fragment.
export async function readCompletion(res, { onText, mapError } = {}) {
  const ctype = String(res.headers?.get?.('content-type') || '').toLowerCase();
  if (!ctype.includes('text/event-stream')) {
    let payload;
    try { payload = await res.json(); } catch { throw mapError?.({ status: 502, payload: null }); }
    if (payload?.error) throw mapError?.({ status: Number(payload.error.code) || 502, payload });
    const choice = payload?.choices?.[0] || {};
    let text = choice.message?.content ?? choice.text ?? '';
    if (Array.isArray(text)) text = text.map(p => (typeof p === 'string' ? p : p?.text || '')).join('');
    text = String(text ?? '');
    const usage = normalizeUsage(payload?.usage);
    onText?.(text);
    return { text, ...usage };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '', text = '', usage = null, finished = false;
  const handleLine = line => {
    line = line.replace(/\r$/, '');
    if (!line.startsWith('data:')) return false;
    const data = line.slice(5).trim();
    if (!data) return false;
    if (data === '[DONE]') return true;
    let p;
    try { p = JSON.parse(data); } catch { return false; }
    if (p.error) throw mapError?.({ status: Number(p.error.code) || 502, payload: p });
    if (p.usage) usage = p.usage;
    const choice = p.choices?.[0];
    if (choice?.finish_reason === 'error') throw mapError?.({ status: 502, payload: p });
    const d = choice?.delta || choice?.message;
    if (d) {
      let piece = d.content;
      if (Array.isArray(piece)) piece = piece.map(x => (typeof x === 'string' ? x : x?.text || '')).join('');
      if (typeof piece === 'string' && piece) {
        text += piece;
        onText?.(text);
      }
    }
    return false;
  };
  while (!finished) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while (!finished && (idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      finished = handleLine(line);
    }
  }
  buf += decoder.decode();
  if (!finished && buf) handleLine(buf);
  return { text, ...normalizeUsage(usage) };
}
