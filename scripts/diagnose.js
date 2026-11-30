import { collectDashboard } from '../src/monitor.js';
import { providers } from '../src/settings.js';
import packageInfo from '../package.json' with { type: 'json' };

const args = process.argv.slice(2);
const requested = args[1];
if (args.length && (args.length !== 2 || args[0] !== '--agent' || !providers.includes(requested))) {
  console.error('Usage: npm run diagnose -- [--agent codex|claude|hermes|antigravity]');
  process.exitCode = 2;
} else {
  const data = await collectDashboard({ agentIds: requested ? [requested] : undefined });
  const sources = data.agents.map(agent => ({
    id: agent.id, commandDetected: agent.detected, source: agent.integration.source, state: agent.integration.state,
    hasDatedRecord: Boolean(agent.integration.lastDataAt), filesFound: agent.diagnostics?.files ?? null,
    readIssues: agent.diagnostics?.skipped ?? null, sessions: agent.sessions, withTokenTotals: agent.withTotals,
  }));
  console.log(JSON.stringify({
    version: packageInfo.version, platform: process.platform, nodeVersion: process.versions.node, sources,
    ...(!requested && { possibleCodexHermesOverlap: data.possibleOverlap ?? 0 }),
  }, null, 2));
}
