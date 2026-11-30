import { lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { count, digest, projectFrom, sumUsage, uuid } from './metadata.js';

const baseColumns = ['id', 'started_at', 'ended_at', 'last_activity_at', 'cwd',
  'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'reasoning_tokens', 'api_call_count'];
const modelColumns = ['session_id', 'model', 'last_seen', 'input_tokens', 'output_tokens',
  'cache_read_tokens', 'cache_write_tokens', 'reasoning_tokens', 'api_call_count'];

function columns(db, name) {
  if (!db.prepare("SELECT 1 FROM pragma_table_list(?) WHERE schema = 'main' AND type = 'table'").get(name)) return new Set();
  return new Set(db.prepare('SELECT name FROM pragma_table_info(?)').all(name).map(column => column.name));
}

function query(db, table, available, allowed) {
  const names = allowed.filter(name => available.has(name));
  if (table === 'sessions' && available.has('model_config')) {
    names.push("CASE WHEN length(model_config) <= 65536 AND json_valid(model_config) THEN json_extract(model_config, '$.codex_thread_id') END AS codex_thread_id");
  }
  return db.prepare('SELECT ' + names.join(', ') + ' FROM main.' + table).iterate();
}

function instant(seconds) {
  return Number.isFinite(seconds) && seconds > 0 && seconds < 253402300800
    ? new Date(seconds * 1000).toISOString() : null;
}

function usage(row) {
  const base = count(row.input_tokens);
  const output = count(row.output_tokens);
  const cached = count(row.cache_read_tokens);
  const written = count(row.cache_write_tokens);
  const reasoning = count(row.reasoning_tokens);
  if (!(row.api_call_count > 0) && ![base, output, cached, written, reasoning].some(value => value > 0)) return null;
  const input = base === null ? null : count(base + (cached ?? 0) + (written ?? 0));
  return { input, output, total: input === null || output === null ? null : count(input + output), cached, reasoning };
}

function safeModel(value) {
  return typeof value === 'string' && value !== 'unknown' && !/(?:sk-|gh[pousr]_)/i.test(value)
    && /^[\w.-]+(?:\/[\w.:-]+)?(?::[\w.-]+)?$/.test(value) && value.length <= 96 ? value : null;
}

function modelReadings(db) {
  const available = columns(db, 'session_model_usage');
  const groups = new Map();
  if (!['session_id', 'model', 'input_tokens', 'output_tokens'].every(name => available.has(name))) return groups;
  for (const row of query(db, 'session_model_usage', available, modelColumns)) {
    const model = safeModel(row.model);
    const measured = usage(row);
    if (!model || !measured) continue;
    if (!groups.has(row.session_id)) groups.set(row.session_id, { models: new Map(), lastSeen: null });
    const group = groups.get(row.session_id);
    if (!group.models.has(model)) group.models.set(model, []);
    group.models.get(model).push(measured);
    const last = instant(row.last_seen);
    if (last && (group.lastSeen === null || last > group.lastSeen)) group.lastSeen = last;
  }
  return groups;
}

export const hermes = {
  id: 'hermes',
  async collect({ hermesHome = process.env.HERMES_HOME || (process.platform === 'win32' && process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'hermes') : join(homedir(), '.hermes')), hermesCache = new Map() } = {}) {
    const file = join(hermesHome, 'state.db');
    const diagnostics = { sourceFound: false, files: 0, skipped: 0 };
    const sessions = [];
    const result = issue => ({ sessions, diagnostics, issue });
    let key;
    try {
      const info = await lstat(file);
      if (!info.isFile()) return result('path_not_regular');
      const wal = await lstat(file + '-wal').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      key = [info, wal].map(item => item && [item.ino, item.size, item.mtimeMs, item.ctimeMs].join(':')).join('|');
      diagnostics.sourceFound = true;
      diagnostics.files = 1;
    } catch (error) {
      hermesCache.delete(file);
      return result(error.code === 'ENOENT' ? null : 'read_error');
    }
    const cached = hermesCache.get(file);
    if (cached?.key === key) return cached.result;
    hermesCache.delete(file);
    // Keep earlier Node 22 versions compatible with the app, without opening the database.
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 13) || (major === 23 && minor < 6)) return result('runtime_unavailable');
    let DatabaseSync;
    try {
      ({ DatabaseSync } = await import('node:sqlite'));
    } catch {
      return result('runtime_unavailable');
    }
    let db;
    try {
      db = new DatabaseSync(file, { readOnly: true, allowExtension: false });
      db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF; BEGIN');
      const available = columns(db, 'sessions');
      if (!['id', 'started_at', 'input_tokens', 'output_tokens'].every(name => available.has(name))) {
        return result('schema_incompatible');
      }
      const models = modelReadings(db);
      for (const row of query(db, 'sessions', available, baseColumns)) {
        const startedAt = instant(row.started_at);
        if (typeof row.id !== 'string' || row.id.length > 512 || !startedAt) {
          diagnostics.skipped++;
          continue;
        }
        const measured = usage(row);
        const group = models.get(row.id);
        sessions.push({
          id: digest('hermes:' + row.id),
          agent: 'hermes',
          startedAt,
          usageAt: measured ? group?.lastSeen ?? instant(row.last_activity_at) ?? instant(row.ended_at) : null,
          project: projectFrom(row.cwd),
          usage: measured,
          modelUsage: group ? Array.from(group.models, ([model, rows]) => ({ model, usage: sumUsage(rows) })) : [],
          ...(typeof row.codex_thread_id === 'string' && uuid.test(row.codex_thread_id)
            && { linkedCodexId: digest(row.codex_thread_id.toLowerCase()) }),
        });
      }
      const measured = result(null);
      hermesCache.set(file, { key, result: measured });
      return measured;
    } catch {
      sessions.length = 0;
      return result('read_error');
    } finally {
      db?.close();
    }
  },
};
