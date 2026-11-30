import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { test } from 'node:test';
import { createMonitorServer } from '../src/server.js';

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
