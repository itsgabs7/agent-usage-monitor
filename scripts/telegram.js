import { setTimeout as wait } from 'node:timers/promises';
import { createTelegramBot, telegramClient, telegramConfig } from '../src/telegram.js';

async function main() {
  const config = await telegramConfig();
  if (process.argv.includes('--check')) {
    console.log('Telegram configuration is valid. No network request was made.');
    return;
  }
  const port = Number(process.env.PORT ?? 4177);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port.');
  const base = 'http://127.0.0.1:' + port;
  async function readLocal(path) {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (!response.ok) throw new Error('Local API unavailable.');
    return response.json();
  }
  const health = await readLocal('/api/health');
  if (health.app !== 'agent-usage-monitor' || health.mode !== 'local') throw new Error('Start the local monitor first.');
  const client = telegramClient(config.token);
  const bot = createTelegramBot({ config, client, readLocal });
  // Do not answer old commands left over from a previous run.
  const pending = await client.poll(-1, 0);
  let offset = pending.reduce((latest, item) => Math.max(latest, item.update_id + 1), 0);
  let nextAlertCheck = 0;
  console.log('Telegram sidecar running for authorized private chats. Press Ctrl+C to stop.');
  while (true) {
    try {
      offset = await bot.process(await client.poll(offset, 15), offset);
      if (Date.now() >= nextAlertCheck) {
        nextAlertCheck = Date.now() + 60_000;
        await bot.deliverAlerts();
      }
    } catch {
      console.error('A Telegram or local API request failed. Retrying in 15 seconds.');
      await wait(15_000);
    }
  }
}

try {
  await main();
} catch {
  console.error('Could not start Telegram. Check the private config file, bot access, and local monitor.');
  process.exitCode = 1;
}
