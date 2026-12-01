import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readLocalJson } from '../src/local-json.js';

test('local JSON accepts an exact-size regular file and refuses directories and links', async t => {
  const home = await mkdtemp(join(tmpdir(), 'aum-audit-local-file-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const file = join(home, 'fixture.json');
  const directory = join(home, 'dir');
  const link = join(home, 'alias.json');
  const raw = '{"synthetic":true}';
  await writeFile(file, raw, { mode: 0o600 });
  await mkdir(directory);
  const limits = { maxBytes: Buffer.byteLength(raw) };
  assert.deepEqual(await readLocalJson(file, limits), { synthetic: true });
  await assert.rejects(readLocalJson(file, { maxBytes: limits.maxBytes - 1 }), /size limit/);
  await assert.rejects(readLocalJson(directory, limits), /regular file/);
  try {
    await symlink(file, link, 'file');
  } catch (error) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error.code)) throw error;
    t.diagnostic('Symbolic link creation requires Windows Developer Mode or an elevated process.');
    return;
  }
  await assert.rejects(readLocalJson(link, limits), /regular file/);
});
