// F1 share links: the whole house packed after #h= with no server storage.
// Compressed with deflate-raw when the browser has CompressionStream, otherwise
// plain UTF-8 JSON. The caller always runs the result through normalize().

const MAX_HASH = 200_000;
const MAX_BYTES = 1_000_000;

function toB64url(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  const base64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromB64url(text) {
  const clean = String(text).replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

async function pipeBytes(bytes, transform) {
  const stream = transform();
  const writer = stream.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const buf = await new Response(stream.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export async function encodeShare(config) {
  const bytes = new TextEncoder().encode(JSON.stringify(config));
  if (typeof globalThis.CompressionStream === 'function') {
    try {
      const packed = await pipeBytes(bytes, () => new globalThis.CompressionStream('deflate-raw'));
      return 'z' + toB64url(packed);
    } catch { /* fall through to plain JSON */ }
  }
  return 'j' + toB64url(bytes);
}

export async function decodeShare(payload) {
  const text = String(payload || '');
  if (!text || text.length > MAX_HASH) throw new Error('That share link is empty or too large.');
  const kind = text[0], body = text.slice(1);
  let bytes;
  if (kind === 'z') {
    if (typeof globalThis.DecompressionStream !== 'function') throw new Error('This shared house needs a browser with DecompressionStream.');
    const packed = fromB64url(body);
    bytes = await pipeBytes(packed, () => new globalThis.DecompressionStream('deflate-raw'));
  } else if (kind === 'j') {
    bytes = fromB64url(body);
  } else {
    throw new Error('This share link is not in a format this page understands.');
  }
  if (bytes.length > MAX_BYTES) throw new Error('That shared house is too large to open.');
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json);
}

export async function makeShareUrl(config, base) {
  const where = base || (globalThis.location ? globalThis.location.origin + globalThis.location.pathname : 'http://localhost/');
  return where.replace(/#.*$/, '') + '#h=' + await encodeShare(config);
}

export async function readShareHash(hash) {
  const h = String(hash || '');
  if (!h.startsWith('#h=')) return null;
  return decodeShare(h.slice(3));
}
