import { createReadStream } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const counters = {
  total: 'total_tokens',
  input: 'input_tokens',
  output: 'output_tokens',
  cached: 'cached_input_tokens',
  reasoning: 'reasoning_output_tokens',
};

function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function usageFrom(value) {
  if (!value || typeof value !== 'object') return null;
  const usage = Object.fromEntries(Object.entries(counters).map(([key, field]) => {
    const count = value[field];
    return [key, Number.isSafeInteger(count) && count >= 0 ? count : null];
  }));
  return Object.values(usage).some(count => count !== null) ? usage : null;
}

async function readSession(file) {
  let id;
  let startedAt;
  let usageAt = null;
  let usage = null;
  let skipped = 0;
  const stream = createReadStream(file, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      // Skip decoding unrelated records and retain only allowlisted metadata.
      if (!/"type"\s*:\s*"(session_meta|token_count)"/.test(line)) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        skipped++;
        continue;
      }
      if (event?.type === 'session_meta' && !id) {
        const payload = event.payload;
        const candidate = payload?.id;
        const date = timestamp(payload?.timestamp) ?? timestamp(event.timestamp);
        if (typeof candidate === 'string' && uuid.test(candidate) && date) {
          id = candidate.toLowerCase();
          startedAt = date;
        }
      }
      if (event?.type === 'event_msg' && event.payload?.type === 'token_count') {
        const snapshot = usageFrom(event.payload.info?.total_token_usage);
        if (snapshot) {
          usage = snapshot;
          usageAt = timestamp(event.timestamp);
        }
      }
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  if (!id) return { skipped: skipped + 1 };
  return {
    skipped,
    session: {
      id: createHash('sha256').update(id).digest('hex'),
      agent: 'codex',
      startedAt,
      usageAt,
      usage,
    },
  };
}

async function* rollouts(directory, diagnostics, root = true) {
  let entries;
  try {
    const stats = await lstat(directory);
    if (!stats.isDirectory() || stats.isSymbolicLink()) return;
    entries = await readdir(directory, { withFileTypes: true });
    if (root) diagnostics.sourceFound = true;
  } catch (error) {
    if (!root || error.code !== 'ENOENT') diagnostics.skipped++;
    return;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* rollouts(path, diagnostics, false);
    } else if (entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name)) {
      yield path;
    }
  }
}

export const codex = {
  id: 'codex',
  async collect({ codexHome = process.env.CODEX_HOME || join(homedir(), '.codex') } = {}) {
    const diagnostics = { sourceFound: false, files: 0, skipped: 0 };
    const sessions = new Map();
    for (const folder of ['sessions', 'archived_sessions']) {
      for await (const file of rollouts(join(codexHome, folder), diagnostics)) {
        diagnostics.files++;
        try {
          const result = await readSession(file);
          diagnostics.skipped += result.skipped;
          if (!result.session) continue;
          const session = result.session;
          const existing = sessions.get(session.id);
          if (!existing || (session.usage && (!existing.usage || (session.usageAt ?? '') > (existing.usageAt ?? '')))) {
            sessions.set(session.id, session);
          }
        } catch (error) {
          if (typeof error.code !== 'string' || !/^E[A-Z0-9]+$/.test(error.code)) throw error;
          diagnostics.skipped++;
        }
      }
    }
    return { sessions: [...sessions.values()], diagnostics };
  },
};
