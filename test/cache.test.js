import assert from 'node:assert/strict';
import { appendFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createJsonlCache } from '../src/adapters/jsonl-cache.js';
import { createCollector } from '../src/monitor.js';

async function sandbox(t) {
  const root = await mkdtemp(join(tmpdir(), 'aum-cache-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('reuses unchanged normalized records and consumes only new complete bytes', async t => {
  const path = join(await sandbox(t), 'synthetic.jsonl');
  const cache = createJsonlCache();
  let consumed = 0;
  const read = () => cache.read(path, () => [], (state, line) => {
    consumed++;
    try { state.push(JSON.parse(line).count); } catch { /* incomplete */ }
  }, (state, skipped) => ({ state: state.slice(), skipped }));
  await writeFile(path, '{"count":1}\n{"count":');
  assert.deepEqual(await read(), { state: [1], skipped: 0 });
  assert.equal(consumed, 2);
  await read();
  assert.equal(consumed, 2);
  await appendFile(path, '2}\n{"count":3}');
  assert.deepEqual(await read(), { state: [1, 2, 3], skipped: 0 });
  assert.equal(consumed, 4);
  await appendFile(path, '\r\n{"count":4}\n');
  assert.deepEqual(await read(), { state: [1, 2, 3, 4], skipped: 0 });
  await writeFile(path, '{"count":9}\n');
  assert.deepEqual(await read(), { state: [9], skipped: 0 });
  await rename(path, path + '.old');
  await writeFile(path, '{"count":10}\n');
  assert.deepEqual(await read(), { state: [10], skipped: 0 });
});

test('bounds incomplete oversized lines across chunks and recovers at the next newline', async t => {
  const path = join(await sandbox(t), 'large.jsonl');
  const cache = createJsonlCache({ maxLineBytes: 1024 });
  const read = () => cache.read(path, () => [], (state, line) => state.push(line),
    (state, skipped) => ({ state: state.slice(), skipped }));
  await writeFile(path, 'x'.repeat(2_000_000));
  assert.deepEqual(await read(), { state: [], skipped: 1 });
  await appendFile(path, 'more\n{"real":true}\n');
  assert.deepEqual(await read(), { state: ['{"real":true}'], skipped: 1 });
});

test('collector tracks appends and deletions across refreshes', async t => {
  const home = await sandbox(t);
  const dir = join(home, 'sessions');
  await mkdir(dir);
  const path = join(dir, 'rollout-synthetic.jsonl');
  const row = total => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count',
    info: { total_token_usage: { total_tokens: total } } } });
  const meta = JSON.stringify({ type: 'session_meta', payload: { timestamp: '2026-01-01T00:00:00.000Z',
    id: '00000000-0000-0000-0000-000000000001' } });
  await writeFile(path, meta + '\n' + row(3) + '\n');
  const collect = createCollector({ codexHome: home, claudeHome: home, hermesHome: home, searchPath: '' });
  assert.equal((await collect()).sessions[0].usage.total, 3);
  await appendFile(path, row(9) + '\n');
  assert.equal((await collect()).sessions[0].usage.total, 9);
  await rm(path);
  assert.deepEqual((await collect()).sessions, []);
});
