import { randomUUID } from 'node:crypto';
import { compareUsage, paginateUsage, selectUsage, summarize } from '../public/usage.js';
import { filters } from './automation-api.js';
import { SettingsError } from './settings.js';

function numberParam(value, fallback, max) {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(value) || Number(value) > max) throw new SettingsError('Invalid page or limit.');
  return Number(value);
}

function trend(sessions, scannedAt) {
  const days = new Map();
  const day = new Date(scannedAt);
  day.setUTCDate(day.getUTCDate() - 13);
  for (let index = 0; index < 14; index++) {
    const date = day.toISOString().slice(0, 10);
    days.set(date, { date, total: null, known: 0, missing: 0 });
    day.setUTCDate(day.getUTCDate() + 1);
  }
  for (const session of sessions) {
    const bucket = days.get(session.startedAt.slice(0, 10));
    if (!bucket) continue;
    if (session.usage?.total == null) bucket.missing++;
    else {
      bucket.total = (bucket.total ?? 0) + session.usage.total;
      bucket.known++;
    }
  }
  return [...days.values()];
}

function filterOptions(sessions, agent) {
  const models = new Set();
  const projects = new Map();
  for (const session of sessions) {
    if (agent && session.agent !== agent) continue;
    if (session.project) projects.set(session.project.id, session.project.label);
    for (const entry of session.modelUsage ?? []) {
      if (entry.model) models.add(entry.model);
    }
  }
  return { models: [...models].sort(), projects: [...projects].sort((a, b) => a[1].localeCompare(b[1])) };
}

export function createDashboardApi(scan) {
  let latest;
  let previous;
  let pending;
  function refresh() {
    pending ??= scan().then(data => {
      previous = latest;
      latest = { id: randomUUID(), data };
      return latest;
    }).finally(() => { pending = undefined; });
    return pending;
  }

  return async (path, query) => {
    const overview = path === '/api/overview';
    const reserved = new Set(overview ? ['snapshot', 'group'] : ['snapshot', 'page', 'limit']);
    const options = Object.create(null);
    const selection = new URLSearchParams();
    for (const [key, value] of query) {
      if (!reserved.has(key)) selection.append(key, value);
      else {
        if (key in options || !value) throw new SettingsError('Invalid dashboard parameter.');
        options[key] = value;
      }
    }
    const group = options.group ?? 'agent';
    if (!['agent', 'model', 'project'].includes(group)) throw new SettingsError('Unknown comparison dimension.');
    const page = numberParam(options.page, 1, Number.MAX_SAFE_INTEGER);
    const limit = numberParam(options.limit, 8, 100);
    const id = options.snapshot;
    const snapshot = id === undefined ? await refresh() : [latest, previous].find(item => item?.id === id);
    if (!snapshot) throw new SettingsError('Snapshot expired. Refresh overview and retry.', 409);
    const { mode, scannedAt, sessions, agents, quotas, possibleOverlap } = snapshot.data;
    const criteria = filters(selection, agents);
    const meta = { mode, scannedAt, snapshot: snapshot.id };
    if (overview) {
      const selected = selection.size ? selectUsage(sessions, scannedAt, criteria) : sessions;
      return { ...meta, agents, quotas, possibleOverlap, totalSessions: sessions.length,
        summary: summarize(selected), trend: trend(selected, scannedAt),
        group, comparison: compareUsage(selected, group), filters: filterOptions(sessions, criteria.agent) };
    }
    const offset = Math.min((page - 1) * limit, sessions.length);
    return { ...meta, page, limit, ...paginateUsage(sessions, scannedAt, criteria, offset, limit) };
  };
}
