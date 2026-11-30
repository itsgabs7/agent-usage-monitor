import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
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
  try {
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE sessions (id TEXT, started_at REAL, input_tokens INTEGER, output_tokens INTEGER)");
    db.exec("INSERT INTO sessions VALUES ('synthetic-wal', 1767225600, 4, 6)");
    assert.equal((await hermes.collect({ hermesHome: home })).sessions[0].usage.total, 10);
    db.exec('DROP TABLE sessions; CREATE VIEW sessions AS SELECT 1 AS id');
    assert.equal((await hermes.collect({ hermesHome: home })).issue, 'schema_incompatible');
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
