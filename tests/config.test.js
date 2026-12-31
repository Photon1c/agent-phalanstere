import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers.js';
const { PROVIDERS, PRESETS, REPO_URL, MAX_AGENTS, normalize, expandAgents, plan } = await import('../public/js/config.js');

test('old configs with missing fields still load with defaults', () => {
  const { config, notes } = normalize({ name: 'Old house', agents: [{ provider: 'claude', model: 'claude-opus-5-6' }] });
  assert.equal(config.name, 'Old house');
  assert.equal(config.seed, '1808');
  assert.deepEqual(config.building, { floors: 3, centralBays: 5, wingBays: 2, agentsPerStudio: 1 });
  assert.equal(config.rooms.kitchen, 0);
  assert.equal(config.agents[0].provider, 'anthropic');
  assert.equal(config.agents[0].name, 'Claude');
  assert.equal(config.agents[0].count, 1);
  assert.equal(notes.length, 0);
  assert.ok(plan(config).slots.length > 0);
});

test('an empty object normalizes to a small default house', () => {
  const { config } = normalize({});
  assert.equal(config.version, 1);
  assert.ok(config.name.length > 0);
  assert.deepEqual(config.agents, []);
  assert.equal(JSON.stringify(config).includes('apiKey'), false);
});

test('even central bays are made odd with a note', () => {
  const { config, notes } = normalize({ building: { centralBays: 4 } });
  assert.equal(config.building.centralBays, 5);
  assert.match(notes.join(' '), /odd number of bays/);
});

test('new optional fields: via and account providers', () => {
  const { config, notes } = normalize({
    agents: [
      { name: 'Atlas', provider: 'openrouter', model: 'openai/gpt-6.2-sol', via: 'openrouter', count: 2, role: 'Helper' },
      { name: 'Quill', provider: 'opencode', model: 'some-paid-model', via: 'direct', count: 1 },
      { name: 'Dot', provider: 'openai', model: 'gpt-6.2-sol', via: 'bogus', count: 1 },
    ],
  });
  assert.equal(notes.length, 0);
  assert.equal(config.agents[0].via, 'openrouter');
  assert.equal(config.agents[1].provider, 'opencode');
  assert.equal(config.agents[1].via, 'direct');
  assert.equal('via' in config.agents[2], false, 'unknown via values are dropped');
  const flat = expandAgents(config);
  assert.equal(flat.length, 4);
  assert.equal(flat[0].via, 'openrouter');
  assert.equal(flat[1].via, 'openrouter');
  assert.equal(flat[2].id, '1.0');
  assert.equal(flat[3].via, undefined);
});

test('openrouter and opencode have no guessed default model', () => {
  assert.equal(PROVIDERS.openrouter.model, '');
  assert.equal(PROVIDERS.opencode.model, '');
  assert.deepEqual(PROVIDERS.openrouter.models, []);
});

test('unknown providers fall back to custom with a note', () => {
  const { config, notes } = normalize({ agents: [{ provider: 'mystery', model: 'foo' }] });
  assert.equal(config.agents[0].provider, 'custom');
  assert.match(notes.join(' '), /mystery/);
});

test('API key fields in a config are ignored and reported', () => {
  const { config, notes } = normalize({ name: 'Leaky', api_key: 'sk-or-v1-not-real', agents: [{ provider: 'openai', model: 'gpt-6.2-sol', token: 'abc' }] });
  assert.match(notes.join(' '), /API key/);
  assert.equal(JSON.stringify(config).includes('sk-or-v1-not-real'), false);
  assert.equal(JSON.stringify(config).includes('"abc"'), false);
  assert.equal('api_key' in config, false);
});

test('at most 60 residents, temperatures clamped, strings trimmed', () => {
  const { config, notes } = normalize({ agents: Array.from({ length: 4 }, () => ({ provider: 'openai', count: 50, temperature: 9 })) });
  assert.equal(config.agents[0].count, 20, 'per-group count is clamped to 20');
  const total = config.agents.reduce((s, g) => s + g.count, 0);
  assert.ok(total <= MAX_AGENTS);
  assert.equal(config.agents[0].temperature, 2);
  assert.match(notes.join(' '), /60 residents|20/);
});

test('the bundled example config and presets still load', () => {
  const raw = JSON.parse(readFileSync(join(ROOT, 'public', 'example-config.json'), 'utf8'));
  const { config } = normalize(raw);
  assert.ok(config.agents.length > 0);
  assert.equal(expandAgents(config).length > 0, true);
  const z = config.agents.find(a => a.name === 'Zordon');
  assert.ok(z, 'Zordon present in example config');
  assert.equal(z.temperature, 0.7);
  assert.match(z.role, /floating head in an energy tube/);
  for (const p of PRESETS) {
    const n = normalize(p.config);
    assert.ok(n.config.agents.length > 0, p.name);
    const P = plan(n.config);
    assert.equal(P.notes.filter(x => /no studio/.test(x)).length, 0, p.name);
  }
  const mixed = PRESETS.find(p => p.name === 'Mixed house');
  assert.ok(mixed.config.agents.some(a => a.name === 'Zordon'), 'Zordon in Mixed house preset');
});

test('repo link is exported for public wording', () => {
  assert.match(REPO_URL, /^https:\/\/github\.com\//);
});

test('optional near/home placement preferences are normalized and honoured', () => {
  const { config, notes } = normalize({
    name: 'Placement',
    agents: [{ name: 'Zordon', provider: 'openai', near: ['library', 'meeting', 'bogus'], home: 'L1-1' }],
  });
  assert.deepEqual(config.agents[0].near, ['library', 'meeting']);
  assert.equal(config.agents[0].home, 'L1-1');
  assert.equal(notes.length, 0);
  const P = plan(config);
  const home = P.slots.find(s => (s.agents || []).some(a => a.name === 'Zordon'));
  assert.equal(home.type, 'studio');
  assert.equal(home.id, 'L1-1');
  // near works even without a fixed home
  const { config: c2 } = normalize({ name: 'Near only', rooms: { library: 1, meeting: 1 }, agents: [{ name: 'Zordon', provider: 'openai', near: ['library', 'meeting'] }] });
  const P2 = plan(c2);
  const h2 = P2.slots.find(s => (s.agents || []).some(a => a.name === 'Zordon'));
  assert.equal(h2.type, 'studio');
  const lib = P2.slots.find(s => s.type === 'library'), mt = P2.slots.find(s => s.type === 'meeting');
  assert.ok(Math.abs(h2.floor - lib.floor) <= 1 && Math.abs(h2.floor - mt.floor) <= 1);
});

test('Meta provider normalizes and Meta models list includes muse-spark-1.1', () => {
  const { config } = normalize({ agents: [{ name: 'Zordon', provider: 'meta', model: 'meta/muse-spark-1.1' }] });
  assert.equal(config.agents[0].provider, 'meta');
  assert.equal(config.agents[0].model, 'meta/muse-spark-1.1');
  assert.equal(PROVIDERS.meta.model, 'meta/muse-spark-1.1');
  assert.ok(PROVIDERS.meta.models.includes('meta/muse-spark-1.1'));
});
