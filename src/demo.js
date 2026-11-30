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
    return { id: 'demo-' + String(index + 1).padStart(4, '0'), agent: 'codex', startedAt, usageAt: usage ? startedAt : null, usage };
  }).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return {
    mode: 'demo',
    scannedAt: now.toISOString(),
    sessions,
    agents: [
      { id: 'codex', name: 'Codex CLI', detected: null, integrated: true, sessions: sessions.length, withTotals: sessions.length - 1, diagnostics: { sourceFound: true, files: sessions.length, skipped: 0 } },
      ...[['claude', 'Claude Code'], ['antigravity', 'Antigravity'], ['hermes', 'Hermes Agent']].map(([id, name]) =>
        ({ id, name, detected: null, integrated: false, sessions: 0, withTotals: 0, diagnostics: null })),
    ],
  };
}
