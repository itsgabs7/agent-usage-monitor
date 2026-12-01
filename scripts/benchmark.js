import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { platform, release } from 'node:os';
import { demoDashboard } from '../src/demo.js';

const script = fileURLToPath(import.meta.url);
const sizes = [1_000, 10_000, 20_000, 100_000];
const [flag, argument, count, variant] = process.argv.slice(2);

function syntheticData(size) {
  const data = demoDashboard(new Date('2026-12-01T12:00:00Z'));
  const samples = data.sessions;
  data.sessions = Array.from({ length: size }, (_, index) => {
    const sample = samples[index % samples.length];
    const startedAt = new Date(Date.parse(data.scannedAt) - index * 60_000).toISOString();
    const key = index % 24;
    return { ...sample, id: 'synthetic-session-' + String(index).padStart(10, '0'),
      startedAt, usageAt: sample.usage ? startedAt : null, project: { id: 'synthetic-' + key, label: 'Synthetic Project ' + key } };
  });
  for (const agent of data.agents) {
    const matching = data.sessions.filter(row => row.agent === agent.id);
    agent.sessions = matching.length;
    agent.withTotals = matching.filter(row => row.usage?.total != null).length;
  }
  return data;
}

async function measure(size, kind, baseline) {
  const source = kind === 'paged dashboard' ? new URL('../src/server.js', import.meta.url)
    : pathToFileURL(resolve(baseline, 'src/server.js'));
  const { createMonitorServer } = await import(source);
  const data = syntheticData(size);
  const server = createMonitorServer({ collect: () => data });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  let peakHeap;
  let peakRss;
  const sample = () => {
    const { heapUsed, rss } = process.memoryUsage();
    peakHeap = Math.max(peakHeap, heapUsed);
    peakRss = Math.max(peakRss, rss);
  };
  server.on('request', (_req, response) => response.on('finish', sample));
  const get = async (path, parse = false) => {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(30_000) });
    assert.equal(response.status, 200, path);
    if (parse) {
      const body = await response.text();
      sample();
      return { value: JSON.parse(body), bytes: Buffer.byteLength(body) };
    }
    let bytes = 0;
    for await (const chunk of response.body) bytes += chunk.length;
    sample();
    return { bytes };
  };
  const trials = [];
  try {
    for (let index = 0; index < 6; index++) {
      global.gc();
      const before = process.memoryUsage();
      peakHeap = before.heapUsed;
      peakRss = before.rss;
      const start = performance.now();
      let bytes;
      if (kind === 'paged dashboard') {
        const overview = await get('/api/overview', true);
        const page = await get('/api/sessions?limit=8&snapshot=' + overview.value.snapshot);
        assert.equal(overview.value.summary.sessions, size);
        bytes = overview.bytes + page.bytes;
      } else {
        bytes = (await get(kind === 'legacy dashboard' ? '/api/dashboard' : '/api/usage')).bytes;
      }
      if (index > 0) trials.push({ ms: performance.now() - start, bytes,
        heapDelta: peakHeap - before.heapUsed, rssDelta: peakRss - before.rss });
    }
    const median = name => trials.map(item => item[name]).sort((a, b) => a - b)[2];
    return { size, kind, bytes: median('bytes'), ms: Number(median('ms').toFixed(2)),
      heapMiB: Number((median('heapDelta') / 2 ** 20).toFixed(2)), rssMiB: Number((median('rssDelta') / 2 ** 20).toFixed(2)) };
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

if (flag === '--case') {
  console.log(JSON.stringify(await measure(Number(count), variant, argument)));
} else {
  if (flag !== '--baseline' || !argument || !global.gc) {
    console.error('Usage: npm run benchmark -- --baseline /path/to/extracted-v0.4.1');
    process.exitCode = 2;
  } else {
    const manifest = JSON.parse(await readFile(resolve(argument, 'package.json'), 'utf8'));
    assert.equal(manifest.version, '0.4.1', 'Use the extracted v0.4.1 release as the baseline.');
    console.log(JSON.stringify({ node: process.versions.node, os: platform(), release: release(),
      memory: 'median per-trial increase in sampled combined client/server heap and RSS, above post-GC baseline' }));
    const cases = ['legacy dashboard', 'legacy usage', 'paged dashboard'];
    for (const size of sizes) {
      for (const kind of cases) {
        const result = spawnSync(process.execPath, ['--expose-gc', script, '--case', argument, String(size), kind], { encoding: 'utf8' });
        if (result.error) throw result.error;
        if (result.status !== 0) throw new Error(result.stderr || 'Benchmark worker failed');
        console.log(result.stdout.trim());
      }
    }
  }
}
