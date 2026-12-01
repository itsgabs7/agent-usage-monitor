import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('../scripts/antigravity-statusline.js', import.meta.url));
const run = (input, mode = '--inspect') => spawnSync(process.execPath, [script, mode], { input, encoding: 'utf8' });

test('the isolated Antigravity prototype accepts only the documented weekly quota fields', () => {
  const input = JSON.stringify({
    product: 'antigravity', email: 'SYNTHETIC_PRIVATE', transcript_path: 'SYNTHETIC_PRIVATE',
    quota: { 'gemini-weekly': { remaining_fraction: 0, reset_time: '2026-12-02T08:00:00Z' },
      SYNTHETIC_PRIVATE: { remaining_fraction: 1 } },
  });
  const result = run(input);
  assert.equal(result.status, 0);
  assert.doesNotMatch(result.stdout + result.stderr, /SYNTHETIC_PRIVATE/);
  assert.deepEqual(JSON.parse(result.stdout).quota, { id: 'gemini-weekly', remainingFraction: 0, resetsAt: '2026-12-02T08:00:00.000Z' });
  assert.equal(run(input, '--status-line').stdout.trim(), 'AUM prototype | Weekly quota fields observed');
});

test('ignores disabled and unsupported data and rejects invalid or oversized input', () => {
  for (const [bucket, state] of [
    [{ remaining_fraction: 0.5, disabled: true }, 'disabled'],
    [{ remaining_fraction: 1.1, remaining_amount: 10, reset_time: '2026-02-30T00:00:00Z' }, 'unavailable'],
  ]) {
    const parsed = JSON.parse(run(JSON.stringify({ product: 'antigravity', quota: { 'gemini-weekly': bucket } })).stdout);
    assert.equal(parsed.state, state);
    assert.equal(parsed.quota, null);
  }
  for (const input of ['{SYNTHETIC_PRIVATE', JSON.stringify({ product: 'other' }), 'x'.repeat(65_537)]) {
    const result = run(input);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout + result.stderr, /SYNTHETIC_PRIVATE/);
  }
});
