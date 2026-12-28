// Shared test helpers. No real API keys and no real network are used anywhere.
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Let Node resolve the bare "three" specifier the same way the browser import map does.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'three') return { url: new URL('../public/vendor/three.module.min.js', import.meta.url).href, shortCircuit: true };
    return next(specifier, context);
  },
});

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    clear: () => map.clear(),
    keys: () => [...map.keys()],
    dump: () => Object.fromEntries(map),
  };
}

export function jsonResponse(body, { status = 200, headers = {} } = {}) {
  const h = new Headers({ 'content-type': 'application/json', ...headers });
  return new Response(JSON.stringify(body), { status, headers: h });
}

// A real streamed Response so readCompletion's reader path is exercised.
export function sseResponse(parts, { status = 200, headers = {} } = {}) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(typeof part === 'string' ? enc.encode(part) : part);
      controller.close();
    },
  });
  return new Response(stream, { status, headers: new Headers({ 'content-type': 'text/event-stream', ...headers }) });
}

export const sse = lines => lines.map(l => (typeof l === 'string' ? l : 'data: ' + JSON.stringify(l)) + '\n\n');

export function abortError() {
  const e = new Error('The operation was aborted.');
  e.name = 'AbortError';
  return e;
}

export const silentCrypto = globalThis.crypto;
