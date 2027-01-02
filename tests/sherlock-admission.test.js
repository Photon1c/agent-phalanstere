import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { memoryStorage } from './helpers.js';

globalThis.localStorage = memoryStorage();
const { PRESETS, normalize, plan, expandAgents } = await import('../public/js/config.js');
const L = await import('../public/js/lines.js');
const P = await import('../public/js/cost-panel.js');

test('Decision 010: default house and example-config seat 17 residents (1 seat each) including Sherlock on OpenRouter free', () => {
  const presetCfg = PRESETS[0].config;
  const exampleCfg = JSON.parse(fs.readFileSync(new URL('../public/example-config.json', import.meta.url), 'utf8'));

  for (const [label, raw] of [['PRESETS[0]', presetCfg], ['example-config.json', exampleCfg]]) {
    const { config } = normalize(raw);
    const expanded = expandAgents(config);
    assert.equal(config.agents.length, 17, `${label} has 17 unique residents`);
    assert.equal(expanded.length, 17, `${label} has 17 seats (one resident, one seat)`);
    assert.ok(config.agents.every(a => a.count === 1), `${label} seats every resident with count 1`);

    const sherlock = config.agents.find(a => a.name === 'Sherlock');
    assert.ok(sherlock, `${label} includes Sherlock`);
    assert.equal(sherlock.provider, 'openrouter');
    assert.equal(sherlock.model, 'openrouter/openrouter/free');
    assert.equal(sherlock.count, 1);
    assert.equal(sherlock.home, undefined, `${label}: studio left unassigned until Sherlock chooses`);
    assert.equal(sherlock.near, undefined, `${label}: affinities left unassigned until Sherlock chooses`);
    assert.match(sherlock.role, /Technical systems detective/);

    const planned = plan(config);
    assert.equal(planned.agents.length, 17);
    const slot = planned.slots.find(s => s.agents.some(a => a.name === 'Sherlock'));
    assert.ok(slot && slot.type === 'studio', `${label}: Sherlock gets a studio slot automatically`);
  }
});

test('Sherlock routes on OpenRouter free in normal mode, deepseek-flash in Basic Run, and renders $0.00 — free in House Ledger', () => {
  const sherlock = { id: 'sherlock.0', name: 'Sherlock', provider: 'openrouter', model: 'openrouter/openrouter/free', count: 1 };
  L.lines.relay = { providers: { openrouter: { ready: true }, deepseek: { ready: true } } };
  L.setBasicRun(false);
  const normal = L.route(sherlock);
  assert.equal(normal.ok, true);
  assert.equal(normal.provider, 'openrouter');

  L.setBasicRun(true);
  const basic = L.route(sherlock);
  assert.equal(basic.ok, true);
  assert.equal(basic.provider, 'deepseek');
  assert.equal(basic.model, 'deepseek-flash');
  L.setBasicRun(false);
  L.lines.relay = null;

  const ledger = P.buildHouseLedger({
    residentLog: [{ at: Date.now(), agentId: 'sherlock.0', name: 'Sherlock', provider: 'openrouter', model: 'openrouter/openrouter/free', micros: 0, known: true, estimated: false, inputTokens: 400, outputTokens: 80 }],
    builderLog: [],
  });
  assert.equal(ledger.residents.bars.length, 1);
  assert.equal(ledger.residents.bars[0].tier, 'free');
  assert.equal(ledger.residents.bars[0].isFree, true);
  assert.equal(ledger.residents.bars[0].widthPct, 0);
  assert.equal(ledger.residents.bars[0].costLabel, '$0.00 — free');
});

test('Decision 010 is recorded in blackboard seed-memory.json and shared seed-doc.txt', () => {
  const seed = JSON.parse(fs.readFileSync(new URL('../public/seed-memory.json', import.meta.url), 'utf8'));
  const dec = seed.find(e => e.id === 'decision-sherlock-010');
  assert.ok(dec, 'decision-sherlock-010 present on blackboard');
  assert.equal(dec.type, 'decision');
  assert.match(dec.author, /Zordon.*Clio/i);
  assert.match(dec.text, /Admit Sherlock.*resident #17/);
  assert.match(dec.text, /openrouter\/openrouter\/free/);

  const doc = fs.readFileSync(new URL('../public/seed-doc.txt', import.meta.url), 'utf8');
  assert.match(doc, /Sherlock admitted per blackboard decision 010/);
});
