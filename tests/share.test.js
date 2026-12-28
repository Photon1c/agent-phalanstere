import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
const { encodeShare, decodeShare, makeShareUrl, readShareHash } = await import('../public/js/share.js');
const { normalize } = await import('../public/js/config.js');

const house = {
  name: 'Phalanstère des tests — 日本語',
  seed: '1808',
  building: { floors: 2, centralBays: 5, wingBays: 1, agentsPerStudio: 1 },
  rooms: { kitchen: 1, library: 2, meeting: 1 },
  agents: [
    { name: 'Claude', provider: 'anthropic', model: 'claude-opus-5-6', count: 2, role: 'Reads carefully & checks claims.' },
    { name: 'Atlas', provider: 'openrouter', model: 'openai/gpt-6.2-sol', via: 'openrouter', count: 1, role: 'Plans.' },
  ],
};

test('encode and decode round-trip the whole house, including unicode', async () => {
  const packed = await encodeShare(house);
  assert.match(packed, /^[zj][A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeShare(packed), house);
  assert.ok(packed.length < JSON.stringify(house).length + 40);
});

test('a packed house is much smaller than raw JSON', async () => {
  const big = { ...house, agents: Array.from({ length: 20 }, (_, i) => ({ ...house.agents[i % 2], name: 'Resident ' + i })) };
  const packed = await encodeShare(big);
  assert.ok(packed.length < JSON.stringify(big).length * 0.6, 'expected compression');
});

test('plain JSON fallback payloads decode too', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify(house));
  const plain = 'j' + Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  assert.deepEqual(await decodeShare(plain), house);
});

test('share URL puts the config after #h= and readShareHash reads only that form', async () => {
  const url = await makeShareUrl(house, 'https://house.example/index.html?x=1#old');
  assert.match(url, /^https:\/\/house\.example\/index\.html\?x=1#h=[zj][A-Za-z0-9_-]+$/);
  assert.equal(readShareHash('#other=1') === null || (await readShareHash('#other=1')) === null, true);
  const hash = url.slice(url.indexOf('#'));
  const raw = await readShareHash(hash);
  const { config } = normalize(raw);
  assert.equal(config.name, house.name);
  assert.equal(config.agents.length, 2);
  assert.equal(config.agents[1].via, 'openrouter');
});

test('a house opened from a link always goes through normalize()', async () => {
  const sloppy = { name: 'Bad bays', building: { centralBays: 4, floors: 99 }, agents: [{ provider: 'claude', count: 1000, api_key: 'leaked' }] };
  const url = await makeShareUrl(sloppy, 'https://house.example/');
  const raw = await readShareHash(url.slice(url.indexOf('#')));
  const { config, notes } = normalize(raw);
  assert.equal(config.building.centralBays, 5);
  assert.equal(config.building.floors, 6);
  assert.equal(config.agents[0].provider, 'anthropic');
  assert.ok(config.agents[0].count <= 20);
  assert.equal(JSON.stringify(config).includes('leaked'), false);
  assert.ok(notes.length >= 2);
});

test('bad or hostile payloads are refused cleanly', async () => {
  await assert.rejects(() => decodeShare(''), /empty or too large/);
  await assert.rejects(() => decodeShare('q' + 'A'.repeat(10)), /format/);
  await assert.rejects(() => decodeShare('z@@@@'), /./);
  await assert.rejects(() => decodeShare('j' + Buffer.from('not json').toString('base64url')), SyntaxError);
  await assert.rejects(() => decodeShare('j' + 'A'.repeat(200001)), /empty or too large/);
  assert.equal(await readShareHash('#h=').catch(() => 'threw'), 'threw');
});
