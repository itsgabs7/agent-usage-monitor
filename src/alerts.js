export const alertDefaults = {
  nativeEnabled: false, lowPercent: 15, quotaLeadMinutes: 60, creditLeadDays: 7, staleHours: 24,
};

export function evaluateAlerts(agents, quotas, options = alertDefaults, now = Date.now()) {
  const limits = { ...alertDefaults, ...options };
  const due = (at, duration) => {
    const distance = Date.parse(at) - now;
    return distance > 0 && distance <= duration;
  };
  const alerts = [];
  for (const agent of agents) {
    const quota = quotas.find(item => item.agent === agent.id);
    const last = agent.integration?.lastDataAt;
    if (limits.staleHours > 0 && agent.integrated && last && now - Date.parse(last) > limits.staleHours * 3_600_000) {
      alerts.push({ id: agent.id + ':stale:' + last, agent: agent.id, kind: 'stale', at: last, origin: 'real' });
    }
    for (const window of ['session', 'weekly']) {
      const value = quota?.[window];
      if (!value) continue;
      if (value.resetCredits > 0 && due(value.resetExpiresAt, limits.creditLeadDays * 86_400_000)) {
        alerts.push({ id: agent.id + ':credits:' + window + ':' + value.resetExpiresAt,
          agent: agent.id, kind: 'credits', window, at: value.resetExpiresAt, origin: value.origin, credits: value.resetCredits });
      }
      const age = now - Date.parse(value.observedAt);
      const confirmed = value.origin === 'real' && age >= 0 && age <= (window === 'session' ? 3_600_000 : 86_400_000)
        && due(value.resetsAt, 7 * 86_400_000);
      if (!confirmed) continue;
      if (limits.lowPercent > 0 && value.unit === 'percent' && value.remaining != null && value.remaining <= limits.lowPercent) {
        alerts.push({ id: agent.id + ':low:' + window + ':' + value.resetsAt,
          agent: agent.id, kind: 'low', window, at: value.resetsAt, origin: 'real', remaining: value.remaining });
      }
      if (due(value.resetsAt, limits.quotaLeadMinutes * 60_000)) {
        alerts.push({ id: agent.id + ':renewal:' + window + ':' + value.resetsAt,
          agent: agent.id, kind: 'renewal', window, at: value.resetsAt, origin: 'real' });
      }
    }
  }
  return alerts;
}
