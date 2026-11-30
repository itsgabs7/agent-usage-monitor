const hour = 3_600_000;
const week = 168 * hour;
const windows = ['session', 'weekly'];

export function providerQuotas(agents, recorded, settings) {
  return agents.map(agent => {
    const configuration = settings.providers[agent.id];
    const limits = recorded?.[agent.id];
    const window = name => configuration?.[name] ?? limits?.[name] ?? null;
    return {
      agent: agent.id, subscription: configuration ? {
        plan: configuration.plan, cycle: configuration.cycle, renewsAt: configuration.renewsAt,
        monthlyCost: configuration.monthlyCost ?? null, currency: configuration.currency ?? null,
      } : null,
      session: window('session'), weekly: window('weekly'),
    };
  });
}

export function recommendations(agents, quotas, now = Date.now()) {
  const output = [];
  const soon = (date, horizon) => {
    const remaining = Date.parse(date) - now;
    return remaining > 0 && remaining <= horizon;
  };
  const add = (agent, code, priority, basis, context = {}) => {
    output.push({ agent, code, priority, basis, ...context });
  };

  for (const quota of quotas) {
    const agent = agents.find(item => item.id === quota.agent);
    const availability = agent.integration?.state;
    if (agent.integrated && ((agent.detected && ['missing', 'no_usage'].includes(availability))
      || ['read_error', 'schema_incompatible', 'runtime_unavailable', 'path_not_regular'].includes(availability))) {
      add(agent.id, 'check_source', 'attention', 'diagnostic');
    }

    const renewal = quota.subscription?.renewsAt;
    if (soon(renewal, week)) add(agent.id, 'review_renewal', 'info', 'manual', { at: renewal });
    for (const window of windows) {
      const value = quota[window];
      if (!value) continue;
      if (value.resetCredits > 0 && soon(value.resetExpiresAt, week)) {
        add(agent.id, 'credits_expiring', 'attention', value.origin,
          { window, at: value.resetExpiresAt, credits: value.resetCredits });
      }
      const age = now - Date.parse(value.observedAt);
      const fresh = value.origin === 'real' && age >= 0 && age <= (window === 'session' ? hour : 24 * hour)
        && soon(value.resetsAt, week);
      if (!fresh || value.unit !== 'percent' || value.remaining == null) continue;
      if (value.remaining <= 15 && agent.detected === true && ['ready', 'partial'].includes(availability)) {
        add(agent.id, 'low_quota', 'attention', 'real', { window, at: value.resetsAt, remaining: value.remaining });
      }
      if (window === 'weekly' && value.remaining >= 80 && soon(renewal, week)
        && soon(value.resetsAt, 48 * hour) && agent.detected === true && availability === 'ready') {
        add(agent.id, 'review_headroom', 'info', 'real', { window, at: value.resetsAt, remaining: value.remaining });
      }
    }
  }
  return output.sort((a, b) => Number(b.priority === 'attention') - Number(a.priority === 'attention'));
}
