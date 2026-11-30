const sources = {
  codex: 'Codex rollout JSONL',
  claude: 'Claude Code project JSONL',
  antigravity: 'Documented CLI status line',
  hermes: 'Hermes state.db (read-only SQLite)',
};

export function integrationInfo(id, data, demo = false) {
  const sessions = data?.sessions ?? [];
  const diagnostics = data?.diagnostics;
  const totals = sessions.filter(row => row.usage?.total != null).length;
  const state = data?.issue ?? (!data ? 'unsupported' : !diagnostics.sourceFound
    ? diagnostics.skipped ? 'read_error' : 'missing'
    : !sessions.length ? diagnostics.skipped ? 'read_error' : 'empty'
    : !totals ? 'no_usage' : diagnostics.skipped || totals < sessions.length ? 'partial' : 'ready');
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
