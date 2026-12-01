import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { test } from 'node:test';
import { createMonitorServer } from '../src/server.js';
import { demoDashboard } from '../src/demo.js';

async function listen(t, options, observeRequest) {
  const server = createMonitorServer(options);
  if (observeRequest) server.on('request', observeRequest);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('serves the dashboard and synthetic API without running the local collector', async t => {
  const base = await listen(t, { demo: true, collect: () => assert.fail('Demo accessed the local collector') });
  const response = await fetch(base + '/');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy'), /connect-src 'self'/);
  assert.match(await response.text(), /Usage overview/);
  for (const asset of ['/style.css', '/dashboard.js', '/favicon.svg']) {
    assert.equal((await fetch(base + asset)).status, 200);
  }
  const data = await fetch(base + '/api/dashboard');
  assert.equal(data.headers.get('cache-control'), 'no-store');
  const dashboard = await data.json();
  assert.equal(dashboard.mode, 'demo');
  assert.ok(dashboard.sessions.length > 0);
  assert.ok(dashboard.sessions.every(s => s.id.startsWith('demo-')));
});

test('serves aggregates and bounded filtered pages from the same scan while preserving legacy usage', async t => {
  let scans = 0;
  const data = demoDashboard(new Date('2026-11-24T12:00:00Z'));
  const base = await listen(t, { collect: () => { scans++; return data; } });
  const get = async path => {
    const result = await fetch(base + path);
    assert.equal(result.status, 200, path);
    return result.json();
  };
  const criteria = 'agent=codex&model=gpt-demo-model&days=14';
  const overview = await get('/api/overview?group=project&' + criteria);
  assert.equal(overview.sessions, undefined);
  assert.equal(overview.totalSessions, data.sessions.length);
  assert.equal(overview.trend.length, 14);
  assert.ok(overview.trend.some(day => !day.known && day.total === null));
  assert.ok(overview.filters.models.includes('gpt-demo-model'));
  const pageUrl = '/api/sessions?snapshot=' + overview.snapshot + '&limit=1&' + criteria;
  const first = await get(pageUrl);
  const second = await get(pageUrl + '&page=2');
  assert.equal(first.sessions.length, 1);
  assert.equal(second.sessions.length, 1);
  assert.equal(scans, 1);
  const legacy = await get('/api/usage?' + criteria);
  assert.deepEqual(overview.summary, legacy.summary);
  assert.deepEqual(overview.comparison, legacy.comparisons.project);
  assert.equal(first.total, legacy.sessions.length);
  assert.deepEqual([...first.sessions, ...second.sessions], legacy.sessions.slice(0, 2));
  assert.equal((await get(pageUrl + '&page=500')).sessions.length, 0);
  assert.equal((await fetch(base + '/api/sessions?limit=101')).status, 400);
  assert.equal((await fetch(base + pageUrl + '&limit=2')).status, 400);
  assert.equal((await fetch(base + '/api/overview?group=bogus')).status, 400);
  await get('/api/overview');
  assert.equal((await fetch(base + pageUrl)).status, 200);
  await get('/api/overview');
  assert.equal((await fetch(base + pageUrl)).status, 409);
});

test('represents absence of measured usage explicitly in the overview', async t => {
  const base = await listen(t, { collect: () => ({
    mode: 'local', scannedAt: '2026-11-24T12:00:00Z', sessions: [], agents: [], quotas: {},
  }) });
  const overview = await (await fetch(base + '/api/overview')).json();
  assert.deepEqual(overview.summary, { sessions: 0, withTotals: 0, tokens: null });
  assert.ok(overview.trend.every(day => day.total === null));
});

test('rejects foreign host, cross-origin requests, unlisted files and unsupported methods', async t => {
  const base = await listen(t, { demo: true });
  assert.equal(await new Promise((resolve, reject) => {
    request(base + '/api/dashboard', { headers: { Host: 'foreign.example' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject).end();
  }), 403);
  assert.equal((await fetch(base + '/api/dashboard', { headers: { Origin: 'http://127.0.0.1:9999' } })).status, 403);
  assert.equal((await fetch(base + '/package.json')).status, 404);
  assert.equal((await fetch(base + '/api/dashboard', { method: 'POST' })).status, 405);
});

test('shares an ongoing scan and refreshes again after completion', async t => {
  let calls = 0;
  let requests = 0;
  let finishScan;
  let requestsArrived;
  const scanning = new Promise(resolve => { finishScan = resolve; });
  const bothRequests = new Promise(resolve => { requestsArrived = resolve; });
  const base = await listen(t, { collect: async () => {
    calls++;
    await scanning;
    return { calls };
  } }, () => {
    requests++;
    if (requests === 2) requestsArrived();
  });
  const first = fetch(base + '/api/dashboard');
  const second = fetch(base + '/api/dashboard');
  await bothRequests;
  finishScan();
  for (const response of await Promise.all([first, second])) {
    assert.deepEqual(await response.json(), { calls: 1 });
  }
  assert.deepEqual(await (await fetch(base + '/api/dashboard')).json(), { calls: 2 });
});

test('omits internal error details and permits a retry', async t => {
  let fail = true;
  const base = await listen(t, { collect: () => {
    if (fail) throw new Error('SYNTHETIC_PRIVATE_PATH');
    return { mode: 'local' };
  } });
  const unavailable = await fetch(base + '/api/dashboard');
  assert.equal(unavailable.status, 500);
  assert.doesNotMatch(await unavailable.text(), /SYNTHETIC/);
  fail = false;
  assert.equal((await fetch(base + '/api/dashboard')).status, 200);
});

test('serves provider settings and validates same-origin JSON writes', async t => {
  const base = await listen(t, { demo: true });
  const page = await fetch(base + '/settings?provider=claude');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Provider settings/);
  const api = base + '/api/settings';
  const initial = await fetch(api);
  assert.equal(initial.headers.get('cache-control'), 'no-store');
  assert.equal((await initial.json()).mode, 'demo');
  const payload = { revision: 0, provider: { plan: 'Synthetic Plan' } };
  const put = (headers, body = JSON.stringify(payload)) => fetch(api + '/hermes', { method: 'PUT', headers, body });
  assert.equal((await put({ Origin: 'http://foreign.invalid', 'Content-Type': 'application/json' })).status, 403);
  assert.equal((await put({ 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await put({ 'Content-Type': 'application/json' }, 'x'.repeat(16_385))).status, 413);
  assert.equal((await put({ 'Content-Type': 'application/json' }, '{')).status, 400);
  const valid = await put({ Origin: base, 'Content-Type': 'application/json' });
  assert.equal(valid.status, 200);
  assert.equal((await valid.json()).providers.hermes.plan, 'Synthetic Plan');
  assert.equal((await put({ 'Content-Type': 'application/json' })).status, 409);
  assert.equal((await (await fetch(api)).json()).revision, 1);
});
