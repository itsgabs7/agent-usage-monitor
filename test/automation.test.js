import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { compareUsage, selectUsage, summarize } from '../public/usage.js';
import { providerQuotas, recommendations } from '../src/recommendation.js';
import { createMonitorServer } from '../src/server.js';

const now = Date.parse('2026-08-10T12:00:00.000Z');
const at = hours => new Date(now + hours * 3_600_000).toISOString();
const agent = (id, state, detected = true) => ({ id, detected, integrated: true, integration: { state } });
const reading = (remaining, observedAt, resetsAt, origin = 'real') => ({ unit: 'percent', origin, remaining, observedAt, resetsAt });

test('recommendations use fresh observations and explicit renewal or expiry dates', () => {
  const agents = [agent('first', 'ready'), agent('second', 'missing'), agent('third', 'ready', false)];
  const recorded = {
    first: { session: reading(10, at(-0.5), at(2)), weekly: reading(88, at(-3), at(30)) },
    third: { session: reading(1, at(-0.5), at(2)) },
  };
  const settings = { providers: {
    first: { renewsAt: at(100), monthlyCost: 39, currency: 'BRL' },
    second: { session: { origin: 'manual', resetCredits: 2, resetExpiresAt: at(72) } },
  } };
  const quotas = providerQuotas(agents, recorded, settings);
  assert.equal(quotas[0].subscription.monthlyCost, 39);
  const advice = recommendations(agents, quotas, now);
  assert.deepEqual(advice.map(item => item.code),
    ['low_quota', 'check_source', 'credits_expiring', 'review_renewal', 'review_headroom']);
  assert.ok(advice.every(item => item.agent !== 'third'));
  assert.equal(advice.find(item => item.code === 'credits_expiring').at, at(72));
});

test('passes on expired, old, and estimated balances and never guesses credit expiry from a quota reset', () => {
  const agents = [agent('a', 'ready'), agent('b', 'ready'), agent('c', 'ready')];
  const readings = [
    { agent: 'a', session: { ...reading(0, at(-2), at(1)), resetCredits: 1 } },
    { agent: 'b', weekly: reading(15, at(-0.1), at(-0.05)) },
    { agent: 'c', session: reading(0, at(-0.1), at(1), 'estimated') },
  ];
  assert.deepEqual(recommendations(agents, readings, now), []);
});

test('compares independently by agent, attributable model, and pseudonymous project', () => {
  const first = { agent: 'claude', startedAt: at(0), project: { id: 'p', label: 'Synthetic P' }, usage: { total: 30 },
    modelUsage: [{ model: 'model-a', usage: { total: 10 } }, { model: 'model-b', usage: { total: 20 } }] };
  const second = { agent: 'codex', startedAt: at(-48), project: first.project, usage: { total: 5 }, modelUsage: [] };
  const third = { agent: 'hermes', startedAt: at(-24), usage: null };
  const data = [first, second, third];
  assert.deepEqual(summarize(selectUsage(data, at(0), { days: '2', model: 'model-a', project: 'p' })),
    { tokens: 10, sessions: 1, withTotals: 1 });
  assert.deepEqual(compareUsage(data, 'agent').map(group => group.tokens), [30, 5, null]);
  assert.equal(compareUsage(data, 'project')[0].tokens, 35);
  assert.deepEqual(compareUsage(data, 'model').map(group => [group.id, group.tokens]),
    [['model-b', 20], ['model-a', 10], [null, 5]]);
});

async function listen(t, options) {
  const server = createMonitorServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('local automation API exposes documented resources without authentication material', async t => {
  const base = await listen(t, { demo: true });
  const get = async path => {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  };
  const agents = await get('/api/agents');
  assert.equal(agents.mode, 'demo');
  assert.equal(agents.agents.find(item => item.id === 'hermes').integration.origin, 'synthetic');
  assert.equal(agents.agents.find(item => item.id === 'antigravity').integration.state, 'unsupported');
  const usage = await get('/api/usage?agent=claude&model=claude-demo-model&days=7');
  assert.ok(usage.sessions.length > 0);
  assert.ok(usage.sessions.every(item => item.agent === 'claude' && item.modelUsage[0].model === 'claude-demo-model'));
  assert.ok(usage.comparisons.project.length > 0);
  assert.ok((await get('/api/projects')).projects.every(item => item.id.startsWith('demo')));
  assert.equal((await get('/api/quotas')).quotas.find(item => item.agent === 'claude').session.origin, 'manual');
  assert.ok((await get('/api/recommendation')).recommendations.some(item => item.code === 'credits_expiring'));
  const response = await fetch(base + '/api/settings/preferences', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: 0, preferences: { language: 'pt-BR', refreshSeconds: 30 } }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await get('/api/settings')).preferences, { language: 'pt-BR', refreshSeconds: 30 });
  for (const query of ['days=400', 'agent=bad', 'since=2026-02-31', 'days=7&until=2026-02-01', 'model=a&model=b']) {
    assert.equal((await fetch(base + '/api/usage?' + query)).status, 400);
  }
});

test('health endpoint is independent of adapters and settings', async t => {
  const base = await listen(t, { collect: () => assert.fail('Health scanned local files') });
  const response = await fetch(base + '/api/health');
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.mode, 'local');
  assert.match(health.version, /^\d+\.\d+\.\d+(?:-[\da-z.-]+)?$/i);
});
