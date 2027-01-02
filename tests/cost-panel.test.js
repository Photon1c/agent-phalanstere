import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStorage, jsonResponse } from './helpers.js';

globalThis.localStorage = memoryStorage();
const L = await import('../public/js/lines.js');
const P = await import('../public/js/cost-panel.js');

test('seeded ledger with Spark builder + DeepSeek resident + free Big Pickle renders three bars in correct sections, sorted, free at $0.00', () => {
  const now = Date.now();
  const residentLog = [
    { at: now, agentId: 'deepseek-1', name: 'DeepSeek', provider: 'deepseek', model: 'deepseek-flash', micros: 2400, known: true, estimated: true, inputTokens: 4000, cachedInputTokens: 1000, outputTokens: 1200 },
  ];
  const builderLog = [
    { id: 'ses_pickle', at: now, task: 'Free lint', provider: 'opencode', model: 'big-pickle', micros: 0, known: true, estimated: false, inputTokens: 8000, cachedInputTokens: 2000, outputTokens: 900 },
    { id: 'ses_spark', at: now, task: 'Heavy build', provider: 'meta', model: 'muse-spark-1.1', micros: 49205662, known: true, estimated: false, inputTokens: 4693642, cachedInputTokens: 278418203, outputTokens: 291320, reasoningTokens: 79475, approved: false },
  ];

  const ledger = P.buildHouseLedger({ residentLog, builderLog, window: 'all', scale: 'linear', tierApproved: false, now });

  // Two never-merged sections: 1 resident bar + 2 builder bars = 3 bars total.
  assert.equal(ledger.residents.bars.length, 1);
  assert.equal(ledger.builder.bars.length, 2);

  // Residents section: DeepSeek bar
  assert.equal(ledger.residents.bars[0].key, 'deepseek/deepseek-flash');
  assert.equal(ledger.residents.bars[0].tier, 'cheap');
  assert.equal(ledger.residents.bars[0].micros, 2400);
  assert.ok(ledger.residents.bars[0].costLabel.includes('est'));

  // Builder section: sorted descending by cost (Spark first, free Big Pickle second)
  assert.equal(ledger.builder.bars[0].key, 'meta/muse-spark-1.1');
  assert.equal(ledger.builder.bars[0].tier, 'premier');
  assert.equal(ledger.builder.bars[0].micros, 49205662);
  assert.equal(ledger.builder.bars[0].widthPct, 100);
  assert.equal(ledger.builder.bars[0].outputPlusReasoningTokens, 291320 + 79475);

  assert.equal(ledger.builder.bars[1].key, 'opencode/big-pickle');
  assert.equal(ledger.builder.bars[1].tier, 'free');
  assert.equal(ledger.builder.bars[1].isFree, true);
  assert.equal(ledger.builder.bars[1].micros, 0);
  assert.equal(ledger.builder.bars[1].widthPct, 0);
  assert.equal(ledger.builder.bars[1].costLabel, '$0.00 — free');

  // Rendered HTML has both distinct section headings, subscription footer (not a bar), and 3 bar rows
  const html = P.renderHouseLedgerHtml(ledger);
  assert.ok(html.includes('Residents'));
  assert.ok(html.includes('Builder — fridge access monitored'));
  assert.ok(html.includes('$0.00 — free'));
  assert.ok(html.includes('$5/mo'));
  assert.equal((html.match(/class="hl-bar-row/g) || []).length, 3);
});

test('log toggle rescales bar widths without changing totals', () => {
  const now = Date.now();
  const residentLog = [
    { at: now, provider: 'deepseek', model: 'deepseek-flash', micros: 2000, known: true, estimated: true, inputTokens: 3000, outputTokens: 1000 },
    { at: now, provider: 'ollama', model: 'llama3.2', micros: 0, known: true, estimated: false, inputTokens: 2000, outputTokens: 500 },
  ];
  const builderLog = [
    { id: 'ses_1', at: now, provider: 'meta', model: 'muse-spark-1.1', micros: 49200000, known: true, estimated: false, inputTokens: 100000, outputTokens: 20000 },
  ];

  const lin = P.buildHouseLedger({ residentLog, builderLog, scale: 'linear', now });
  const log = P.buildHouseLedger({ residentLog, builderLog, scale: 'log', now });

  // Totals are strictly unchanged
  assert.equal(log.residents.totalMicros, lin.residents.totalMicros);
  assert.equal(log.builder.totalMicros, lin.builder.totalMicros);
  assert.equal(log.residents.calls, lin.residents.calls);
  assert.equal(log.builder.calls, lin.builder.calls);

  // Micro-cent DeepSeek bar becomes clearly visible under log scale
  const linDeep = lin.residents.bars.find(b => b.key === 'deepseek/deepseek-flash');
  const logDeep = log.residents.bars.find(b => b.key === 'deepseek/deepseek-flash');
  assert.ok(linDeep.widthPct < 0.05, `linear width should be tiny, got ${linDeep.widthPct}`);
  assert.ok(logDeep.widthPct > 35, `log width should lift cheap bar into view, got ${logDeep.widthPct}`);

  // Free local Ollama stays zero-length in both modes
  const linFree = lin.residents.bars.find(b => b.key === 'ollama/llama3.2');
  const logFree = log.residents.bars.find(b => b.key === 'ollama/llama3.2');
  assert.equal(linFree.widthPct, 0);
  assert.equal(logFree.widthPct, 0);
  assert.equal(logFree.costLabel, '$0.00 — free');
});

test('Basic Run meeting calls aggregate under deepseek-flash, not canonical resident models', async () => {
  L.lines.log = [];
  L.lines.builderLog = [];
  L.lines.costFlags = {};
  L.lines.relay = { providers: { deepseek: { ready: true }, meta: { ready: true }, anthropic: { ready: true } } };
  L.setBasicRun(true);

  globalThis.fetch = async () => jsonResponse({
    text: 'Brief in-character reply.',
    model: 'deepseek-flash',
    usage: { prompt_tokens: 500, completion_tokens: 120, cached_tokens: 100 },
  });

  const residents = [
    { data: { id: 'claude-1', name: 'Claude', provider: 'anthropic', model: 'claude-opus-5-6', role: 'governance' } },
    { data: { id: 'zordon-1', name: 'Zordon', provider: 'meta', model: 'muse-spark-1.1', role: 'chair' } },
    { data: { id: 'clio-1', name: 'Clio', provider: 'deepseek', model: 'deepseek-flash', role: 'scribe' } },
  ];

  for (const agent of residents) {
    await L.ask(agent, [{ role: 'user', content: 'All-pickle check-in?' }]);
  }

  const ledger = P.buildHouseLedger({
    residentLog: L.lines.log,
    builderLog: [],
    basicRun: L.getBasicRun(),
    basicRunRoute: L.BASIC_RUN_ROUTE,
  });

  assert.equal(ledger.basicRun, true);
  assert.equal(ledger.residents.bars.length, 1, 'all 3 residents collapse into actual routed model bar');
  assert.equal(ledger.residents.bars[0].key, 'deepseek/deepseek-flash');
  assert.equal(ledger.residents.bars[0].calls, 3);
  assert.equal(ledger.residents.bars[0].inputTokens, 1500);
  assert.equal(ledger.residents.bars[0].cachedInputTokens, 300);
  assert.equal(ledger.residents.bars[0].outputTokens, 360);

  const html = P.renderHouseLedgerHtml(ledger);
  assert.ok(html.includes('Basic Run active'));
  assert.ok(html.includes('deepseek-flash'));
  assert.equal(html.includes('claude-opus-5-6'), false);
  assert.equal(html.includes('muse-spark-1.1'), false);

  L.setBasicRun(false);
  L.lines.relay = null;
});

test('premier builder bar without approval shows violation flag; approved exception clears violation', () => {
  const now = Date.parse('2027-01-02T12:00:00Z'); // post-policy: deterministic regardless of wall clock
  const builderLog = [
    { id: 'ses_unapproved', at: now, provider: 'meta', model: 'muse-spark-1.1', micros: 5000000, known: true, estimated: false, approved: false },
  ];

  const unapproved = P.buildHouseLedger({ builderLog, tierApproved: false, now });
  assert.equal(unapproved.builder.bars[0].tier, 'premier');
  assert.equal(unapproved.builder.bars[0].violation, true);
  assert.equal(unapproved.builder.violations, 1);
  const htmlUnapproved = P.renderHouseLedgerHtml(unapproved);
  assert.ok(htmlUnapproved.includes('VIOLATION'));
  assert.ok(htmlUnapproved.includes('hl-row-violation'));

  const approvedLog = [
    { id: 'ses_approved', at: now, provider: 'meta', model: 'muse-spark-1.1', micros: 5000000, known: true, estimated: false, approved: true },
  ];
  const approved = P.buildHouseLedger({ builderLog: approvedLog, tierApproved: true, now });
  assert.equal(approved.builder.bars[0].violation, false);
  assert.equal(approved.builder.bars[0].approvedException, true);
  assert.equal(approved.builder.violations, 0);
  const htmlApproved = P.renderHouseLedgerHtml(approved);
  assert.equal(htmlApproved.includes('hl-row-violation'), false);
  assert.ok(htmlApproved.includes('Approved'));
});

test('dedupes builder sessions by id, applies window and hour filters, and enforces cap warning colors', () => {
  const now = Date.now();
  const old = now - 10 * 24 * 3600 * 1000;
  const builderLog = [
    { id: 'ses_dup', at: now, provider: 'deepseek', model: 'deepseek-chat', micros: 1000000, known: true, estimated: false },
    { id: 'ses_dup', at: now, provider: 'deepseek', model: 'deepseek-chat', micros: 1000000, known: true, estimated: false },
    { id: 'ses_old', at: old, provider: 'opencode', model: 'big-pickle', micros: 0, known: true, estimated: false },
  ];

  const today = P.buildHouseLedger({
    builderLog,
    window: 'today',
    caps: { builderDailyUsd: 1.5, builderMonthlyUsd: 1.0 },
    now,
  });

  // Duplicate session id counted only once; 10-day-old session excluded from 'today'
  assert.equal(today.builder.calls, 1);
  assert.equal(today.builder.totalMicros, 1000000);
  assert.equal(today.builder.bars.length, 1);

  // Cap warning colors: $1.00 / $1.50 = 66.7% -> warn; $1.00 / $1.00 = 100% -> over
  assert.equal(today.caps.builderDaily.warn, 'warn');
  assert.equal(today.caps.builderMonthly.warn, 'over');

  // All-time includes the older free Big Pickle session too
  const all = P.buildHouseLedger({ builderLog, window: 'all', now });
  assert.equal(all.builder.bars.length, 2);

  // Hour filter isolates matching hour bucket and exposes builderDetail hours
  const targetHour = P.formatHourBucket(now);
  const byHour = P.buildHouseLedger({
    builderLog,
    builderDetail: { byHour: [{ hour: targetHour, calls: 5, cost: 1.0 }] },
    window: 'all',
    hour: targetHour,
    now,
  });
  assert.equal(byHour.builder.bars.length, 1);
  assert.ok(byHour.hours.some(h => h.hour === targetHour));
});

test('OpenCode drill-down byModel populates Builder bars and byDay updates rolling caps', () => {
  const now = Date.parse('2027-01-01T18:00:00Z');
  const builderDetail = {
    available: true,
    days: 7,
    byModel: [
      { model: 'meta/muse-spark-1.1', calls: 728, cost: 49.2057, inputTokens: 4693642, outputTokens: 291320, reasoningTokens: 79475, cachedInputTokens: 278418203 },
      { model: 'opencode/big-pickle', calls: 826, cost: 0, inputTokens: 500000, outputTokens: 12000, reasoningTokens: 0, cachedInputTokens: 400000 },
      { model: 'openrouter/z-ai/glm-5.3:free', calls: 45, cost: 0, inputTokens: 30000, outputTokens: 4000, reasoningTokens: 0, cachedInputTokens: 0 },
    ],
    byDay: [
      { day: '2026-12-31', calls: 798, cost: 41.9504 },
      { day: '2027-01-01', calls: 885, cost: 9.4601 },
    ],
    byHour: [{ hour: '01-01 14:00', calls: 12, cost: 0.5 }],
    topCalls: [],
  };

  const ledger = P.buildHouseLedger({
    residentLog: [],
    builderLog: [],
    builderDetail,
    window: '7d',
    caps: { builderDailyUsd: 2, builderMonthlyUsd: 10 },
    tierApproved: false,
    now,
  });

  assert.equal(ledger.builder.bars.length, 3);
  assert.equal(ledger.builder.bars[0].key, 'meta/muse-spark-1.1');
  assert.equal(ledger.builder.bars[0].violation, true);
  assert.equal(ledger.builder.bars[1].key, 'opencode/big-pickle');
  assert.equal(ledger.builder.bars[1].costLabel, '$0.00 — free');
  assert.equal(ledger.builder.bars[2].costLabel, '$0.00 — free');
  assert.equal(ledger.caps.builderDaily.warn, 'over');
  assert.equal(ledger.caps.builderMonthly.warn, 'over');
});

test('pre-policy Spark row is grandfathered, post-policy unapproved violates, approved shows Approved, mixed bucket violates', () => {
  const pre = Date.parse('2026-12-31T12:00:00Z');
  const post = Date.parse('2027-01-02T12:00:00Z');
  const spark = (id, at, approved) => ({ id, at, provider: 'meta', model: 'muse-spark-1.1', micros: 49205662, known: true, estimated: false, approved });

  const grandfathered = P.buildHouseLedger({ builderLog: [spark('ses_pre', pre, false)], tierApproved: false, now: post });
  assert.equal(grandfathered.builder.bars[0].tier, 'premier');
  assert.equal(grandfathered.builder.bars[0].violation, false);
  assert.equal(grandfathered.builder.bars[0].grandfathered, true);
  assert.equal(grandfathered.builder.violations, 0);
  assert.equal(grandfathered.builder.bars[0].routeLabel, 'OpenCode builder via operator API key — pre-policy');
  const htmlPre = P.renderHouseLedgerHtml(grandfathered);
  assert.ok(htmlPre.includes('Pre-policy'));
  assert.ok(htmlPre.includes('OpenCode builder via operator API key — pre-policy'));
  assert.equal(htmlPre.includes('VIOLATION'), false);
  assert.equal(htmlPre.includes('hl-row-violation'), false);

  const unapproved = P.buildHouseLedger({ builderLog: [spark('ses_post', post, false)], tierApproved: false, now: post });
  assert.equal(unapproved.builder.bars[0].violation, true);
  assert.equal(unapproved.builder.bars[0].grandfathered, false);
  assert.ok(P.renderHouseLedgerHtml(unapproved).includes('VIOLATION'));

  const approved = P.buildHouseLedger({ builderLog: [spark('ses_ok', post, true)], tierApproved: true, now: post });
  assert.equal(approved.builder.bars[0].violation, false);
  assert.equal(approved.builder.bars[0].approvedException, true);
  assert.ok(P.renderHouseLedgerHtml(approved).includes('Approved'));

  const mixed = P.buildHouseLedger({ builderLog: [spark('ses_pre', pre, false), spark('ses_post', post, false)], tierApproved: false, now: post });
  assert.equal(mixed.builder.bars[0].violation, true);
  assert.equal(mixed.builder.bars[0].grandfathered, false);
  assert.equal(mixed.builder.violations, 1);
});
