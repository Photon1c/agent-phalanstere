import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { MESSAGES, LineError, messageFor, resetTimeLabel, accountUrl } from '../public/js/messages.js';

const ALL = [
  'not_connected', 'meta_not_connected', 'login_required', 'allowance_used', 'house_closed', 'model_not_included',
  'no_credit', 'key_rejected', 'slow_down', 'too_long', 'provider_down',
];

test('every code in the table has wording and a way forward', () => {
  for (const code of ALL) {
    assert.ok(MESSAGES[code], 'missing code ' + code);
    const info = messageFor(code, { account: 'OpenRouter', provider: 'OpenAI', model: 'gpt-x', seconds: 5, time: '14:00', resetAt: '2026-12-28T14:00:00Z' });
    assert.equal(info.code, code);
    assert.ok(info.text.length > 10, code + ' has text');
    assert.ok(info.button && info.button.label, code + ' has a button');
    assert.ok(info.button.action, code + ' button has an action');
    assert.equal(typeof info.status, 'number');
  }
});

test('wording matches the spec table', () => {
  assert.match(messageFor('not_connected').text, /Residents need a connected account to reply/);
  assert.equal(messageFor('not_connected').button.label, 'Connect OpenRouter');
  assert.match(messageFor('meta_not_connected').text, /Meta account/);
  assert.equal(messageFor('meta_not_connected').button.label, 'Connect Meta');
  assert.equal(messageFor('login_required').text, 'Sign in for 20 free messages a day, or connect your own account.');
  assert.equal(messageFor('login_required').button.label, 'Sign in');
  assert.equal(messageFor('allowance_used', { time: '14:00' }).text, "You have used today's free messages. More arrive at 14:00.");
  assert.equal(messageFor('allowance_used').button.label, 'Connect OpenRouter');
  assert.equal(messageFor('house_closed', { time: 'midnight UTC' }).text, 'The house has given out all its free replies today. It reopens at midnight UTC.');
  assert.equal(messageFor('model_not_included', { model: 'Opus' }).text, 'Opus is not part of the free allowance. Connect an account to use it.');
  assert.equal(messageFor('no_credit', { account: 'OpenRouter' }).text, 'Your OpenRouter credit or spending limit is used up.');
  assert.equal(messageFor('no_credit', { account: 'OpenRouter' }).button.label, 'Open account');
  assert.equal(messageFor('key_rejected', { account: 'OpenRouter' }).text, 'OpenRouter no longer accepts this connection. Connect again.');
  assert.equal(messageFor('key_rejected', { account: 'OpenRouter' }).button.label, 'Reconnect');
  assert.equal(messageFor('slow_down', { seconds: 7 }).text, 'Too many messages at once. Try again in 7 seconds.');
  assert.equal(messageFor('slow_down').button.label, 'Try again');
  assert.equal(messageFor('too_long').text, 'That message is too long for the free allowance.');
  assert.equal(messageFor('too_long').button.label, 'Edit message');
  assert.equal(messageFor('provider_down', { provider: 'OpenAI' }).text, 'OpenAI is not answering right now.');
  assert.equal(messageFor('provider_down').button.label, 'Try again');
});

test('status codes match the table', () => {
  assert.equal(MESSAGES.not_connected.status, 0);
  assert.equal(MESSAGES.login_required.status, 401);
  assert.equal(MESSAGES.allowance_used.status, 429);
  assert.equal(MESSAGES.house_closed.status, 503);
  assert.equal(MESSAGES.model_not_included.status, 403);
  assert.equal(MESSAGES.no_credit.status, 402);
  assert.equal(MESSAGES.key_rejected.status, 401);
  assert.equal(MESSAGES.slow_down.status, 429);
  assert.equal(MESSAGES.too_long.status, 413);
  assert.equal(MESSAGES.provider_down.status, 502);
});

test('LineError carries a code and formats through messageFor', () => {
  const err = new LineError('no_credit', { account: 'OpenRouter' });
  assert.equal(err.code, 'no_credit');
  assert.equal(err.message, 'Your OpenRouter credit or spending limit is used up.');
  const info = messageFor(err);
  assert.equal(info.code, 'no_credit');
  assert.equal(info.button.action, 'open');
  assert.equal(JSON.stringify(err).includes('sk-'), false);
});

test('LineError extra fields are kept for retry hints', () => {
  const err = new LineError('slow_down', { seconds: 12 });
  assert.equal(err.params.seconds, 12);
  assert.equal(messageFor(err).text, 'Too many messages at once. Try again in 12 seconds.');
});

test('resetAt is shown as a friendly time in allowance wording', () => {
  const info = messageFor('allowance_used', { resetAt: new Date(Date.now() + 3600_000).toISOString() });
  assert.match(info.text, /^You have used today's free messages\. More arrive at .+\.$/);
  assert.equal(resetTimeLabel('not a date'), 'midnight UTC');
  const fixed = new Date(2026, 11, 28, 23, 30);
  assert.match(resetTimeLabel(new Date(2026, 11, 28, 23, 59), fixed), /\d/);
  assert.match(resetTimeLabel(new Date(2027, 0, 2, 0, 0), fixed), /Jan|2/);
});

test('unknown failures fall back to their own message and no button', () => {
  const info = messageFor(new Error('The line dropped.'));
  assert.equal(info.code, 'error');
  assert.equal(info.text, 'The line dropped.');
  assert.equal(info.button, null);
  const weird = new LineError('not_a_code', { message: 'Plain reason' });
  assert.equal(weird.message, 'Plain reason');
  assert.equal(messageFor(weird).text, 'Plain reason');
});

test('account links point at the account settings', () => {
  assert.match(accountUrl('openrouter'), /^https:\/\/openrouter\.ai\//);
  assert.match(accountUrl('openrouter', 'keys'), /keys/);
  assert.match(accountUrl('opencode'), /^https:\/\/opencode\.ai\//);
});
