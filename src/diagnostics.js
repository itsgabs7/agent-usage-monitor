const sources = {
  codex: 'Codex rollout JSONL',
  claude: 'Claude Code project JSONL',
  antigravity: 'Documented CLI status line',
  hermes: 'Hermes state.db (read-only SQLite)',
};

function stateFor(data, sessions, totals) {
  if (!data) return 'unsupported';
  if (data.issue) return data.issue;
  if (!data.diagnostics.sourceFound) return data.diagnostics.skipped ? 'read_error' : 'missing';
  if (!sessions.length) return data.diagnostics.skipped ? 'read_error' : 'empty';
  if (!totals) return 'no_usage';
  return data.diagnostics.skipped || totals < sessions.length ? 'partial' : 'ready';
}

export function integrationInfo(id, data, demo = false) {
  const sessions = data?.sessions ?? [];
  const totals = sessions.filter(row => row.usage?.total != null).length;
  const state = stateFor(data, sessions, totals);
  let lastDataAt = null;
  for (const row of sessions) {
    for (const date of [row.startedAt, row.usageAt]) {
      if (date && (lastDataAt === null || date > lastDataAt)) lastDataAt = date;
    }
  }
  for (const observation of Object.values(data?.quotas ?? {})) {
    if (observation.observedAt && (lastDataAt === null || observation.observedAt > lastDataAt)) lastDataAt = observation.observedAt;
  }
  return { source: demo && data ? 'Synthetic demo' : sources[id], state, lastDataAt, origin: demo && data ? 'synthetic' : lastDataAt ? 'real' : 'unavailable' };
}
