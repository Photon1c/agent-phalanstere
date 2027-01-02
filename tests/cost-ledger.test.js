import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStorage, jsonResponse } from './helpers.js';

globalThis.localStorage = memoryStorage();
const L = await import('../public/js/lines.js');

test('builder/OpenCode usage stays separate from resident spend, with tokens and actual cost', () => {
  L.lines.log = [];
  L.lines.builderLog = [];
  L.lines.costFlags = {};
  L.lines.spendMicros = 1234;
  L.lines.calls = 1;

  L.recordBuilderUsage({
    id: 'ses_test_1', task: 'OpenCode handoff', model: 'big-pickle',
    inputTokens: 1000, cachedInputTokens: 400, outputTokens: 600,
    micros: 25000, estimated: false, at: Date.now(),
  });

  const s = L.costSummary([]);
  assert.equal(s.micros, 1234, 'resident spend unchanged');
  assert.equal(s.builder.micros, 25000, 'builder spend separate');
  assert.equal(s.builder.calls, 1);
  assert.equal(s.builder.inputTokens, 1000);
  assert.equal(s.builder.cachedInputTokens, 400);
  assert.equal(s.builder.outputTokens, 600);
  assert.equal(s.builder.log[0].task, 'OpenCode handoff');
  assert.equal(s.builder.log[0].estimated, false);
});

test('builder hard cap pauses ingestion until visitor approval', () => {
  L.lines.builderLog = [];
  L.lines.costFlags = {};
  const caps = { builderDailyUsd: 0.01 };
  L.recordBuilderUsage({ task: 'small task', micros: 2000, at: Date.now() });
  assert.equal(L.builderHardCapState(caps).paused, false);
  L.recordBuilderUsage({ task: 'over cap task', micros: 9000, at: Date.now() });
  const st = L.builderHardCapState(caps);
  assert.equal(st.over, true);
  assert.equal(st.paused, true);
  assert.equal(L.canRecordBuilderUsage(caps), false);
  L.approveBuilderHardCap();
  assert.equal(L.builderHardCapState(caps).paused, false);
  L.clearBuilderApproval();
  assert.equal(L.builderHardCapState(caps).paused, true);
});

test('relay OpenCode ingestion dedupes sessions and carries only non-sensitive fields', async () => {
  L.lines.builderLog = [];
  L.lines.costFlags = {};
  L.lines.relay = { providers: {} };
  const payload = {
    available: true,
    entries: [
      { id: 'ses_a', task: 'Add muse agent', model: 'big-pickle', costUsd: 0.12, inputTokens: 5000, outputTokens: 400, cachedInputTokens: 1000, at: Date.now() },
      { id: 'ses_b', task: 'Fix ledger', model: 'deepseek-chat', costUsd: 0.0048, inputTokens: 100, outputTokens: 50, cachedInputTokens: 0, at: Date.now() },
    ],
  };
  globalThis.fetch = async () => jsonResponse(payload);
  const first = await L.syncBuilderUsageFromRelay(60);
  assert.equal(first.available, true);
  assert.equal(first.added, 2);
  const second = await L.syncBuilderUsageFromRelay(60);
  assert.equal(second.added, 0, 'no double counting on resync');
  const dump = JSON.stringify(L.costSummary([]).builder);
  assert.equal(dump.includes('sk-'), false);
  assert.equal(dump.includes('api_key'), false);
  assert.equal(L.costSummary([]).builder.micros, 124800);
  assert.equal(L.costSummary([]).builder.log.length, 2);
  L.lines.relay = null;
});

test('relay drill-down detail loads read-only aggregates', async () => {
  L.lines.relay = { providers: {} };
  L.lines.builderDetail = null;
  const payload = {
    available: true, days: 2, totalCost: 49.205662, calls: 1167,
    byModel: [{ model: 'meta/muse-spark-1.1', cost: 49.205662, calls: 728, inputTokens: 4693642, outputTokens: 291320, reasoningTokens: 79475, cachedInputTokens: 278418203 }],
    byDay: [{ day: '2026-12-31', cost: 41.950443, calls: 798, inputTokens: 5051423, outputTokens: 289423, reasoningTokens: 86152, cachedInputTokens: 244581956 }],
    byHour: [],
    topCalls: [{ time: '12-31 23:59', task: 'Add muse agent', model: 'meta/muse-spark-1.1', costUsd: 0.785956, inputTokens: 625650, outputTokens: 916, cachedInputTokens: 0 }],
  };
  const urls = [];
  globalThis.fetch = async (u) => { urls.push(String(u)); return jsonResponse(payload); };
  const d = await L.syncBuilderDetailFromRelay(2, 10);
  assert.equal(d.available, true);
  assert.equal(L.lines.builderDetail.totalCost, 49.205662);
  assert.equal(urls[0], 'api/builder-usage/detail?days=2&top=10');
  assert.equal(JSON.stringify(d).includes('SECRET'), false);
  L.lines.relay = null;
});


test('builder model-tier policy blocks premier frontier models and over-ceiling entries', () => {
  L.lines.builderLog = [];
  L.lines.costFlags = {};
  L.lines.builderPolicy = null;
  const post = Date.parse('2027-01-02T12:00:00Z'); // post-policy: deterministic on any wall clock
  const caps = { builderDailyUsd: 2, builderMonthlyUsd: 10 };
  assert.equal(L.builderModelTier('muse-spark-1.1', 'meta'), 'premier');
  assert.equal(L.builderModelTier('big-pickle', 'opencode'), 'cheap');
  assert.equal(L.builderModelTier('deepseek-chat', 'deepseek'), 'cheap');
  const blocked = L.ingestBuilderUsagePayload({
    caps, task: 'Premier build', model: 'muse-spark-1.1', provider: 'meta', micros: 1200, at: post,
  });
  assert.equal(blocked[0].ok, false);
  assert.equal(blocked[0].error, 'builder_model_tier_blocked');
  assert.ok(blocked[0].reasons.includes('premier_model'));
  assert.equal(L.costSummary([]).builder.calls, 0);
  const overCeiling = L.ingestBuilderUsagePayload({
    caps, task: 'Expensive cheap model', model: 'deepseek-chat', micros: 90000, at: post,
  });
  assert.equal(overCeiling[0].ok, false);
  assert.ok(overCeiling[0].reasons.includes('over_cost_ceiling'));
  L.approveBuilderTier();
  const allowed = L.ingestBuilderUsagePayload({
    caps, task: 'Exception build', model: 'muse-spark-1.1', provider: 'meta', micros: 12000, at: post,
  });
  assert.equal(allowed[0].ok, true);
  assert.equal(allowed[0].rec.tier, 'premier');
  assert.ok(allowed[0].rec.violations.includes('premier_model'));
  L.clearBuilderTierApproval();
  assert.equal(L.ingestBuilderUsagePayload({ caps, task: 'Blocked again', model: 'muse-spark-1.1', provider: 'meta', micros: 12000, at: post })[0].ok, false);
  L.lines.builderPolicy = null;
});

test('relay sync enforces builder model-tier and session ceilings without breaking dedupe', async () => {
  L.lines.builderLog = [];
  L.lines.costFlags = {};
  L.lines.builderPolicy = null;
  L.lines.relay = { providers: {} };
  const post = Date.parse('2027-01-02T12:00:00Z'); // post-policy: deterministic on any wall clock
  const payload = { available: true, entries: [
    { id: 'ses_cheap', task: 'Local task', model: 'big-pickle', provider: 'opencode', costUsd: 0.002, at: post },
    { id: 'ses_premier', task: 'Frontier build', model: 'muse-spark-1.1', provider: 'meta', costUsd: 49.12, at: post },
    { id: 'ses_over', task: 'Session over ceiling', model: 'big-pickle', provider: 'opencode', costUsd: 4.50, at: post },
  ]};
  globalThis.fetch = async () => jsonResponse(payload);
  const r = await L.syncBuilderUsageFromRelay(60);
  assert.equal(r.available, true);
  assert.equal(r.added, 1);
  assert.equal(r.blocked, 2);
  assert.equal(L.costSummary([]).builder.micros, 2000);
  assert.equal((await L.syncBuilderUsageFromRelay(60)).blocked, 0);
  L.lines.relay = null;
});

test('pre-policy premier builder rows are grandfathered at ingestion, post-policy rows stay blocked', () => {
  L.lines.builderLog = [];
  L.lines.costFlags = {};
  L.lines.builderPolicy = null;
  const caps = { builderDailyUsd: 100, builderMonthlyUsd: 1000 };
  const pre = L.ingestBuilderUsagePayload({ caps, task: 'Historic build', model: 'muse-spark-1.1', provider: 'meta', micros: 49205662, at: Date.parse('2026-12-31T12:00:00Z') });
  assert.equal(pre[0].ok, true);
  assert.equal(pre[0].rec.tier, 'premier');
  assert.equal(pre[0].rec.grandfathered, true);
  assert.deepEqual(pre[0].rec.violations, []);
  const post = L.ingestBuilderUsagePayload({ caps, task: 'New build', model: 'muse-spark-1.1', provider: 'meta', micros: 12000, at: Date.parse('2027-01-02T12:00:00Z') });
  assert.equal(post[0].ok, false);
  assert.ok(post[0].reasons.includes('premier_model'));
  L.lines.builderPolicy = null;
});

test('basic run forces every resident onto the cheap route with no frontier fallback', () => {
  L.lines.costFlags = {};
  L.lines.relay = { providers: { deepseek: { ready: true }, ollama: { ready: true } } };
  L.setBasicRun(true);
  const clio = { data: { id: 'clio', name: 'Clio', provider: 'meta', model: 'muse-spark-1.1', role: 'scribe' } };
  const r = L.route(clio.data);
  assert.equal(r.ok, true);
  assert.equal(r.basicRun, true);
  assert.equal(r.provider, 'deepseek');
  assert.equal(r.model, 'deepseek-flash');
  // no frontier fallback even for muse-spark residents
  const est = L.estimateCall(clio, [{ role: 'user', content: 'hi' }], 400);
  assert.equal(est.known, true);
  assert.ok(est.micros < 1000, 'basic run estimate stays in the cheap range');
  // with no relay and no browser account, basic run refuses rather than falling back to frontier
  L.lines.relay = null;
  const refused = L.route(clio.data);
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'basic_run_unavailable');
  L.lines.relay = { providers: { deepseek: { ready: true }, ollama: { ready: true } } };
  L.setBasicRun(false);
  assert.equal(L.getBasicRun(), false);
  L.lines.relay = null;
});

test('basic run stays off by default and normal routes are untouched', () => {
  L.lines.basicRun = false;
  L.lines.relay = { providers: { deepseek: { ready: true } } };
  const r = L.route({ provider: 'deepseek', model: 'deepseek-chat', name: 'DeepSeek' });
  assert.equal(r.basicRun, undefined);
  assert.equal(r.ok, true);
  L.lines.relay = null;
});
