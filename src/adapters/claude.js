import { lstat, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, parse } from 'node:path';
import { createJsonlCache } from './jsonl-cache.js';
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

const usageFields = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];

function consume(state, line) {
  if (!/"type"\s*:\s*"(assistant|user)"/.test(line)) return;
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    state.skipped++;
    return;
  }
  if (!row || !['user', 'assistant'].includes(row.type) || row.isSidechain
    || typeof row.sessionId !== 'string' || row.sessionId.toLowerCase() !== state.id) return;
  const time = timestamp(row.timestamp);
  if (!time) return;
  if (!state.startedAt || time < state.startedAt) state.startedAt = time;
  state.project ??= projectFrom(row.cwd);
  if (row.type !== 'assistant') return;
  const message = row.message;
  if (message?.model === '<synthetic>' || typeof message?.id !== 'string'
    || !/^msg_[A-Za-z0-9_-]{1,160}$/.test(message.id) || !message.usage) return;
  if (!usageFields.some(field => count(message.usage[field]) !== null)) return;
  const key = digest(message.id);
  const previous = state.responses.get(key);
  // Streamed content blocks can repeat a response ID. Retain one cumulative response.
  const counters = Object.fromEntries(usageFields.map(field => {
    const values = [count(message.usage[field]), previous?.counters[field]].filter(value => value != null);
    return [field, values.length ? Math.max(...values) : null];
  }));
  const model = modelName(message.model);
  state.responses.set(key, { counters, model: !previous || time >= previous.time ? model ?? previous?.model ?? null : previous.model ?? model,
    time: previous && previous.time > time ? previous.time : time });
  if (!state.usageAt || time > state.usageAt) state.usageAt = time;
}

function finish(state, oversized) {
  const { id, startedAt, usageAt, project, responses } = state;
  const skipped = state.skipped + oversized;
  if (!startedAt) return { skipped: skipped + 1 };
  const groups = new Map();
  for (const { model, counters } of responses.values()) {
    if (!groups.has(model)) groups.set(model, []);
    groups.get(model).push(responseUsage(counters));
  }
  const modelUsage = Array.from(groups, ([model, records]) => ({ model, usage: sumUsage(records) }));
  return { skipped, session: {
    id: digest('claude:' + id),
    agent: 'claude',
    startedAt,
    usageAt,
    project,
    modelUsage,
    usage: modelUsage.length ? sumUsage(modelUsage.map(entry => entry.usage)) : null,
  } };
}

export const claude = {
  id: 'claude',
  async collect({ claudeHome = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), claudeCache = createJsonlCache() } = {}) {
    const root = join(claudeHome, 'projects');
    const diagnostics = { sourceFound: false, files: 0, skipped: 0 };
    const sessions = new Map();
    const paths = new Set();
    let folders;
    try {
      if (!(await lstat(root)).isDirectory()) {
        claudeCache.retain(paths);
        return { sessions: [], diagnostics };
      }
      folders = await readdir(root, { withFileTypes: true });
      diagnostics.sourceFound = true;
    } catch (error) {
      if (error.code !== 'ENOENT') diagnostics.skipped++;
      claudeCache.retain(paths);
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
          const path = join(directory, file.name);
          paths.add(path);
          const { session, skipped } = await claudeCache.read(path,
            () => ({ id, startedAt: null, usageAt: null, project: null, responses: new Map(), skipped: 0 }), consume, finish);
          diagnostics.skipped += skipped;
          if (!session) continue;
          const previous = sessions.get(id);
          if (!previous || (session.usageAt ?? '') > (previous.usageAt ?? '')) sessions.set(id, session);
        } catch (error) {
          if (typeof error.code !== 'string' || !/^E[A-Z0-9]+$/.test(error.code)) throw error;
          diagnostics.skipped++;
        }
      }
    }
    claudeCache.retain(paths);
    return { sessions: [...sessions.values()], diagnostics };
  },
};
