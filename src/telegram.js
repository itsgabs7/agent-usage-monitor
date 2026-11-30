import { lstat, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const commands = new Map([
  ['status', '/api/agents'], ['usage', '/api/usage'], ['quotas', '/api/quotas'], ['projects', '/api/projects'],
]);

export async function telegramConfig(home = process.env.AUM_CONFIG_HOME || join(homedir(), '.agent-usage-monitor')) {
  const file = join(home, 'telegram.local.json');
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 4096 || (process.platform !== 'win32'
    && ((stat.mode & 0o077) !== 0 || stat.uid !== process.getuid()))) throw new Error('Telegram config requires a private file.');
  const data = JSON.parse(await readFile(file, 'utf8'));
  const token = data?.token;
  if (typeof token !== 'string' || !/^\d{5,20}:[A-Za-z0-9_-]{20,100}$/.test(token)
    || !Array.isArray(data.userIds) || !data.userIds.length || data.userIds.length > 16
    || !data.userIds.every(id => /^[1-9]\d{0,15}$/.test(String(id)) && Number.isSafeInteger(Number(id)))
    || (data.pushAlerts != null && typeof data.pushAlerts !== 'boolean')) throw new Error('Invalid Telegram configuration.');
  return { token, users: new Set(data.userIds.map(String)), pushAlerts: data.pushAlerts === true };
}

export function telegramClient(token, request = fetch) {
  async function invoke(method, body) {
    const response = await request('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw new Error('Telegram request failed.');
    const data = await response.json();
    if (data.ok !== true) throw new Error('Telegram rejected the request.');
    return data.result;
  }
  return {
    poll: (offset, timeout) => invoke('getUpdates', { offset, timeout, limit: 25, allowed_updates: ['message'] }),
    send: (chatId, text) => invoke('sendMessage', { chat_id: Number(chatId), text: text.slice(0, 3900), protect_content: true }),
  };
}

function number(value) {
  return value == null ? 'Unavailable' : new Intl.NumberFormat('en').format(value);
}

function responseText(command, data) {
  if (data.mode !== 'local') return 'Select the local monitor before using this bot.';
  if (command === 'status') return ['Agent status', ...data.agents.map(agent =>
    agent.name + ' · ' + (agent.integration?.state ?? 'unavailable') + ' · Last record: ' + (agent.integration?.lastDataAt ?? 'Unavailable'))].join('\n');
  if (command === 'usage') {
    return ['Recorded usage', data.summary.sessions + ' sessions · ' + number(data.summary.tokens) + ' tokens',
      data.summary.withTotals + ' sessions with totals', ...(data.possibleOverlap ? ['Some Hermes and Codex records may overlap.'] : []),
      ...data.comparisons.agent.map(row => row.id + ': ' + number(row.tokens))].join('\n');
  }
  if (command === 'projects') return ['Project usage', ...data.projects.slice(0, 12).map(project =>
    project.label + ': ' + number(project.tokens)), ...(data.projects.length ? [] : ['No project records found.'])].join('\n');
  return ['Provider quotas', ...data.quotas.flatMap(item => [item.agent, ...['session', 'weekly'].map(name => {
    const quota = item[name];
    if (!quota) return name + ': Unavailable';
    const remaining = quota.remaining == null ? 'Unavailable' : number(quota.remaining) + ' ' + quota.unit;
    return name + ': ' + remaining + ' · ' + quota.origin + ' · Reset ' + (quota.resetsAt ?? 'unavailable');
  })])].join('\n');
}

export function alertText(alert) {
  if (alert.kind === 'low') return alert.agent + ' quota low · ' + number(alert.remaining) + '% remaining · Recorded reset ' + alert.at;
  if (alert.kind === 'renewal') return alert.agent + ' quota scheduled to reset at ' + alert.at;
  if (alert.kind === 'credits') return alert.agent + ' reset credits expire at ' + alert.at + ' · ' + number(alert.credits) + ' · ' + alert.origin;
  return alert.agent + ' usage records may be stale · Last record ' + alert.at;
}

export function createTelegramBot({ config, client, readLocal }) {
  const sent = new Map();

  async function process(updates, offset = 0) {
    for (const update of updates) {
      if (!Number.isSafeInteger(update.update_id) || update.update_id < offset) continue;
      offset = update.update_id + 1;
      const message = update.message;
      const sender = String(message?.from?.id);
      if (message?.chat?.type !== 'private' || message.from?.is_bot || String(message.chat.id) !== sender || !config.users.has(sender)) continue;
      const command = /^\/([a-z]+)(?:@[a-z_0-9]+)?$/i.exec(String(message.text ?? '').trim())?.[1].toLowerCase();
      if (!commands.has(command)) continue;
      let reply;
      try {
        reply = responseText(command, await readLocal(commands.get(command)));
      } catch {
        reply = 'Local usage data is temporarily unavailable.';
      }
      try {
        await client.send(sender, reply);
      } catch {
        // A blocked chat or failed response must not prevent other commands.
      }
    }
    return offset;
  }

  async function deliverAlerts(now = Date.now()) {
    if (!config.pushAlerts) return;
    for (const [key, expires] of sent) if (expires <= now) sent.delete(key);
    const data = await readLocal('/api/alerts');
    if (data.mode !== 'local') return;
    for (const alert of data.alerts) {
      for (const user of config.users) {
        const key = user + ':' + alert.id;
        if (sent.has(key)) continue;
        try {
          await client.send(user, alertText(alert));
          sent.set(key, now + 30 * 86_400_000);
        } catch {
          // Retry later without emitting Telegram identifiers or credentials.
        }
      }
    }
  }

  return { process, deliverAlerts };
}
