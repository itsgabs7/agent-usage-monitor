import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { codex } from '../src/adapters/codex.js';
import { collectDashboard } from '../src/monitor.js';

const firstId = '00000000-0000-0000-0000-000000000001';
const secondId = '00000000-0000-0000-0000-000000000002';
const date = '2026-01-01T12:00:00.000Z';
const meta = id => ({
  timestamp: date,
  type: 'session_meta',
  payload: { id, timestamp: date, cwd: '/synthetic/private-project', instructions: 'SYNTHETIC_PRIVATE_TEXT' },
});
const count = (total, timestamp = date) => ({
  timestamp,
  type: 'event_msg',
  payload: {
    type: 'token_count',
    info: {
      total_token_usage: { total_tokens: total, input_tokens: 0, output_tokens: -1, cached_input_tokens: '40' },
      last_token_usage: { total_tokens: 999 },
    },
    rate_limits: { primary: { used_percent: 12 }, account_id: 'SYNTHETIC_ACCOUNT' },
  },
});

async function sandbox(t) {
  const directory = await mkdtemp(join(tmpdir(), 'aum-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function rollout(root, folder, name, records) {
  const directory = join(root, folder);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'rollout-' + name + '.jsonl'),
    records.map(record => typeof record === 'string' ? record : JSON.stringify(record)).join('\n'));
}

test('keeps the latest cumulative snapshot and excludes private fields', async t => {
  const home = await sandbox(t);
  await rollout(home, 'sessions/2026/01/01', 'active', [
    meta(firstId),
    count(70),
    { type: 'response_item', payload: { content: 'SYNTHETIC_PROMPT' } },
    count(100),
    { type: 'event_msg', payload: { type: 'token_count', info: null } },
    '{"type":"event_msg","payload":{"type":"token_count"',
  ]);
  const { sessions, diagnostics } = await codex.collect({ codexHome: home });
  assert.equal(sessions.length, 1);
  assert.deepEqual(sessions[0].usage, { total: 100, input: 0, output: null, cached: null, reasoning: null });
  assert.equal(sessions[0].startedAt, date);
  assert.equal(sessions[0].usageAt, date);
  assert.match(sessions[0].id, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(sessions), /SYNTHETIC|private-project|00000000-0000/);
  assert.deepEqual(diagnostics, { sourceFound: true, files: 1, skipped: 1 });
});

test('deduplicates active and archived copies and preserves sessions without counters', async t => {
  const home = await sandbox(t);
  await rollout(home, 'sessions', 'active', [meta(firstId), count(25)]);
  await rollout(home, 'archived_sessions', 'archived', [meta(firstId), count(50, '2026-01-02T12:00:00Z')]);
  await rollout(home, 'archived_sessions', 'metadata', [meta(secondId)]);
  await rollout(home, 'archived_sessions', 'invalid', [meta('not-a-session-id'), count(800)]);
  await writeFile(join(home, 'auth.json'), 'SYNTHETIC_CREDENTIAL');
  await writeFile(join(home, 'sessions', 'history.jsonl'), JSON.stringify(meta(secondId)));
  const { sessions, diagnostics } = await codex.collect({ codexHome: home });
  assert.equal(sessions.length, 2);
  assert.equal(sessions.find(s => s.usage).usage.total, 50);
  assert.equal(sessions.find(s => !s.usage).usageAt, null);
  assert.deepEqual(diagnostics, { sourceFound: true, files: 4, skipped: 1 });
});

test('reports missing log roots separately from empty log roots', async t => {
  const home = await sandbox(t);
  assert.equal((await codex.collect({ codexHome: home })).diagnostics.sourceFound, false);
  await mkdir(join(home, 'sessions'));
  const { sessions, diagnostics } = await codex.collect({ codexHome: home });
  assert.deepEqual(sessions, []);
  assert.deepEqual(diagnostics, { sourceFound: true, files: 0, skipped: 0 });
});

test('detects commands on PATH without executing them or equating them with integrations', async t => {
  const home = await sandbox(t);
  const suffix = process.platform === 'win32' ? '.cmd' : '';
  await writeFile(join(home, 'claude' + suffix), 'SYNTHETIC_NOT_A_PROGRAM', { mode: 0o700 });
  await rollout(home, 'sessions', 'local', [meta(firstId), count(0)]);
  const dashboard = await collectDashboard({ codexHome: home, searchPath: home });
  assert.equal(dashboard.mode, 'local');
  assert.equal(dashboard.agents.find(a => a.id === 'claude').detected, true);
  assert.equal(dashboard.agents.find(a => a.id === 'claude').integrated, false);
  assert.equal(dashboard.agents.find(a => a.id === 'codex').detected, false);
  assert.equal(dashboard.agents.find(a => a.id === 'codex').withTotals, 1);
});

test('reports partial numeric snapshots without manufacturing a total', async t => {
  const home = await sandbox(t);
  await rollout(home, 'sessions', 'partial', [meta(firstId), count(null)]);
  const dashboard = await collectDashboard({ codexHome: home, searchPath: '' });
  assert.equal(dashboard.sessions[0].usage.input, 0);
  assert.equal(dashboard.sessions[0].usage.total, null);
  assert.equal(dashboard.agents[0].withTotals, 0);
});
