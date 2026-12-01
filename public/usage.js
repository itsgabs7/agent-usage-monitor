function* matchingUsage(sessions, scannedAt, { agent, model, days, project, since, until } = {}) {
  const cutoff = new Date(scannedAt);
  if (days) cutoff.setUTCDate(cutoff.getUTCDate() - Number(days) + 1);
  const from = days ? cutoff.toISOString().slice(0, 10) : since;
  const through = days ? scannedAt.slice(0, 10) : until;
  for (const row of sessions) {
    const start = row.startedAt.slice(0, 10);
    if ((agent && row.agent !== agent) || (project && row.project?.id !== project)
      || (from && start < from) || (through && start > through)) continue;
    if (!model) {
      yield row;
      continue;
    }
    const entry = row.modelUsage?.find(item => item.model === model);
    if (entry) yield { ...row, usage: entry.usage, modelUsage: [entry] };
  }
}

export function selectUsage(sessions, scannedAt, filters) {
  return [...matchingUsage(sessions, scannedAt, filters)];
}

export function paginateUsage(sessions, scannedAt, filters, offset, limit) {
  if (!Object.keys(filters).length) return { total: sessions.length, sessions: sessions.slice(offset, offset + limit) };
  const page = [];
  let total = 0;
  for (const row of matchingUsage(sessions, scannedAt, filters)) {
    if (total >= offset && page.length < limit) page.push(row);
    total++;
  }
  return { total, sessions: page };
}

export function summarize(sessions) {
  const summary = { sessions: 0, withTotals: 0, tokens: null };
  for (const session of sessions) recordUsage(summary, session.usage);
  return summary;
}

function recordUsage(summary, usage) {
  summary.sessions++;
  if (usage?.total == null) return;
  summary.withTotals++;
  summary.tokens = (summary.tokens ?? 0) + usage.total;
}

export function compareUsage(sessions, dimension) {
  const groups = new Map();
  for (const row of sessions) {
    const entries = dimension === 'model' && row.modelUsage?.length
      ? row.modelUsage.map(({ model, usage }) => ({ id: model, label: model, usage }))
      : [{
        id: dimension === 'agent' ? row.agent : dimension === 'project' ? row.project?.id ?? null : null,
        label: dimension === 'project' ? row.project?.label ?? null : null,
        usage: row.usage,
      }];
    for (const entry of entries) {
      if (!groups.has(entry.id)) groups.set(entry.id, { id: entry.id, label: entry.label, sessions: 0, withTotals: 0, tokens: null });
      recordUsage(groups.get(entry.id), entry.usage);
    }
  }
  return [...groups.values()].sort((a, b) => (b.tokens ?? -1) - (a.tokens ?? -1) || (a.id ?? '').localeCompare(b.id ?? ''));
}
