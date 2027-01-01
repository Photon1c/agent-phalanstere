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
      { id: 'ses_b', task: 'Fix ledger', model: 'muse-spark-1.1', costUsd: 0.0048, inputTokens: 100, outputTokens: 50, cachedInputTokens: 0, at: Date.now() },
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
