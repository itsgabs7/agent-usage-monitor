import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, parse } from 'node:path';
import { createInterface } from 'node:readline';
import { count, digest, modelName, projectFrom, sumUsage, timestamp, uuid } from './metadata.js';

function responseUsage(source) {
  const base = count(source.input_tokens);
  const output = count(source.output_tokens);
  const cached = count(source.cache_read_input_tokens);
  const written = count(source.cache_creation_input_tokens);
  const input = base === null || (source.cache_read_input_tokens != null && cached === null)
    || (source.cache_creation_input_tokens != null && written === null) ? null : base + (cached ?? 0) + (written ?? 0);
  const total = input === null || output === null ? null : count(input + output);
  return { input: count(input), output, total, cached, reasoning: null };
}

async function readTranscript(file, id, diagnostics) {
  let startedAt = null;
  let usageAt = null;
  let project = null;
  const responses = new Map();
  const stream = createReadStream(file, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!/"type"\s*:\s*"(assistant|user)"/.test(line)) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        diagnostics.skipped++;
        continue;
      }
      if (!row || !['user', 'assistant'].includes(row.type) || row.isSidechain
        || typeof row.sessionId !== 'string' || row.sessionId.toLowerCase() !== id) continue;
      const time = timestamp(row.timestamp);
      if (!time) continue;
      if (!startedAt || time < startedAt) startedAt = time;
      project ??= projectFrom(row.cwd);
      if (row.type !== 'assistant') continue;
      const message = row.message;
      if (message?.model === '<synthetic>' || typeof message?.id !== 'string'
        || !/^msg_[A-Za-z0-9_-]{1,160}$/.test(message.id) || !message.usage) continue;
      const usage = responseUsage(message.usage);
      if (!Object.values(usage).some(value => value !== null)) continue;
      const key = message.id;
      const previous = responses.get(key);
      // Streamed content blocks can repeat a response ID. Retain one cumulative response.
      if (!previous || time >= previous.time) {
        const merged = Object.fromEntries(Object.entries(usage).map(([field, value]) =>
          [field, value ?? previous?.usage[field] ?? null]));
        responses.set(key, { time, model: modelName(message.model) ?? previous?.model ?? null, usage: merged });
      }
      if (!usageAt || time > usageAt) usageAt = time;
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  if (!startedAt) return null;
  const groups = new Map();
  for (const { model, usage } of responses.values()) {
    if (!groups.has(model)) groups.set(model, []);
    groups.get(model).push(usage);
  }
  const modelUsage = Array.from(groups, ([model, records]) => ({ model, usage: sumUsage(records) }));
  return {
    id: digest('claude:' + id),
    agent: 'claude',
    startedAt,
    usageAt,
    project,
    modelUsage,
    usage: modelUsage.length ? sumUsage(modelUsage.map(entry => entry.usage)) : null,
  };
}

export const claude = {
  id: 'claude',
  async collect({ claudeHome = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude') } = {}) {
    const root = join(claudeHome, 'projects');
    const diagnostics = { sourceFound: false, files: 0, skipped: 0 };
    const sessions = new Map();
    let folders;
    try {
      if (!(await lstat(root)).isDirectory()) return { sessions: [], diagnostics };
      folders = await readdir(root, { withFileTypes: true });
      diagnostics.sourceFound = true;
    } catch (error) {
      if (error.code !== 'ENOENT') diagnostics.skipped++;
      return { sessions: [], diagnostics };
    }
    for (const folder of folders.filter(entry => entry.isDirectory())) {
      const directory = join(root, folder.name);
      let files;
      try {
        files = await readdir(directory, { withFileTypes: true });
      } catch {
        diagnostics.skipped++;
        continue;
      }
      for (const file of files) {
        const { name, ext } = parse(file.name);
        if (!file.isFile() || ext !== '.jsonl' || !uuid.test(name)) continue;
        const id = name.toLowerCase();
        diagnostics.files++;
        try {
          const session = await readTranscript(join(directory, file.name), id, diagnostics);
          if (!session) {
            diagnostics.skipped++;
            continue;
          }
          const previous = sessions.get(id);
          if (!previous || (session.usageAt ?? '') > (previous.usageAt ?? '')) sessions.set(id, session);
        } catch (error) {
          if (typeof error.code !== 'string' || !/^E[A-Z0-9]+$/.test(error.code)) throw error;
          diagnostics.skipped++;
        }
      }
    }
    return { sessions: [...sessions.values()], diagnostics };
  },
};
