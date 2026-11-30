import { createHash } from 'node:crypto';
import { posix, win32 } from 'node:path';

export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const digest = value => createHash('sha256').update(value).digest('hex');
export const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

export function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function modelName(value) {
  return typeof value === 'string' && /^(?:claude|anthropic\.claude|gpt|codex|o[134])[-.\w:]{0,88}$/i.test(value) ? value : null;
}

export function projectFrom(path) {
  if (typeof path !== 'string' || path.length > 4096) return null;
  const windows = /^(?:[A-Za-z]:[\\/]|\\\\)/.test(path);
  const syntax = windows ? win32 : posix;
  if (!syntax.isAbsolute(path)) return null;
  const normalized = syntax.normalize(path).replace(/[\\/]+$/, '');
  if (!normalized) return null;
  const id = digest('project:' + (windows ? normalized.toLowerCase() : normalized));
  return { id, label: 'Project ' + id.slice(0, 8) };
}

export function sumUsage(records) {
  return Object.fromEntries(['total', 'input', 'output', 'cached', 'reasoning'].map(key => {
    const values = records.map(record => record[key]).filter(value => value != null);
    return [key, values.length ? values.reduce((sum, value) => sum + value, 0) : null];
  }));
}
