import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createCollector } from './monitor.js';
import { demoDashboard } from './demo.js';
import { createSettingsStore, providers, SettingsError } from './settings.js';
import { automationPayload, automationRoutes } from './automation-api.js';
import { createDashboardApi } from './dashboard-api.js';
import packageInfo from '../package.json' with { type: 'json' };

const host = '127.0.0.1';
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/dashboard.js', ['dashboard.js', 'text/javascript; charset=utf-8']],
  ['/settings', ['settings.html', 'text/html; charset=utf-8']],
  ['/settings.js', ['settings.js', 'text/javascript; charset=utf-8']],
  ['/providers.js', ['providers.js', 'text/javascript; charset=utf-8']],
  ['/usage.js', ['usage.js', 'text/javascript; charset=utf-8']],
  ['/i18n.js', ['i18n.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
]);

async function settingsBody(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new SettingsError('Use application/json.', 415);
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 16_384) throw new SettingsError('Settings request is too large.', 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new SettingsError('Invalid settings JSON.');
  }
}

export function createMonitorServer({ demo = false, collect = createCollector(), settingsHome } = {}) {
  const settings = createSettingsStore({ demo, home: settingsHome });
  let pending;
  const scan = () => {
    pending ??= Promise.resolve().then(() => demo ? demoDashboard() : collect()).finally(() => { pending = undefined; });
    return pending;
  };
  const dashboard = createDashboardApi(scan);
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
    const json = value => send(200, JSON.stringify(value), 'application/json; charset=utf-8');

    const port = server.address()?.port;
    const hosts = port === 80 ? [host, 'localhost', host + ':80', 'localhost:80'] : [host + ':' + port, 'localhost:' + port];
    const requestHost = request.headers.host;
    const origin = request.headers.origin;
    if (!hosts.includes(requestHost)
      || (origin && origin !== 'http://' + requestHost)
      || ['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) {
      return send(403, 'Access is restricted to the local dashboard.');
    }

    const separator = request.url.indexOf('?');
    const path = separator < 0 ? request.url : request.url.slice(0, separator);
    const settingsId = providers.find(id => path === '/api/settings/' + id);
    const preferencesPath = path === '/api/settings/preferences';
    const updateSettings = request.method === 'PUT' && (settingsId || preferencesPath);
    if (request.method !== 'GET' && !updateSettings) {
      response.setHeader('Allow', settingsId || preferencesPath ? 'PUT' : 'GET');
      return send(405, 'Method not allowed.');
    }

    try {
      if (updateSettings) {
        const body = await settingsBody(request);
        return json(await (preferencesPath ? settings.updatePreferences(body) : settings.update(settingsId, body)));
      }
      if (path === '/api/settings') {
        const data = await settings.read();
        return json({ ...data, mode: demo ? 'demo' : 'local' });
      }
      if (path === '/api/dashboard') {
        return json(await scan());
      }
      if (path === '/api/health') return json({ app: 'agent-usage-monitor', status: 'ok', version: packageInfo.version, mode: demo ? 'demo' : 'local' });
      if (path === '/api/overview' || path === '/api/sessions') {
        const query = new URLSearchParams(separator < 0 ? '' : request.url.slice(separator + 1));
        return json(await dashboard(path, query));
      }
      if (automationRoutes.has(path)) {
        const query = new URLSearchParams(separator < 0 ? '' : request.url.slice(separator + 1));
        return json(await automationPayload(path, query, await scan(), settings));
      }
      const asset = assets.get(path);
      if (!asset) return send(404, 'Not found.');
      const [name, type] = asset;
      return send(200, await readFile(new URL('../public/' + name, import.meta.url)), type);
    } catch (error) {
      if (error instanceof SettingsError) {
        request.resume();
        return send(error.status, error.message);
      }
      return send(500, 'Unable to load data. Try refreshing.');
    }
  });
  return server;
}

export function startMonitor(args = process.argv.slice(2)) {
  const port = Number(process.env.PORT ?? 4177);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('PORT must be an integer between 1 and 65535.');
    process.exitCode = 1;
  } else {
    const server = createMonitorServer({ demo: args.includes('--demo') });
    server.on('error', error => {
      console.error('Could not start the local server: ' + error.code);
      process.exitCode = 1;
    });
    server.listen(port, host, () => console.log('Agent Usage Monitor: http://' + host + ':' + port));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startMonitor();
