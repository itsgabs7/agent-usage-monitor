import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createSettingsStore, validateProvider } from '../src/settings.js';

const now = '2026-01-02T12:00:00.000Z';
const manual = {
  plan: 'Synthetic Pro',
  cycle: 'monthly',
  renewsAt: now,
  session: { origin: 'manual', unit: 'credits', allowance: 50, remaining: 0, resetCredits: 2, resetsAt: now },
  weekly: { origin: 'estimated', unit: 'percent', allowance: 100, remaining: 12.5, resetCredits: null, resetsAt: null },
};

async function sandbox(t) {
  const home = await mkdtemp(join(tmpdir(), 'aum-config-test-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

test('preserves manual and estimated settings across store restarts', async t => {
  const home = await sandbox(t);
  const store = createSettingsStore({ home });
  assert.deepEqual(await store.read(), { version: 1, revision: 0, providers: {} });
  assert.deepEqual(await readdir(home), []);
  await store.update('claude', { revision: 0, provider: manual });
  assert.deepEqual((await createSettingsStore({ home }).read()).providers.claude, manual);
  assert.deepEqual(await readdir(home), ['settings.json']);
  const updated = await createSettingsStore({ home }).update('claude', { revision: 1, provider: { weekly: null } });
  assert.equal(updated.providers.claude.weekly, null);
  assert.equal(updated.providers.claude.session, null);
  assert.equal(updated.revision, 2);
});

test('validates provenance, units, timestamps and unexpected properties', () => {
  assert.throws(() => validateProvider({ privateKey: 'SYNTHETIC' }), /Unexpected/);
  assert.throws(() => validateProvider({ session: { ...manual.session, origin: 'real' } }), /source/);
  assert.throws(() => validateProvider({ weekly: { ...manual.weekly, remaining: 101 } }), /remaining/i);
  assert.throws(() => validateProvider({ weekly: { ...manual.weekly, allowance: 10 } }), /exceed/);
  assert.throws(() => validateProvider({ session: { ...manual.session, resetCredits: 2.5 } }), /whole number/);
  assert.throws(() => validateProvider({ renewsAt: '2026-02-30T12:00:00.000Z' }), /timestamp/);
  assert.equal(validateProvider({ session: { origin: 'manual', unit: 'percent' } }).session, null);
});

test('serializes saves and rejects edits based on an obsolete revision', async t => {
  const home = await sandbox(t);
  const store = createSettingsStore({ home });
  const [first, second] = await Promise.allSettled([
    store.update('claude', { revision: 0, provider: manual }),
    store.update('codex', { revision: 0, provider: manual }),
  ]);
  assert.equal(first.status, 'fulfilled');
  assert.equal(second.status, 'rejected');
  assert.equal(second.reason.status, 409);
  assert.deepEqual(Object.keys((await store.read()).providers), ['claude']);
});

test('keeps a malformed file intact and isolates demo writes', async t => {
  const home = await sandbox(t);
  const file = join(home, 'settings.json');
  await writeFile(file, 'synthetic corrupt file');
  const store = createSettingsStore({ home });
  await assert.rejects(store.update('claude', { revision: 0, provider: manual }), { status: 500 });
  const demo = createSettingsStore({ demo: true, home });
  await demo.update('claude', { revision: 0, provider: manual });
  assert.equal((await demo.read()).providers.claude.plan, manual.plan);
  assert.equal(await readFile(file, 'utf8'), 'synthetic corrupt file');
});

test('stores optional costs, credit expiry and dashboard preferences alongside old settings', async t => {
  const home = await sandbox(t);
  const store = createSettingsStore({ home });
  await store.update('codex', { revision: 0, provider: manual });
  await store.updatePreferences({ revision: 1, preferences: { language: 'pt-BR', refreshSeconds: 60 } });
  await store.update('claude', { revision: 2, provider: { monthlyCost: 0, currency: 'BRL',
    session: { ...manual.session, resetExpiresAt: now } } });
  const data = await createSettingsStore({ home }).read();
  assert.deepEqual(data.providers.codex, manual);
  assert.deepEqual(data.preferences, { language: 'pt-BR', refreshSeconds: 60 });
  assert.equal(data.providers.claude.monthlyCost, 0);
  assert.equal(data.providers.claude.currency, 'BRL');
  assert.equal(data.providers.claude.session.resetExpiresAt, now);
  assert.throws(() => validateProvider({ monthlyCost: 42 }), /both/);
  assert.throws(() => validateProvider({ monthlyCost: 42, currency: 'ZZZ' }), /currency/);
  assert.throws(() => store.updatePreferences({ revision: 3, preferences: { language: 'en', refreshSeconds: 1 } }), /interval/);
});

test('refuses an oversized settings document without replacing it', async t => {
  const home = await sandbox(t);
  const file = join(home, 'settings.json');
  const large = ' '.repeat(66_000) + '{"version":1,"revision":0,"providers":{}}';
  await writeFile(file, large);
  const store = createSettingsStore({ home });
  await assert.rejects(store.read(), { status: 500 });
  await assert.rejects(store.update('claude', { revision: 0, provider: manual }), { status: 500 });
  assert.equal(await readFile(file, 'utf8'), large);
});

test('serializes a settings revision across separate store instances', async t => {
  const home = await sandbox(t);
  const first = createSettingsStore({ home });
  const second = createSettingsStore({ home });
  const results = await Promise.allSettled([
    first.update('codex', { revision: 0, provider: { plan: 'Synthetic First' } }),
    second.update('claude', { revision: 0, provider: { plan: 'Synthetic Second' } }),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
  const settings = await first.read();
  assert.equal(settings.revision, 1);
  assert.equal(Object.keys(settings.providers).length, 1);
  await second.update('hermes', { revision: settings.revision, provider: { plan: 'Synthetic Retry' } });
  assert.deepEqual(await readdir(home), ['settings.json']);
  const heldLock = join(home, '.settings.lock');
  await writeFile(heldLock, '');
  await assert.rejects(first.update('codex', { revision: 2, provider: manual }), { status: 409 });
  assert.equal((await first.read()).revision, 2);
  assert.equal(await readFile(heldLock, 'utf8'), '');
});
