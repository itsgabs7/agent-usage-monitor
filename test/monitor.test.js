import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { codex } from '../src/adapters/codex.js';
import { claude } from '../src/adapters/claude.js';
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
  const dashboard = await collectDashboard({ codexHome: home, claudeHome: home, searchPath: home });
  assert.equal(dashboard.mode, 'local');
  assert.equal(dashboard.agents.find(a => a.id === 'claude').detected, true);
  assert.equal(dashboard.agents.find(a => a.id === 'claude').integrated, true);
  assert.equal(dashboard.agents.find(a => a.id === 'claude').diagnostics.sourceFound, false);
  assert.equal(dashboard.agents.find(a => a.id === 'codex').detected, false);
  assert.equal(dashboard.agents.find(a => a.id === 'codex').withTotals, 1);
});

test('reports partial numeric snapshots without manufacturing a total', async t => {
  const home = await sandbox(t);
  await rollout(home, 'sessions', 'partial', [meta(firstId), count(null)]);
  const dashboard = await collectDashboard({ codexHome: home, claudeHome: home, searchPath: '' });
  assert.equal(dashboard.sessions[0].usage.input, 0);
  assert.equal(dashboard.sessions[0].usage.total, null);
  assert.equal(dashboard.agents[0].withTotals, 0);
});

test('extracts recent default Codex windows without exposing account metadata', async t => {
  const home = await sandbox(t);
  const newer = '2026-01-02T12:00:00.000Z';
  const quota = (timestamp, limit_id, used_percent) => ({
    timestamp, type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: {
      limit_id, account_id: 'SYNTHETIC_ACCOUNT', credits: { balance: '999' },
      primary: { window_minutes: 300, resets_at: 1767373200, used_percent },
      secondary: { window_minutes: 10080, resets_at: 1767873600, used_percent: 0 },
    } },
  });
  await rollout(home, 'sessions', 'active', [
    meta(firstId), { type: 'turn_context', payload: { model: 'gpt-test' } }, count(120),
    quota(date, 'codex', 8), quota(newer, 'codex', 27.5), quota('2026-01-03T12:00:00Z', 'codex-special', 88),
  ]);
  const { sessions, quotas } = await codex.collect({ codexHome: home });
  assert.equal(quotas.session.remaining, 72.5);
  assert.equal(quotas.session.observedAt, newer);
  assert.equal(quotas.weekly.remaining, 100);
  assert.equal(quotas.session.origin, 'real');
  assert.equal(quotas.session.resetCredits, null);
  assert.doesNotMatch(JSON.stringify(quotas), /SYNTHETIC|balance|999/);
  assert.equal(sessions[0].modelUsage[0].model, 'gpt-test');
  assert.equal(sessions[0].modelUsage[0].usage.total, 120);
});

test('leaves mixed-model Codex sessions unattributed', async t => {
  const home = await sandbox(t);
  const context = model => ({ type: 'turn_context', payload: { model } });
  await rollout(home, 'sessions', 'multi', [meta(firstId), context('gpt-first'), count(50), context('gpt-second'), count(80)]);
  const { sessions } = await codex.collect({ codexHome: home });
  assert.equal(sessions[0].usage.total, 80);
  assert.deepEqual(sessions[0].modelUsage, []);
});

test('keeps Codex usage before the first known model outside model filters', async t => {
  const home = await sandbox(t);
  await rollout(home, 'sessions', 'late-model', [
    meta(firstId), count(10), { type: 'turn_context', payload: { model: 'gpt-test' } }, count(25),
  ]);
  const { sessions } = await codex.collect({ codexHome: home });
  assert.equal(sessions[0].usage.total, 25);
  assert.deepEqual(sessions[0].modelUsage, []);
});

test('Claude deduplicates streamed blocks, includes cache usage, and splits model totals', async t => {
  const home = await sandbox(t);
  const directory = join(home, 'projects', 'synthetic-project');
  await mkdir(join(directory, firstId, 'subagents'), { recursive: true });
  const row = (id, model, input, output, timestamp = date) => ({
    type: 'assistant', sessionId: firstId, timestamp, cwd: '/synthetic/private-project',
    message: { id, model, content: ['SYNTHETIC_PRIVATE_TEXT'], usage: {
      input_tokens: input, output_tokens: output, cache_read_input_tokens: 10, cache_creation_input_tokens: 2,
    } },
  });
  const records = [
    { type: 'user', sessionId: firstId, timestamp: date, cwd: '/synthetic/private-project', message: { content: 'SYNTHETIC_PROMPT' } },
    row('msg_synthetic1', 'claude-test-a', 3, 0),
    { ...row('msg_synthetic1', 'claude-test-a', 3, 5, '2026-01-01T12:01:00Z'),
      message: { id: 'msg_synthetic1', usage: { output_tokens: 5 } } },
    row('msg_synthetic1', 'claude-test-a', 3, 0, '2026-01-01T12:02:00Z'),
    row('msg_synthetic2', 'claude-test-b', 8, 2),
    row('msg_fake', '<synthetic>', 999, 999),
    { ...row('msg_sidechain', 'claude-test-a', 999, 999), isSidechain: true },
    { ...row('msg_malformed', 'claude-test-a', 999, 999), sessionId: { toLowerCase: 1 } },
  ];
  const save = (path, rows) => writeFile(path, rows.map(record => JSON.stringify(record)).join('\n'));
  await save(join(directory, firstId + '.jsonl'), records);
  await save(join(directory, secondId + '.jsonl'), [{ ...records[0], sessionId: secondId }]);
  await save(join(directory, firstId, 'subagents', 'agent-synthetic.jsonl'), [row('msg_child', 'claude-test-a', 999, 999)]);
  const dashboard = await collectDashboard({ claudeHome: home, codexHome: home, searchPath: '' });
  assert.equal(dashboard.sessions.length, 2);
  const session = dashboard.sessions.find(item => item.usage);
  assert.deepEqual(session.usage, { total: 42, input: 35, output: 7, cached: 20, reasoning: null });
  assert.deepEqual(session.modelUsage.map(entry => [entry.model, entry.usage.total]), [['claude-test-a', 20], ['claude-test-b', 22]]);
  assert.match(session.project.label, /^Project [a-f0-9]{8}$/);
  assert.equal(dashboard.sessions.find(item => !item.usage).project.id, session.project.id);
  assert.doesNotMatch(JSON.stringify(dashboard), /synthetic-project|private-project|SYNTHETIC|msg_synthetic|00000000-0000/);
  assert.equal(dashboard.agents.find(agent => agent.id === 'claude').withTotals, 1);
});

test('reports absent Claude logs as unavailable', async t => {
  const home = await sandbox(t);
  const result = await claude.collect({ claudeHome: home });
  assert.deepEqual(result, { sessions: [], diagnostics: { sourceFound: false, files: 0, skipped: 0 } });
});
