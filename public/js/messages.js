// Refusals and what the visitor sees. Servers and account files send a code;
// this page owns the wording and the one button that offers a way forward.

export const BUTTONS = {
  connect: { label: 'Connect OpenRouter', action: 'connect', account: 'openrouter' },
  connectMeta: { label: 'Connect Meta', action: 'connect-meta', account: 'meta' },
  connectDeepseek: { label: 'Connect DeepSeek', action: 'connect-deepseek', account: 'deepseek' },
  connectQwen: { label: 'Connect Qwen', action: 'connect-qwen', account: 'qwen' },
  connectLlama: { label: 'Connect Llama', action: 'connect-llama', account: 'llama' },
  signin: { label: 'Sign in', action: 'signin' },
  open: { label: 'Open account', action: 'open' },
  reconnect: { label: 'Reconnect', action: 'reconnect' },
  retry: { label: 'Try again', action: 'retry' },
  edit: { label: 'Edit message', action: 'edit' },
};

export function resetTimeLabel(resetAt, now = new Date()) {
  const d = resetAt instanceof Date ? resetAt : new Date(resetAt);
  if (Number.isNaN(d.getTime())) return 'midnight UTC';
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return time;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + time;
}

export const MESSAGES = {
  not_connected: {
    status: 0,
    text: () => 'Residents need a connected account to reply. Connect Meta for Muse/Zordon or OpenRouter for the rest. Exploring the house is free.',
    button: BUTTONS.connect,
  },
  llama_not_connected: {
    status: 0,
    text: () => 'This resident needs a Llama account. Paste your Llama API key under Configure → Accounts.',
    button: BUTTONS.connectLlama,
  },
  qwen_not_connected: {
    status: 0,
    text: () => 'This resident needs a Qwen account. Paste your Qwen/DashScope API key under Configure → Accounts.',
    button: BUTTONS.connectQwen,
  },
  deepseek_not_connected: {
    status: 0,
    text: () => 'This resident needs a DeepSeek account. Paste your DeepSeek API key under Configure → Accounts.',
    button: BUTTONS.connectDeepseek,
  },
  meta_not_connected: {
    status: 0,
    text: () => 'This resident needs a Meta account. Paste your Meta API key under Configure → Accounts.',
    button: BUTTONS.connectMeta,
  },
  login_required: {
    status: 401,
    text: () => 'Sign in for 20 free messages a day, or connect your own account.',
    button: BUTTONS.signin,
  },
  allowance_used: {
    status: 429,
    text: p => `You have used today's free messages. More arrive at ${p.time || resetTimeLabel(p.resetAt)}.`,
    button: BUTTONS.connect,
  },
  house_closed: {
    status: 503,
    text: p => `The house has given out all its free replies today. It reopens at ${p.time || resetTimeLabel(p.resetAt)}.`,
    button: BUTTONS.connect,
  },
  model_not_included: {
    status: 403,
    text: p => `${p.model || 'That model'} is not part of the free allowance. Connect an account to use it.`,
    button: BUTTONS.connect,
  },
  no_credit: {
    status: 402,
    text: p => `Your ${p.account || 'account'} credit or spending limit is used up.`,
    button: BUTTONS.open,
  },
  key_rejected: {
    status: 401,
    text: p => `${p.account || 'Your account'} no longer accepts this connection. Connect again.`,
    button: BUTTONS.reconnect,
  },
  slow_down: {
    status: 429,
    text: p => `Too many messages at once. Try again in ${p.seconds ?? 10} seconds.`,
    button: BUTTONS.retry,
  },
  too_long: {
    status: 413,
    text: () => 'That message is too long for the free allowance.',
    button: BUTTONS.edit,
  },
  provider_down: {
    status: 502,
    text: p => `${p.provider || 'The provider'} is not answering right now.`,
    button: BUTTONS.retry,
  },
};

export class LineError extends Error {
  constructor(code, params = {}, extra = {}) {
    const m = MESSAGES[code];
    super(m ? m.text(params) : (params.message || code));
    this.name = 'LineError';
    this.code = code;
    this.params = { ...params };
    Object.assign(this, extra);
  }
}

// Accepts a code or a thrown error (LineError or plain Error).
export function messageFor(input, extra = {}) {
  if (input && typeof input === 'object' && input.code && MESSAGES[input.code]) {
    const code = input.code, m = MESSAGES[code];
    const params = { account: input.account, provider: input.provider, model: input.model, ...(input.params || {}), ...extra };
    if (input.resetAt) params.resetAt = input.resetAt;
    if (input.retryAfter != null) params.seconds = input.retryAfter;
    return { code, status: m.status, text: m.text(params), button: m.button ? { ...m.button } : null, params };
  }
  if (typeof input === 'string' && MESSAGES[input]) {
    const m = MESSAGES[input], params = { ...extra };
    if (params.resetAt && !params.time) params.time = resetTimeLabel(params.resetAt);
    return { code: input, status: m.status, text: m.text(params), button: m.button ? { ...m.button } : null, params };
  }
  return { code: 'error', status: 0, text: input?.message || String(input || 'The line dropped.'), button: null, params: { ...extra } };
}

export function accountUrl(account, action) {
  if (account === 'openrouter') return action === 'keys' ? 'https://openrouter.ai/settings/keys' : 'https://openrouter.ai/settings/credits';
  if (account === 'opencode') return 'https://opencode.ai/console';
  return 'https://openrouter.ai/settings/credits';
}
