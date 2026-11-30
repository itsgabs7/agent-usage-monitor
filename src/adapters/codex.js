import { lstat, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createJsonlCache } from './jsonl-cache.js';
import { count, digest, modelName, projectFrom, timestamp, uuid } from './metadata.js';

const counters = {
  total: 'total_tokens',
  input: 'input_tokens',
  output: 'output_tokens',
  cached: 'cached_input_tokens',
  reasoning: 'reasoning_output_tokens',
};

function usageFrom(value) {
  if (!value || typeof value !== 'object') return null;
  const usage = Object.fromEntries(Object.entries(counters).map(([key, field]) => [key, count(value[field])]));
  return Object.values(usage).some(count => count !== null) ? usage : null;
}

function observeLimits(snapshot, observedAt, quotas) {
  if (!observedAt || !snapshot || (snapshot.limit_id != null && snapshot.limit_id !== 'codex')) return;
  for (const window of [snapshot.primary, snapshot.secondary]) {
    const name = window?.window_minutes === 300 ? 'session' : window?.window_minutes === 10080 ? 'weekly' : null;
    if (!name || (quotas[name]?.observedAt ?? '') >= observedAt) continue;
    const percentage = window.used_percent;
    const validPercent = Number.isFinite(percentage) && percentage >= 0 && percentage <= 100;
    const seconds = count(window.resets_at);
    const resetsAt = seconds && seconds < 253402300800 ? new Date(seconds * 1000).toISOString() : null;
    if (!validPercent && !resetsAt) continue;
    quotas[name] = {
      origin: 'real', observedAt, unit: 'percent', allowance: null,
      remaining: validPercent ? Number((100 - percentage).toFixed(8)) : null, resetsAt, resetCredits: null,
    };
  }
}

function newSession() {
  return { id: null, startedAt: null, usageAt: null, usage: null, skipped: 0, project: null,
    models: new Set(), observations: {}, usageBeforeModel: false };
}

function consume(state, line) {
  // Skip decoding unrelated records and retain only allowlisted metadata.
  if (!/"type"\s*:\s*"(session_meta|token_count|turn_context)"/.test(line)) return;
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    state.skipped++;
    return;
  }
  if (event?.type === 'session_meta' && !state.id) {
    const payload = event.payload;
    const candidate = payload?.id;
    const date = timestamp(payload?.timestamp) ?? timestamp(event.timestamp);
    if (typeof candidate === 'string' && uuid.test(candidate) && date) {
      state.id = candidate.toLowerCase();
      state.startedAt = date;
      state.project = projectFrom(payload?.cwd);
    }
  }
  if (event?.type === 'turn_context') {
    state.models.add(modelName(event.payload?.model));
    state.project ??= projectFrom(event.payload?.cwd);
  }
  if (event?.type === 'event_msg' && event.payload?.type === 'token_count') {
    const observedAt = timestamp(event.timestamp);
    observeLimits(event.payload.rate_limits, observedAt, state.observations);
    const snapshot = usageFrom(event.payload.info?.total_token_usage);
    if (snapshot) {
      if (state.models.size === 0 && Object.values(snapshot).some(value => value > 0)) state.usageBeforeModel = true;
      state.usage = snapshot;
      state.usageAt = observedAt;
    }
  }
}

function finish(state, oversized) {
  const { id, startedAt, usageAt, usage, project, models, usageBeforeModel, observations } = state;
  const skipped = state.skipped + oversized;
  if (!id) return { skipped: skipped + 1 };
  const model = !usageBeforeModel && models.size === 1 ? [...models][0] : null;
  return {
    skipped, observations,
    session: { id: digest(id), agent: 'codex', startedAt, usageAt, usage, project,
      modelUsage: model && usage ? [{ model, usage }] : [] },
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
  async collect({ codexHome = process.env.CODEX_HOME || join(homedir(), '.codex'), codexCache = createJsonlCache() } = {}) {
    const diagnostics = { sourceFound: false, files: 0, skipped: 0 };
    const sessions = new Map();
    const quotas = {};
    const paths = new Set();
    for (const folder of ['sessions', 'archived_sessions']) {
      for await (const file of rollouts(join(codexHome, folder), diagnostics)) {
        diagnostics.files++;
        paths.add(file);
        try {
          const result = await codexCache.read(file, newSession, consume, finish);
          diagnostics.skipped += result.skipped;
          if (!result.session) continue;
          for (const [name, observation] of Object.entries(result.observations)) {
            if ((quotas[name]?.observedAt ?? '') < observation.observedAt) quotas[name] = observation;
          }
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
    codexCache.retain(paths);
    return { sessions: [...sessions.values()], diagnostics, quotas };
  },
};
