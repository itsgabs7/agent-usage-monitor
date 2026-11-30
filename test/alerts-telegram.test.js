import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { evaluateAlerts } from '../src/alerts.js';
import { createTelegramBot, telegramClient, telegramConfig } from '../src/telegram.js';

const now = Date.parse('2026-08-10T12:00:00Z');
const at = hours => new Date(now + hours * 3_600_000).toISOString();

test('alerts respect provenance, explicit expiry, stale timestamps, and disabled thresholds', () => {
  const agent = { id: 'codex', integrated: true, integration: { lastDataAt: at(-28) } };
  const quota = { agent: 'codex',
    session: { origin: 'real', unit: 'percent', remaining: 10, observedAt: at(-0.1), resetsAt: at(0.5) },
    weekly: { origin: 'estimated', unit: 'percent', remaining: 0, resetsAt: at(0.5), resetCredits: 2, resetExpiresAt: at(4) },
  };
  const active = evaluateAlerts([agent], [quota], undefined, now);
  assert.deepEqual(active.map(item => [item.kind, item.origin]), [['stale', 'real'], ['low', 'real'], ['renewal', 'real'], ['credits', 'estimated']]);
  assert.equal(active.find(item => item.kind === 'credits').at, at(4));
  assert.deepEqual(evaluateAlerts([agent], [quota],
    { lowPercent: 0, quotaLeadMinutes: 0, creditLeadDays: 0, staleHours: 0 }, now), []);
  const expired = { ...quota, session: { ...quota.session, observedAt: at(-2) }, weekly: { ...quota.weekly, resetExpiresAt: null } };
  assert.deepEqual(evaluateAlerts([agent], [expired], { staleHours: 0 }, now), []);
});

test('Telegram permits only recognized commands from allowed private senders', async () => {
  const sent = [];
  const routes = [];
  const bot = createTelegramBot({
    config: { users: new Set(['123']) },
    client: { send: async (user, text) => sent.push({ user, text }) },
    readLocal: async route => {
      routes.push(route);
      return { mode: 'local', agents: [], summary: { sessions: 1, tokens: 5, withTotals: 1 },
        comparisons: { agent: [] }, projects: [], quotas: [] };
    },
  });
  const update = (id, user, chat, type, text, isBot = false) =>
    ({ update_id: id, message: { from: { id: user, is_bot: isBot }, chat: { id: chat, type }, text } });
  const next = await bot.process([
    update(1, 200, 200, 'private', '/status'),
    update(2, 123, 400, 'private', '/status'),
    update(3, 123, 123, 'group', '/status'),
    update(4, 123, 123, 'private', '/status', true),
    update(5, 123, 123, 'private', '/unknown'),
    update(6, 123, 123, 'private', '/status'),
    update(7, 123, 123, 'private', '/usage'),
    update(8, 123, 123, 'private', '/quotas'),
    update(9, 123, 123, 'private', '/projects'),
  ]);
  assert.equal(next, 10);
  assert.deepEqual(routes, ['/api/agents', '/api/usage', '/api/quotas', '/api/projects']);
  assert.equal(sent.length, 4);
  assert.ok(sent.every(item => item.user === '123'));
  assert.match(sent[1].text, /5 tokens/);
});

test('Telegram mocks verified transport and deduplicates delivery per user', async () => {
  const calls = [];
  const mock = telegramClient('synthetic-token', async (url, data) => {
    calls.push({ url, data, body: JSON.parse(data.body) });
    return { ok: true, json: async () => ({ ok: true, result: [] }) };
  });
  assert.deepEqual(await mock.poll(17, 15), []);
  const bot = createTelegramBot({
    config: { users: new Set(['1', '2']), pushAlerts: true }, client: mock,
    readLocal: async () => ({ mode: 'local', alerts: [{ id: 'synthetic-alert', agent: 'codex', family: 'session', kind: 'low', remaining: 4, at: at(3) }] }),
  });
  await bot.deliverAlerts(now);
  await bot.deliverAlerts(now + 60_000);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.url.startsWith('https://api.telegram.org/') && call.data.redirect === 'error'));
  assert.deepEqual(calls.slice(1).map(call => call.body.chat_id), [1, 2]);
  assert.ok(calls.slice(1).every(call => call.body.protect_content === true));
});

test('Telegram validates only its local opt-in configuration without a network call', async t => {
  const home = await mkdtemp(join(tmpdir(), 'aum-telegram-test-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const file = join(home, 'telegram.local.json');
  const token = '123456:' + 'x'.repeat(25);
  await writeFile(file, JSON.stringify({ token, userIds: [123], pushAlerts: false }), { mode: 0o600 });
  const parsed = await telegramConfig(home);
  assert.equal(parsed.token, token);
  assert.deepEqual([...parsed.users], ['123']);
  if (process.platform !== 'win32') {
    await chmod(file, 0o644);
    await assert.rejects(telegramConfig(home), /private file/);
  }
});
