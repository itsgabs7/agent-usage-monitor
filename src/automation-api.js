import { compareUsage, selectUsage, summarize } from '../public/usage.js';
import { providerQuotas, recommendations } from './recommendation.js';
import { SettingsError } from './settings.js';
import { alertDefaults, evaluateAlerts } from './alerts.js';

export const automationRoutes = new Set(['/api/agents', '/api/usage', '/api/projects', '/api/quotas', '/api/recommendation', '/api/alerts', '/api/compact']);

export function filters(query, agents) {
  const names = ['agent', 'model', 'project', 'days', 'since', 'until'];
  const seen = new Set();
  for (const [key, value] of query) {
    if (!names.includes(key) || seen.has(key) || !value.trim() || value.length > 100) {
      throw new SettingsError('Invalid usage filter.');
    }
    seen.add(key);
  }
  const values = Object.fromEntries(query);
  if (values.agent && !agents.some(agent => agent.id === values.agent)) throw new SettingsError('Unknown agent.');
  if (values.days && (!/^[1-9]\d{0,2}$/.test(values.days) || Number(values.days) > 365 || values.since || values.until)) {
    throw new SettingsError('Use days from 1 to 365 or an explicit UTC date range.');
  }
  for (const day of [values.since, values.until]) {
    if (!day) continue;
    const ms = Date.parse(day);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== day) {
      throw new SettingsError('Dates must use YYYY-MM-DD.');
    }
  }
  if (values.since && values.until && values.since > values.until) throw new SettingsError('The date range is reversed.');
  return values;
}

export async function automationPayload(path, params, data, settings) {
  const { mode, scannedAt, sessions, agents } = data;
  const meta = { mode, scannedAt };
  if (path === '/api/agents') return { ...meta, agents };
  if (path === '/api/projects') {
    return { ...meta, projects: compareUsage(sessions, 'project').filter(project => project.id !== null) };
  }
  if (path === '/api/usage') {
    const selected = selectUsage(sessions, scannedAt, filters(params, agents));
    return {
      ...meta, summary: summarize(selected),
      comparisons: Object.fromEntries(['agent', 'model', 'project'].map(dimension => [dimension, compareUsage(selected, dimension)])),
      sessions: selected,
      possibleOverlap: selected.filter(session => session.possibleOverlap).length,
    };
  }
  const configuration = await settings.read();
  const quotas = providerQuotas(agents, data.quotas, configuration);
  if (path === '/api/compact' || path === '/api/alerts') {
    const options = configuration.preferences?.alerts ?? alertDefaults;
    const delivery = { nativeEnabled: mode !== 'demo' && options.nativeEnabled, alerts: evaluateAlerts(agents, quotas, options, Date.parse(scannedAt)) };
    return path === '/api/alerts' ? { ...meta, ...delivery } : { ...meta, agents, quotas, ...delivery };
  }
  return path === '/api/quotas' ? { ...meta, quotas } : { ...meta, recommendations: recommendations(agents, quotas, Date.parse(scannedAt)) };
}
