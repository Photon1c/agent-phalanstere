// House Ledger — per-model cost visualization center panel (docs/cost-panel.md).
// Aggregates by model (not by resident): Residents (top) and Builder/OpenCode (below, never merged).
// Zero message text, zero API keys, zero account IDs — aggregates only.
import { PROVIDERS } from './config.js';
import { formatUSD, getBuilderPolicy, builderModelTier, builderPolicyCheck, builderTierApprovalState, BASIC_RUN_ROUTE } from './lines.js';

export const WINDOWS = [
  { id: 'today', label: 'Today', ms: 24 * 3600 * 1000 },
  { id: '7d', label: '7 days', ms: 7 * 24 * 3600 * 1000 },
  { id: '30d', label: '30 days', ms: 30 * 24 * 3600 * 1000 },
  { id: 'all', label: 'All-time', ms: 0 },
];

export const SUBSCRIPTION_NOTE = 'Fixed subscription (not a bar): Muse Code — $5/mo flat (separate from metered API usage).';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtInt = n => Math.round(Number(n) || 0).toLocaleString('en-US');

export function windowCutoff(windowKey = 'all', now = Date.now()) {
  const def = WINDOWS.find(w => w.id === windowKey);
  if (!def || !def.ms) return 0;
  return now - def.ms;
}

export function formatHourBucket(ms) {
  if (!Number.isFinite(+ms)) return '';
  const d = new Date(+ms);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00`;
}

export function normalizeProviderModel(rawModel, rawProvider = '') {
  let m = String(rawModel || '').trim();
  let p = String(rawProvider || '').trim().toLowerCase();
  if (m.includes('/')) {
    const idx = m.indexOf('/');
    const prefix = m.slice(0, idx).toLowerCase();
    const rest = m.slice(idx + 1).trim();
    if (rest && (!p || p === prefix || p === 'opencode')) {
      p = prefix;
      m = rest;
    }
  }
  if (!p) {
    const ml = m.toLowerCase();
    if (ml.includes('big-pickle')) p = 'opencode';
    else if (ml.includes('deepseek')) p = 'deepseek';
    else if (ml.includes('muse-spark') || ml.startsWith('muse-')) p = 'meta';
    else if (ml.includes('llama3') || ml.includes('ollama')) p = 'ollama';
    else if (ml.includes('claude')) p = 'anthropic';
    else if (ml.includes('gpt-')) p = 'openai';
    else if (ml.includes('grok')) p = 'xai';
    else if (ml.includes('gemini')) p = 'google';
    else if (ml.includes('nemotron')) p = 'nvidia';
    else if (ml.includes('qwen')) p = 'qwen';
    else if (ml.includes('minimax')) p = 'minimax';
    else if (ml.includes('nova')) p = 'amazon';
    else p = 'other';
  }
  if (!m) m = 'unknown';
  return { provider: p, model: m, key: `${p}/${m}`.toLowerCase() };
}

export function isFreeModel(model, provider = '', micros = 0, known = true) {
  const m = String(model || '').toLowerCase().trim();
  const p = String(provider || '').toLowerCase().trim();
  const paid = known && (Number(micros) || 0) > 0;
  if (paid) return false;
  if (p === 'ollama' || m.startsWith('ollama/')) return true;
  if (m.includes('big-pickle')) return true;
  if (m.includes(':free') || /(?:^|[-_/])free$/.test(m)) return true;
  if (known && (Number(micros) || 0) === 0) return true;
  return false;
}

export function classifyModelTier(model, provider = '', micros = 0, known = true, policy = getBuilderPolicy()) {
  if (isFreeModel(model, provider, micros, known)) return 'free';
  const bt = builderModelTier(model, provider, policy);
  if (bt === 'premier' || bt === 'cheap') return bt;
  const full = `${provider || ''}/${model || ''}`.toLowerCase();
  if (/(muse-spark|claude-|gpt-|grok-|gemini-)/.test(full)) return 'premier';
  return 'unlisted';
}

export function scaleBarPct(micros, maxMicros, scale = 'linear') {
  const m = Math.max(0, Number(micros) || 0);
  const mx = Math.max(0, Number(maxMicros) || 0);
  if (m <= 0 || mx <= 0) return 0;
  if (scale === 'log') {
    const denom = Math.log10(mx + 1);
    return denom > 0 ? Math.min(100, (Math.log10(m + 1) / denom) * 100) : 0;
  }
  return Math.min(100, (m / mx) * 100);
}

export function capStatus(usedMicros, capUsd) {
  const used = Math.max(0, Number(usedMicros) || 0);
  const cap = Math.max(0, Number(capUsd) || 0);
  const capMicros = cap * 1e6;
  const pct = capMicros > 0 ? Math.min(999, (used / capMicros) * 100) : 0;
  const warn = pct >= 100 ? 'over' : pct >= 80 ? 'danger' : pct >= 50 ? 'warn' : 'ok';
  const color = warn === 'over' ? '#e11d48' : warn === 'danger' ? '#f97316' : warn === 'warn' ? '#eab308' : '#22c55e';
  return { usedMicros: used, capUsd: cap, pct, warn, color };
}

export function providerColorHex(provider = '') {
  const p = String(provider || '').toLowerCase();
  const custom = {
    opencode: '#14b8a6',
    deepseek: '#2563eb',
    meta: '#6366f1',
    ollama: '#16a34a',
    anthropic: '#ea580c',
    openai: '#10b981',
    xai: '#64748b',
    google: '#3b82f6',
    nvidia: '#65a30d',
    qwen: '#9333ea',
    minimax: '#ec4899',
    amazon: '#f59e0b',
    openrouter: '#8b5cf6',
  };
  if (custom[p]) return custom[p];
  const cfg = PROVIDERS[p];
  if (cfg && Number.isFinite(cfg.color)) return '#' + cfg.color.toString(16).padStart(6, '0');
  return '#64748b';
}

function dedupeBySessionId(entries = []) {
  const out = [];
  const seen = new Set();
  for (const r of entries) {
    if (!r || typeof r !== 'object') continue;
    const id = r.id ? String(r.id) : '';
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    out.push(r);
  }
  return out;
}

function filterByWindowAndHour(entries, cutoff, hour) {
  return entries.filter(r => {
    const at = Number.isFinite(+r.at) ? +r.at : Date.now();
    if (cutoff > 0 && at < cutoff) return false;
    if (hour && formatHourBucket(at) !== hour) return false;
    return true;
  });
}

function aggregateSection(entries, { section, policy, tierApproved, basicRun }) {
  const map = new Map();
  let totalMicros = 0;
  let calls = 0;
  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  let reasoningTokens = 0;
  let anyEstimated = false;
  let anyActual = false;

  for (const r of entries) {
    // Residents under Basic Run aggregate under actual routed model (what was eaten, not menu).
    const rawModel = r.routedModel || r.model || (section === 'residents' && (r.basicRun || basicRun) ? BASIC_RUN_ROUTE.model : '');
    const rawProvider = r.routedProvider || r.provider || (section === 'residents' && (r.basicRun || basicRun) ? BASIC_RUN_ROUTE.provider : '');
    const { provider, model, key } = normalizeProviderModel(rawModel, rawProvider);

    const known = r.known !== false;
    const rawMicros = known ? Math.max(0, Math.round(Number(r.micros) || 0)) : 0;
    const entryFree = isFreeModel(model, provider, rawMicros, known);
    const entryCalls = Math.max(1, Number.isFinite(+r.calls) ? Math.round(+r.calls) : 1);
    const inp = Math.max(0, Number(r.inputTokens) || 0);
    const cached = Math.max(0, Number(r.cachedInputTokens) || 0);
    const out = Math.max(0, Number(r.outputTokens) || 0);
    const rsn = Math.max(0, Number(r.reasoningTokens) || 0);
    const entryEst = !entryFree && !!r.estimated;
    const entryActual = !entryFree && known && !r.estimated;

    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        key,
        provider,
        model,
        section,
        calls: 0,
        micros: 0,
        known: true,
        estimated: false,
        hasActual: false,
        isFree: true,
        tier: 'free',
        violation: false,
        approvedException: false,
        grandfathered: false,
        hasPostPolicyPremier: false,
        routeLabel: '',
        violationReasons: new Set(),
        inputTokens: 0,
        cachedInputTokens: 0,
        outputTokens: 0,
        reasoningTokens: 0,
        outputPlusReasoningTokens: 0,
        widthPct: 0,
        costLabel: '$0.00 — free',
      };
      map.set(key, bucket);
    }

    bucket.calls += entryCalls;
    bucket.micros += rawMicros;
    if (!known && !entryFree) bucket.known = false;
    if (entryEst) bucket.estimated = true;
    if (entryActual) bucket.hasActual = true;
    if (!entryFree) bucket.isFree = false;
    bucket.inputTokens += inp;
    bucket.cachedInputTokens += cached;
    bucket.outputTokens += out;
    bucket.reasoningTokens += rsn;
    bucket.outputPlusReasoningTokens = bucket.outputTokens + bucket.reasoningTokens;

    if (section === 'builder') {
      const check = builderPolicyCheck({ ...r, model, provider, micros: rawMicros }, policy);
      const entryTier = classifyModelTier(model, provider, rawMicros, known, policy);
      if (entryTier === 'premier') {
        if (check.prePolicy) {
          bucket.grandfathered = true;
        } else {
          bucket.hasPostPolicyPremier = true;
          const isApproved = r.approved === true || (r.approved !== false && !!tierApproved);
          if (!isApproved) {
            bucket.violation = true;
            bucket.violationReasons.add('unapproved_premier');
            for (const reason of (r.violations || check.reasons || [])) bucket.violationReasons.add(reason);
          } else {
            bucket.approvedException = true;
          }
        }
      }
    }

    totalMicros += rawMicros;
    calls += entryCalls;
    inputTokens += inp;
    cachedInputTokens += cached;
    outputTokens += out;
    reasoningTokens += rsn;
    if (entryEst) anyEstimated = true;
    if (entryActual) anyActual = true;
  }

  const bars = Array.from(map.values()).map(b => {
    const isFree = b.isFree || isFreeModel(b.model, b.provider, b.micros, b.known);
    const tier = isFree ? 'free' : classifyModelTier(b.model, b.provider, b.micros, b.known, policy);
    const costLabel = isFree
      ? '$0.00 — free'
      : !b.known && b.micros === 0
        ? 'unpriced'
        : `${formatUSD(b.micros)}${b.estimated ? ' est' : ''}`;
    return {
      ...b,
      isFree,
      tier,
      violation: section === 'builder' && tier === 'premier' && b.violation,
      approvedException: section === 'builder' && tier === 'premier' && !b.violation && b.approvedException,
      grandfathered: section === 'builder' && tier === 'premier' && b.grandfathered && !b.hasPostPolicyPremier && !b.violation,
      routeLabel: (section === 'builder' && tier === 'premier' && b.grandfathered && !b.hasPostPolicyPremier) ? 'OpenCode builder via operator API key — pre-policy' : '',
      violationReasons: Array.from(b.violationReasons),
      costLabel,
    };
  });

  // Sort descending by cost, then by calls, then alphabetically.
  bars.sort((a, b) => (b.micros - a.micros) || (b.calls - a.calls) || a.key.localeCompare(b.key));

  return {
    bars,
    totalMicros,
    calls,
    inputTokens,
    cachedInputTokens,
    outputTokens,
    reasoningTokens,
    outputPlusReasoningTokens: outputTokens + reasoningTokens,
    estimated: anyEstimated && !anyActual ? true : anyEstimated,
    hasActual: anyActual,
    violations: bars.filter(b => b.violation).length,
  };
}

function detailToBuilderEntries(builderDetail, hour, now) {
  if (!builderDetail?.available) return null;
  if (hour && Array.isArray(builderDetail.topCalls) && builderDetail.topCalls.length) {
    const prefix = String(hour).slice(0, 8); // "MM-DD HH"
    return builderDetail.topCalls
      .filter(c => String(c.time || '').startsWith(prefix))
      .map(c => ({
        at: now,
        model: c.model || '',
        provider: '',
        calls: 1,
        micros: Math.round((Number(c.costUsd) || 0) * 1e6),
        known: true,
        estimated: false,
        inputTokens: Number(c.inputTokens) || 0,
        cachedInputTokens: Number(c.cachedInputTokens) || 0,
        outputTokens: Number(c.outputTokens) || 0,
        reasoningTokens: 0,
        fromRelay: true,
      }));
  }
  if (!Array.isArray(builderDetail.byModel) || !builderDetail.byModel.length) return null;
  return builderDetail.byModel.map(m => ({
    at: now,
    model: m.model || '',
    provider: '',
    calls: Math.max(1, Math.round(Number(m.calls) || 1)),
    micros: Math.round((Number(m.cost) || 0) * 1e6),
    known: true,
    estimated: false,
    inputTokens: Number(m.inputTokens) || 0,
    cachedInputTokens: Number(m.cachedInputTokens) || 0,
    outputTokens: Number(m.outputTokens) || 0,
    reasoningTokens: Number(m.reasoningTokens) || 0,
    fromRelay: true,
  }));
}

function detailCapMicros(builderDetail, now) {
  if (!builderDetail?.available || !Array.isArray(builderDetail.byDay) || !builderDetail.byDay.length) {
    return { dayMicros: 0, monthMicros: 0 };
  }
  const d = new Date(now);
  const pad = n => String(n).padStart(2, '0');
  const todayStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const monthCutoff = now - 30 * 24 * 3600 * 1000;
  let dayMicros = 0, monthMicros = 0;
  for (const row of builderDetail.byDay) {
    const micros = Math.max(0, Math.round((Number(row.cost) || 0) * 1e6));
    if (row.day === todayStr) dayMicros += micros;
    const parsed = Date.parse(`${row.day}T12:00:00Z`);
    if (!Number.isFinite(parsed) || parsed >= monthCutoff) monthMicros += micros;
  }
  return { dayMicros, monthMicros };
}

export function buildHouseLedger({
  residentLog = [],
  builderLog = [],
  builderDetail = null,
  window = 'all',
  hour = '',
  scale = 'linear',
  caps = {},
  basicRun = false,
  basicRunRoute = BASIC_RUN_ROUTE,
  policy = getBuilderPolicy(),
  tierApproved = null,
  now = Date.now(),
} = {}) {
  const winKey = WINDOWS.some(w => w.id === window) ? window : 'all';
  const scaleMode = scale === 'log' ? 'log' : 'linear';
  const cutoff = windowCutoff(winKey, now);
  const effectiveTierApproved = tierApproved === null ? !!builderTierApprovalState().approved : !!tierApproved;

  const dedupedBuilderAll = dedupeBySessionId(builderLog || []);
  const resAll = Array.isArray(residentLog) ? residentLog.filter(Boolean) : [];

  const resFiltered = filterByWindowAndHour(resAll, cutoff, hour);
  const detailEntries = detailToBuilderEntries(builderDetail, hour, now);
  const bldFiltered = detailEntries
    ? [...detailEntries, ...filterByWindowAndHour(dedupedBuilderAll.filter(r => !r.fromRelay), cutoff, hour)]
    : filterByWindowAndHour(dedupedBuilderAll, cutoff, hour);

  const residents = aggregateSection(resFiltered, { section: 'residents', policy, tierApproved: effectiveTierApproved, basicRun });
  const builder = aggregateSection(bldFiltered, { section: 'builder', policy, tierApproved: effectiveTierApproved, basicRun });

  // Compute maxMicros across all paid bars so linear/log scaling compares both sections honestly.
  const allBars = [...residents.bars, ...builder.bars];
  const maxMicros = allBars.reduce((m, b) => Math.max(m, b.isFree ? 0 : b.micros), 0);

  for (const b of allBars) {
    b.widthPct = b.isFree ? 0 : scaleBarPct(b.micros, maxMicros, scaleMode);
  }

  // Rolling 24h and 30d totals for cap markers (always independent of selected display window).
  const dayCutoff = now - 24 * 3600 * 1000;
  const monthCutoff = now - 30 * 24 * 3600 * 1000;
  const sumSince = (arr, cut) => arr.reduce((s, r) => s + ((Number.isFinite(+r.at) ? +r.at : now) >= cut && r.known !== false ? Math.max(0, Math.round(Number(r.micros) || 0)) : 0), 0);
  const dCaps = detailCapMicros(builderDetail, now);

  residents.dayMicros = sumSince(resAll, dayCutoff);
  residents.monthMicros = sumSince(resAll, monthCutoff);
  builder.dayMicros = Math.max(sumSince(dedupedBuilderAll, dayCutoff), dCaps.dayMicros);
  builder.monthMicros = Math.max(sumSince(dedupedBuilderAll, monthCutoff), dCaps.monthMicros);

  const capSummary = {
    residentDaily: capStatus(residents.dayMicros, caps.residentDailyUsd ?? 1),
    residentMonthly: capStatus(residents.monthMicros, caps.residentMonthlyUsd ?? 5),
    builderDaily: capStatus(builder.dayMicros, caps.builderDailyUsd ?? 2),
    builderMonthly: capStatus(builder.monthMicros, caps.builderMonthlyUsd ?? 10),
  };

  // Reuse existing OpenCode drill-down hour buckets, plus any hour buckets from logs.
  const hourMap = new Map();
  for (const h of (builderDetail?.byHour || [])) {
    if (h?.hour) hourMap.set(h.hour, { hour: h.hour, calls: h.calls || 0, costMicros: Math.round((Number(h.cost) || 0) * 1e6) });
  }
  for (const r of [...resAll, ...dedupedBuilderAll]) {
    const hb = formatHourBucket(r.at);
    if (!hb || hourMap.has(hb)) continue;
    hourMap.set(hb, { hour: hb, calls: 1, costMicros: Math.max(0, Math.round(Number(r.micros) || 0)) });
  }
  const hours = Array.from(hourMap.values()).sort((a, b) => b.hour.localeCompare(a.hour)).slice(0, 24);

  return {
    window: winKey,
    hour: hour || '',
    scale: scaleMode,
    basicRun: !!basicRun,
    basicRunRoute,
    maxMicros,
    residents,
    builder,
    caps: capSummary,
    hours,
    subscriptionNote: SUBSCRIPTION_NOTE,
  };
}

function tierBadgeHtml(bar) {
  const labels = { free: 'Free', cheap: 'Cheap', premier: 'Premier', unlisted: 'Unlisted' };
  const label = labels[bar.tier] || 'Unlisted';
  const badge = `<span class="hl-badge hl-tier-${esc(bar.tier)}">${esc(label)}</span>`;
  if (bar.violation) {
    return `${badge}<span class="hl-badge hl-violation" title="${esc('Policy violation: ' + (bar.violationReasons.join(', ') || 'unapproved premier model'))}">⚠ VIOLATION</span>`;
  }
  if (bar.approvedException) {
    return `${badge}<span class="hl-badge hl-approved" title="Premier tier exception approved by visitor">Approved</span>`;
  }
  if (bar.grandfathered) {
    return `${badge}<span class="hl-badge hl-prepolicy" title="Grandfathered: spend predates the builder-model policy; not a violation">Pre-policy</span>`;
  }
  return badge;
}

function renderCapPill(label, st, kindClass) {
  const fillPct = Math.min(100, st.pct);
  const pctText = st.capUsd > 0 ? `${Math.round(st.pct)}%` : 'off';
  return `<div class="hl-cap ${kindClass} hl-warn-${st.warn}" title="${esc(`${label}: ${formatUSD(st.usedMicros)} of $${st.capUsd.toFixed(2)} (${pctText})`)}">
    <div class="hl-cap-head"><span>${esc(label)}</span><b>${esc(formatUSD(st.usedMicros))} <small>/ $${st.capUsd.toFixed(2)} (${pctText})</small></b></div>
    <div class="hl-cap-track">
      <div class="hl-cap-fill" style="width:${fillPct.toFixed(2)}%;background:${st.color}"></div>
      <span class="hl-cap-mark" style="left:50%" title="50% warning"></span>
      <span class="hl-cap-mark" style="left:80%" title="80% danger"></span>
    </div>
  </div>`;
}

function renderModelBar(bar) {
  const dotColor = providerColorHex(bar.provider);
  const callText = `${bar.calls} call${bar.calls === 1 ? '' : 's'}`;
  const tokLine = `In: ${fmtInt(bar.inputTokens)} · Cached: ${fmtInt(bar.cachedInputTokens)} · Out+Rsn: ${fmtInt(bar.outputPlusReasoningTokens)}`;
  const tooltip = `${bar.provider}/${bar.model} (${bar.tier})\n${callText} · ${bar.costLabel}\n${tokLine}${bar.reasoningTokens ? ` (out ${fmtInt(bar.outputTokens)} + rsn ${fmtInt(bar.reasoningTokens)})` : ''}${bar.violation ? '\nVIOLATION: unapproved premier builder model' : ''}${bar.grandfathered ? '\nPre-policy (grandfathered): ' + bar.routeLabel : ''}`;
  const barClass = bar.isFree
    ? 'hl-fill-free'
    : bar.violation
      ? 'hl-fill-violation'
      : bar.section === 'builder'
        ? `hl-fill-bld-${bar.tier}`
        : `hl-fill-res-${bar.tier}`;
  const trackClass = bar.isFree ? 'hl-track hl-track-free' : 'hl-track';
  const widthStyle = bar.isFree ? '0%' : `${bar.widthPct.toFixed(2)}%`;

  return `<div class="hl-bar-row${bar.violation ? ' hl-row-violation' : ''}${bar.grandfathered ? ' hl-row-prepolicy' : ''}${bar.isFree ? ' hl-row-free' : ''}" data-section="${esc(bar.section)}" data-model="${esc(bar.key)}" data-tier="${esc(bar.tier)}" data-micros="${bar.micros}" data-width-pct="${bar.widthPct.toFixed(2)}" title="${esc(tooltip)}">
    <div class="hl-bar-meta">
      <span class="hl-bar-name"><span class="dot" style="background:${dotColor}"></span><b>${esc(bar.model)}</b> <small class="hl-prov">${esc(bar.provider)}</small> ${tierBadgeHtml(bar)}${bar.routeLabel ? `<small class="hl-route-label">${esc(bar.routeLabel)}</small>` : ''}</span>
      <span class="hl-bar-stats"><span class="hl-calls">${esc(callText)}</span> <b class="hl-cost${bar.isFree ? ' hl-cost-free' : ''}">${esc(bar.costLabel)}</b></span>
    </div>
    <div class="${trackClass}">
      <div class="hl-fill ${barClass}" style="width:${widthStyle}"></div>
    </div>
    <details class="hl-tok-details">
      <summary>Tokens · ${esc(tokLine)}</summary>
      <div class="hl-tok-grid">
        <span>Input: <b>${fmtInt(bar.inputTokens)}</b></span>
        <span>Cached: <b>${fmtInt(bar.cachedInputTokens)}</b></span>
        <span>Output: <b>${fmtInt(bar.outputTokens)}</b></span>
        <span>Reasoning: <b>${fmtInt(bar.reasoningTokens)}</b></span>
      </div>
    </details>
  </div>`;
}

export function renderHouseLedgerHtml(ledger) {
  const winBtns = WINDOWS.map(w =>
    `<button type="button" class="hl-seg-btn${ledger.window === w.id ? ' is-on' : ''}" data-hl-window="${esc(w.id)}" aria-pressed="${ledger.window === w.id}">${esc(w.label)}</button>`
  ).join('');

  const hourSelect = ledger.hours.length
    ? `<label class="hl-hour-wrap">Hour <select id="hlHourFilter"><option value=""${!ledger.hour ? ' selected' : ''}>All hours</option>${ledger.hours.map(h => `<option value="${esc(h.hour)}"${ledger.hour === h.hour ? ' selected' : ''}>${esc(h.hour)} (${h.calls})</option>`).join('')}</select></label>`
    : '';

  const basicBanner = ledger.basicRun
    ? `<div class="hl-basic-banner" role="status"><span class="hl-basic-dot"></span><b>Basic Run active</b> · routing residents via <code>${esc(ledger.basicRunRoute?.provider || 'deepseek')}/${esc(ledger.basicRunRoute?.model || 'deepseek-flash')}</code> — bars show actual routed model eaten, not menu</div>`
    : '';

  const resTotalLabel = `${formatUSD(ledger.residents.totalMicros)}${ledger.residents.estimated && ledger.residents.totalMicros > 0 ? ' est' : ''}`;
  const bldTotalLabel = `${formatUSD(ledger.builder.totalMicros)}${ledger.builder.estimated && ledger.builder.totalMicros > 0 ? ' est' : ''}`;

  const resBarsHtml = ledger.residents.bars.length
    ? ledger.residents.bars.map(renderModelBar).join('')
    : '<p class="sub hl-empty">No resident model calls in this window. Free models (Ollama, Big Pickle, DeepSeek free) and paid routes appear here as soon as calls run.</p>';

  const bldBarsHtml = ledger.builder.bars.length
    ? ledger.builder.bars.map(renderModelBar).join('')
    : '<p class="sub hl-empty">No Builder/OpenCode model usage in this window. Sync OpenCode sessions or log an entry below.</p>';

  return `<div class="hl-panel" data-scale="${esc(ledger.scale)}" data-window="${esc(ledger.window)}">
    ${basicBanner}
    <div class="hl-toolbar">
      <div class="hl-seg" role="group" aria-label="Time window">${winBtns}</div>
      ${hourSelect}
      <div class="hl-seg hl-scale-seg" role="group" aria-label="Bar scale">
        <button type="button" class="hl-seg-btn${ledger.scale === 'linear' ? ' is-on' : ''}" data-hl-scale="linear" aria-pressed="${ledger.scale === 'linear'}">Linear</button>
        <button type="button" class="hl-seg-btn${ledger.scale === 'log' ? ' is-on' : ''}" data-hl-scale="log" aria-pressed="${ledger.scale === 'log'}" title="Logarithmic scale so micro-cent models remain visible alongside premier spend">Log scale</button>
      </div>
      <button type="button" id="hlExportCsv" class="hl-csv-btn">Export CSV</button>
    </div>

    <div class="hl-totals-head">
      <div class="hl-kpi hl-kpi-res">
        <span class="hl-kpi-lbl">Residents (${esc(WINDOWS.find(w => w.id === ledger.window)?.label || ledger.window)})</span>
        <b class="hl-kpi-val">${esc(resTotalLabel)}</b>
        <small>${ledger.residents.calls} call${ledger.residents.calls === 1 ? '' : 's'} · ${ledger.residents.bars.length} model${ledger.residents.bars.length === 1 ? '' : 's'}</small>
      </div>
      <div class="hl-kpi hl-kpi-bld">
        <span class="hl-kpi-lbl">Builder / OpenCode (separate)</span>
        <b class="hl-kpi-val">${esc(bldTotalLabel)}</b>
        <small>${ledger.builder.calls} session${ledger.builder.calls === 1 ? '' : 's'} · ${ledger.builder.bars.length} model${ledger.builder.bars.length === 1 ? '' : 's'}${ledger.builder.violations ? ` · <span class="hl-vcount">${ledger.builder.violations} violation${ledger.builder.violations === 1 ? '' : 's'}</span>` : ''}</small>
      </div>
    </div>

    <div class="hl-caps-grid" aria-label="Cap markers">
      ${renderCapPill('Residents daily cap', ledger.caps.residentDaily, 'hl-cap-res')}
      ${renderCapPill('Residents 30d cap', ledger.caps.residentMonthly, 'hl-cap-res')}
      ${renderCapPill('Builder daily cap', ledger.caps.builderDaily, 'hl-cap-bld')}
      ${renderCapPill('Builder 30d cap', ledger.caps.builderMonthly, 'hl-cap-bld')}
    </div>

    <section class="hl-section hl-section-res" aria-labelledby="hlResHead">
      <div class="hl-sec-head">
        <h3 id="hlResHead">Residents <span class="hl-sec-tag hl-tag-res">communal house lines</span></h3>
        <span class="hl-sec-sum">${esc(resTotalLabel)} · ${ledger.scale === 'log' ? 'log scale' : 'linear scale'}</span>
      </div>
      <div class="hl-bars">${resBarsHtml}</div>
    </section>

    <section class="hl-section hl-section-bld" aria-labelledby="hlBldHead">
      <div class="hl-sec-head">
        <h3 id="hlBldHead">Builder — fridge access monitored <span class="hl-sec-tag hl-tag-bld">OpenCode · never merged</span></h3>
        <span class="hl-sec-sum">${esc(bldTotalLabel)} · ${ledger.scale === 'log' ? 'log scale' : 'linear scale'}</span>
      </div>
      <div class="hl-bars">${bldBarsHtml}</div>
    </section>

    <footer class="hl-sub-footer">
      <span class="hl-sub-pill">$5/mo</span>
      <span>${esc(ledger.subscriptionNote)} Estimates labeled <code>est</code> unless provider-billed. Model aggregates only — no message text, keys, or account IDs.</span>
    </footer>
  </div>`;
}
