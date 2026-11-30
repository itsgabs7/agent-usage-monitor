import { integrationInfo } from './diagnostics.js';

export function demoDashboard(now = new Date()) {
  // Entirely synthetic. Demo mode does not inspect local files or commands.
  const samples = [
    [0, 92000], [0, 42600], [1, 147000], [2, 39000], [3, 72000],
    [4, 102000], [5, null], [5, 66000], [6, 55000], [7, 118000],
    [8, 48000], [9, 86000], [10, 25000], [11, 74000], [13, 52000],
  ];
  const sessions = samples.map(([daysAgo, total], index) => {
    const date = new Date(now);
    date.setUTCDate(date.getUTCDate() - daysAgo);
    date.setUTCHours(18 - index % 7, 15, 0, 0);
    if (daysAgo === 0) date.setTime(now.getTime() - (index + 1) * 1000);
    const startedAt = date.toISOString();
    const input = total === null ? null : Math.round(total * 0.85);
    const usage = total === null ? null : {
      total, input, output: total - input, cached: Math.round(input * 0.4), reasoning: null,
    };
    const agent = index % 3 === 1 ? 'claude' : index % 4 === 3 ? 'hermes' : 'codex';
    const model = { codex: 'gpt-demo-model', claude: 'claude-demo-model', hermes: 'hermes-demo-model' }[agent];
    const project = index % 4 < 2 ? { id: 'demo-workbench', label: 'Demo Workbench' } : { id: 'demo-sandbox', label: 'Demo Sandbox' };
    return {
      id: 'demo-' + String(index + 1).padStart(4, '0'), agent, startedAt, usageAt: usage ? startedAt : null, usage,
      project, modelUsage: [{ model, usage }],
    };
  }).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const scannedAt = now.toISOString();
  const quota = (remaining, hours) => ({
    origin: 'real', observedAt: scannedAt, remaining,
    resetsAt: new Date(now.getTime() + hours * 3_600_000).toISOString(), unit: 'percent', allowance: null, resetCredits: null,
  });
  return {
    mode: 'demo',
    scannedAt,
    sessions,
    quotas: { codex: { session: quota(63, 3), weekly: quota(81, 58) } },
    agents: [
      ...[['codex', 'Codex CLI'], ['claude', 'Claude Code'], ['hermes', 'Hermes Agent']].map(([id, name]) => {
        const rows = sessions.filter(session => session.agent === id);
        const diagnostics = { sourceFound: true, files: rows.length, skipped: 0 };
        return { id, name, detected: null, integrated: true, sessions: rows.length,
          withTotals: rows.filter(session => session.usage?.total != null).length,
          diagnostics, integration: integrationInfo(id, { sessions: rows, diagnostics }, true) };
      }),
      { id: 'antigravity', name: 'Antigravity', detected: null, integrated: false, sessions: 0,
        withTotals: 0, diagnostics: null, integration: integrationInfo('antigravity') },
    ],
  };
}

export function demoSettings() {
  const upcoming = new Date(Date.now() + 3 * 86_400_000).toISOString();
  return {
    version: 1,
    revision: 0,
    providers: {
      claude: {
        plan: 'Demo Plan', cycle: 'monthly', renewsAt: upcoming, monthlyCost: 20, currency: 'USD',
        session: { origin: 'manual', unit: 'percent', allowance: 100, remaining: 58, resetsAt: null, resetCredits: 2, resetExpiresAt: upcoming },
        weekly: { origin: 'estimated', unit: 'percent', allowance: 100, remaining: 75, resetsAt: null, resetCredits: null },
      },
    },
  };
}
