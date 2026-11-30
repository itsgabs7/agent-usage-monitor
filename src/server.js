import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { collectDashboard } from './monitor.js';
import { demoDashboard } from './demo.js';

const host = '127.0.0.1';
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/dashboard.js', ['dashboard.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
]);

export function createMonitorServer({ demo = false, collect = collectDashboard } = {}) {
  let pending;
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const send = (status, content, type = 'text/plain; charset=utf-8') => {
      response.writeHead(status, { 'Content-Type': type });
      response.end(content);
    };

    const port = server.address()?.port;
    const hosts = port === 80 ? [host, 'localhost', host + ':80', 'localhost:80'] : [host + ':' + port, 'localhost:' + port];
    const requestHost = request.headers.host;
    const origin = request.headers.origin;
    if (!hosts.includes(requestHost)
      || (origin && origin !== 'http://' + requestHost)
      || ['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) {
      return send(403, 'Access is restricted to the local dashboard.');
    }

    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return send(405, 'Method not allowed.');
    }

    try {
      if (request.url === '/api/dashboard') {
        pending ??= Promise.resolve().then(() => demo ? demoDashboard() : collect()).finally(() => { pending = undefined; });
        return send(200, JSON.stringify(await pending), 'application/json; charset=utf-8');
      }
      const asset = assets.get(request.url);
      if (!asset) return send(404, 'Not found.');
      const [name, type] = asset;
      return send(200, await readFile(new URL('../public/' + name, import.meta.url)), type);
    } catch {
      return send(500, 'Unable to load data. Try refreshing.');
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4177);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('PORT must be an integer between 1 and 65535.');
    process.exitCode = 1;
  } else {
    const server = createMonitorServer({ demo: process.argv.includes('--demo') });
    server.on('error', error => {
      console.error('Could not start the local server: ' + error.code);
      process.exitCode = 1;
    });
    server.listen(port, host, () => console.log('Agent Usage Monitor: http://' + host + ':' + port));
  }
}
