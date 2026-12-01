import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';

const socket = createServer().listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));

const cli = spawn(process.execPath, ['src/server.js', '--demo'], { env: { ...process.env, PORT: String(port) } });
const timeout = AbortSignal.timeout(10_000);
try {
  const [notice] = await Promise.race([
    once(cli.stdout, 'data', { signal: timeout }),
    once(cli.stderr, 'data', { signal: timeout }),
    once(cli, 'exit', { signal: timeout }),
  ]);
  assert.match(String(notice), /Agent Usage Monitor/);
  const base = 'http://127.0.0.1:' + port;
  for (const path of ['/', '/settings', '/api/dashboard', '/api/settings', '/api/agents',
    '/api/usage', '/api/overview', '/api/sessions', '/api/quotas', '/api/projects', '/api/recommendation', '/api/health', '/api/alerts', '/api/compact']) {
    assert.equal((await fetch(base + path, { signal: timeout })).status, 200, path);
  }
  console.log('Synthetic CLI and loopback HTTP smoke checks passed.');
} finally {
  if (cli.exitCode === null) {
    const exited = once(cli, 'exit');
    cli.kill();
    await exited;
  }
}
