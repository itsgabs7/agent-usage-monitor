import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hermes } from '../src/adapters/hermes.js';
import { collectDashboard } from '../src/monitor.js';

const sqlite = await import('node:sqlite').catch(() => null);

async function sandbox(t) {
  const home = await mkdtemp(join(tmpdir(), 'aum-hermes-fixture-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

test('Hermes scans supported SQLite schemas without changing the database', { skip: !sqlite }, async t => {
  const home = await sandbox(t);
  const file = join(home, 'state.db');
  const db = new sqlite.DatabaseSync(file);
  db.exec(`
    CREATE TABLE sessions (id TEXT PRIMARY KEY, started_at REAL, ended_at REAL, last_activity_at REAL,
      input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER,
      reasoning_tokens INTEGER, api_call_count INTEGER, cwd TEXT, user_id TEXT, system_prompt TEXT);
    INSERT INTO sessions VALUES
      ('synthetic-id', 1767225600, NULL, 1767225615, 100, 50, 30, 20, 9, 2, '/synthetic/private', 'SYNTHETIC_USER', 'SYNTHETIC_PROMPT'),
      ('zero-id', 1767225600, NULL, NULL, 0, 0, 0, 0, 0, 0, NULL, NULL, NULL);
    CREATE TABLE session_model_usage (session_id TEXT, model TEXT, input_tokens INTEGER, output_tokens INTEGER,
      cache_read_tokens INTEGER, cache_write_tokens INTEGER, last_seen REAL, billing_base_url TEXT);
    INSERT INTO session_model_usage VALUES
      ('synthetic-id', 'anthropic/claude-fixture', 70, 20, 10, 5, 1767225604, 'SYNTHETIC_URL'),
      ('synthetic-id', 'gpt-fixture', 30, 30, 20, 15, 1767225610, 'SYNTHETIC_URL');
  `);
  db.close();
  const before = await readFile(file);
  const dashboard = await collectDashboard({ hermesHome: home, codexHome: home, claudeHome: home, searchPath: '' });
  const agent = dashboard.agents.find(item => item.id === 'hermes');
  assert.equal(agent.integration.state, 'partial');
  assert.equal(agent.integration.lastDataAt, '2026-01-01T00:00:10.000Z');
  const measured = dashboard.sessions.find(row => row.usage);
  assert.equal(measured.usage.total, 200);
  assert.deepEqual(measured.modelUsage.map(item => [item.model, item.usage.total]), [['anthropic/claude-fixture', 105], ['gpt-fixture', 95]]);
  assert.match(measured.project.label, /^Project /);
  assert.equal(dashboard.sessions.find(row => !row.usage).usageAt, null);
  assert.doesNotMatch(JSON.stringify(dashboard), /SYNTHETIC|synthetic-id|\/synthetic\/private/);
  assert.deepEqual(await readFile(file), before);
  assert.deepEqual(await readdir(home), ['state.db']);
});

test('Hermes reads committed data from a live WAL and declines unknown schemas', { skip: !sqlite }, async t => {
  const home = await sandbox(t);
  const db = new sqlite.DatabaseSync(join(home, 'state.db'));
  const hermesCache = new Map();
  const collect = () => hermes.collect({ hermesHome: home, hermesCache });
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE sessions (id TEXT, started_at REAL, input_tokens INTEGER, output_tokens INTEGER)");
    db.exec("INSERT INTO sessions VALUES ('synthetic-wal', 1767225600, 4, 6)");
    const first = await collect();
    assert.equal(first.sessions[0].usage.total, 10);
    assert.equal(await collect(), first);
    db.exec("UPDATE sessions SET input_tokens = 9 WHERE id = 'synthetic-wal'");
    assert.equal((await collect()).sessions[0].usage.total, 15);
    db.exec('DROP TABLE sessions; CREATE VIEW sessions AS SELECT 1 AS id');
    assert.equal((await collect()).issue, 'schema_incompatible');
  } finally {
    db.close();
  }
});

test('Hermes reports missing files without creating a database', async t => {
  const home = await sandbox(t);
  const result = await hermes.collect({ hermesHome: home });
  assert.equal(result.diagnostics.sourceFound, false);
  assert.deepEqual(await readdir(home), []);
});

test('correlates a measured Codex thread without exposing the Hermes model config or rewriting totals', { skip: !sqlite }, async t => {
  const home = await sandbox(t);
  const id = '00000000-0000-0000-0000-000000000043';
  const db = new sqlite.DatabaseSync(join(home, 'state.db'));
  db.exec('CREATE TABLE sessions (id TEXT, started_at REAL, input_tokens INTEGER, output_tokens INTEGER, model_config TEXT)');
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run('local-fixture', 1767225600, 4, 6,
    JSON.stringify({ codex_thread_id: id, privateLabel: 'SYNTHETIC_PRIVATE_CONFIG' }));
  db.close();
  const dir = join(home, 'sessions');
  await mkdir(dir);
  await writeFile(join(dir, 'rollout-test.jsonl'), [
    { type: 'session_meta', payload: { id, timestamp: '2026-01-01T00:00:00Z' } },
    { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 12 } } } },
  ].map(row => JSON.stringify(row)).join('\n'));
  const data = await collectDashboard({ hermesHome: home, codexHome: home, claudeHome: home, searchPath: '' });
  assert.equal(data.possibleOverlap, 1);
  assert.equal(data.sessions.find(row => row.agent === 'hermes').possibleOverlap, true);
  assert.equal(data.sessions.reduce((sum, row) => sum + row.usage.total, 0), 22);
  assert.doesNotMatch(JSON.stringify(data), /SYNTHETIC_PRIVATE_CONFIG|codex_thread_id|linkedCodexId|00000000-0000-/);
});
