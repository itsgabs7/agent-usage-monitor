import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { codex } from './adapters/codex.js';
import { claude } from './adapters/claude.js';
import { hermes } from './adapters/hermes.js';
import { integrationInfo } from './diagnostics.js';
import { createJsonlCache } from './adapters/jsonl-cache.js';

const agents = [
  { id: 'codex', name: 'Codex CLI', commands: ['codex'], adapter: codex },
  { id: 'claude', name: 'Claude Code', commands: ['claude'], adapter: claude },
  { id: 'antigravity', name: 'Antigravity', commands: ['antigravity', 'agy'] },
  { id: 'hermes', name: 'Hermes Agent', commands: ['hermes'], adapter: hermes },
];

async function onPath(commands, searchPath) {
  const windows = process.platform === 'win32';
  const extensions = windows ? ['.exe', '.cmd', '.bat', '.com', '.ps1'] : [''];
  for (const directory of searchPath.split(delimiter).filter(Boolean)) {
    for (const command of commands) {
      for (const extension of extensions) {
        const target = join(directory.replace(/^"|"$/g, ''), command + extension);
        try {
          if (!(await stat(target)).isFile()) continue;
          await access(target, windows ? constants.F_OK : constants.X_OK);
          return true;
        } catch {
          // No usable command at this path.
        }
      }
    }
  }
  return false;
}

export function createCollector(options = {}) {
  const codexCache = createJsonlCache();
  const claudeCache = createJsonlCache();
  const hermesCache = new Map();
  return () => collectDashboard({ ...options, codexCache, claudeCache, hermesCache });
}

export async function collectDashboard({ searchPath = process.env.PATH ?? '', agentIds, ...adapterOptions } = {}) {
  const selected = agentIds ? agents.filter(agent => agentIds.includes(agent.id)) : agents;
  const results = await Promise.all(selected.map(async ({ id, name, commands, adapter }) => {
    const [detected, data] = await Promise.all([
      onPath(commands, searchPath),
      adapter?.collect(adapterOptions).catch(() => ({
        sessions: [], diagnostics: { sourceFound: false, files: 0, skipped: 1 }, issue: 'read_error',
      })),
    ]);
    const sessions = data?.sessions ?? [];
    const withTotals = sessions.filter(session => session.usage?.total != null).length;
    return {
      agent: { id, name, detected, integrated: !!adapter, sessions: sessions.length, withTotals,
        diagnostics: data?.diagnostics ?? null, integration: integrationInfo(id, data) },
      sessions,
      quotas: data?.quotas,
    };
  }));
  const sessions = results.flatMap(result => result.sessions).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const codexMeasured = new Set(sessions.filter(session => session.agent === 'codex' && session.usage?.total != null).map(session => session.id));
  let possibleOverlap = 0;
  const view = sessions.map(({ linkedCodexId, ...session }) => {
    if (session.usage?.total == null || !codexMeasured.has(linkedCodexId)) return session;
    possibleOverlap++;
    return { ...session, possibleOverlap: true };
  });
  return {
    mode: 'local',
    scannedAt: new Date().toISOString(),
    agents: results.map(result => result.agent),
    sessions: view,
    ...(possibleOverlap && { possibleOverlap }),
    quotas: Object.fromEntries(results.filter(result => result.quotas).map(result => [result.agent.id, result.quotas])),
  };
}
