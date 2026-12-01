import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { count, timestamp } from './adapters/metadata.js';
import { demoSettings } from './demo.js';
import { readLocalJson } from './local-json.js';

export const providers = ['codex', 'claude', 'antigravity', 'hermes'];
const units = ['percent', 'tokens', 'requests', 'credits'];
const cycles = ['monthly', 'annual', 'usage-based', 'other'];
const currencies = new Set(Intl.supportedValuesOf('currency'));

export class SettingsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function object(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !keys.includes(key))) throw new SettingsError('Unexpected settings fields.');
}

function optional(value, valid, message) {
  if (value == null) return null;
  if (!valid(value)) throw new SettingsError(message);
  return value;
}

function date(value) {
  if (value == null) return null;
  const iso = timestamp(value);
  if (!iso || iso !== value) throw new SettingsError('Provide a valid timestamp in UTC.');
  return iso;
}

function windowSettings(value) {
  if (value == null) return null;
  object(value, ['unit', 'origin', 'allowance', 'remaining', 'resetsAt', 'resetCredits', 'resetExpiresAt']);
  if (!['manual', 'estimated'].includes(value.origin) || !units.includes(value.unit)) {
    throw new SettingsError('Choose a supported quota unit and source.');
  }
  const validAmount = amount => Number.isFinite(amount) && amount >= 0
    && amount <= (value.unit === 'percent' ? 100 : Number.MAX_SAFE_INTEGER)
    && (!['tokens', 'requests'].includes(value.unit) || Number.isInteger(amount));
  const allowance = optional(value.allowance, validAmount, 'Invalid quota allowance for the selected unit.');
  const remaining = optional(value.remaining, validAmount, 'Invalid remaining quota for the selected unit.');
  const resetCredits = optional(value.resetCredits, amount => count(amount) !== null, 'Reset credits must be a nonnegative whole number.');
  const resetsAt = date(value.resetsAt);
  const resetExpiresAt = date(value.resetExpiresAt);
  if (allowance != null && remaining != null && remaining > allowance) {
    throw new SettingsError('Remaining quota must not exceed its allowance.');
  }
  if ([allowance, remaining, resetsAt, resetCredits, resetExpiresAt].every(field => field === null)) return null;
  return { unit: value.unit, origin: value.origin, allowance, remaining, resetsAt, resetCredits,
    ...(resetExpiresAt && { resetExpiresAt }) };
}

export function validateProvider(value) {
  object(value, ['plan', 'cycle', 'renewsAt', 'session', 'weekly', 'monthlyCost', 'currency']);
  const plan = optional(value.plan, text => typeof text === 'string' && text.length <= 64
    && /^[\p{L}\p{N}][\p{L}\p{N} .+()_-]*$/u.test(text), 'Enter a plan name of at most 64 characters.');
  const cycle = optional(value.cycle, item => cycles.includes(item), 'Choose a supported billing cycle.');
  const monthlyCost = optional(value.monthlyCost, amount => Number.isFinite(amount) && amount >= 0 && amount <= 1e9,
    'Enter a nonnegative monthly cost.');
  const currency = optional(value.currency, code => currencies.has(code), 'Use a supported three-letter currency code.');
  if ((monthlyCost === null) !== (currency === null)) throw new SettingsError('Enter both monthly cost and currency.');
  return { plan, cycle, renewsAt: date(value.renewsAt), session: windowSettings(value.session), weekly: windowSettings(value.weekly),
    ...(monthlyCost !== null && { monthlyCost, currency }) };
}

const initial = () => ({ version: 1, revision: 0, providers: {} });

function validatePreferences(value) {
  object(value, ['language', 'refreshSeconds', 'alerts']);
  if (!['en', 'pt-BR'].includes(value.language) || ![0, 30, 60, 300].includes(value.refreshSeconds)) {
    throw new SettingsError('Choose a supported language and refresh interval.');
  }
  if (value.alerts == null) return { language: value.language, refreshSeconds: value.refreshSeconds };
  const { alerts } = value;
  object(alerts, ['nativeEnabled', 'lowPercent', 'quotaLeadMinutes', 'creditLeadDays', 'staleHours']);
  if (typeof alerts.nativeEnabled !== 'boolean' || ![0, 5, 10, 15, 25].includes(alerts.lowPercent)
    || ![0, 15, 30, 60, 120].includes(alerts.quotaLeadMinutes) || ![0, 1, 3, 7, 14].includes(alerts.creditLeadDays)
    || ![0, 6, 24, 48, 168].includes(alerts.staleHours)) throw new SettingsError('Choose supported alert thresholds.');
  return { language: value.language, refreshSeconds: value.refreshSeconds, alerts };
}

function validateStored(value) {
  object(value, ['version', 'revision', 'providers', 'preferences']);
  if (value.version !== 1 || count(value.revision) === null) throw new SettingsError('Unsupported settings format.');
  object(value.providers, providers);
  return {
    version: 1,
    revision: value.revision,
    providers: Object.fromEntries(Object.entries(value.providers).map(([id, data]) => [id, validateProvider(data)])),
    ...(value.preferences && { preferences: validatePreferences(value.preferences) }),
  };
}

export function createSettingsStore({
  home = process.env.AUM_CONFIG_HOME || join(homedir(), '.agent-usage-monitor'),
  demo = false,
} = {}) {
  const file = join(home, 'settings.json');
  const lockFile = join(home, '.settings.lock');
  let memory = demo ? demoSettings() : null;
  let queue = Promise.resolve();

  async function read() {
    if (demo) return memory;
    try {
      return validateStored(await readLocalJson(file, { maxBytes: 64 * 1024 }));
    } catch (error) {
      if (error.code === 'ENOENT') return initial();
      throw new SettingsError('Settings could not be read. Check the local settings file.', 500);
    }
  }

  function save(revision, change) {
    if (count(revision) === null) throw new SettingsError('Invalid settings revision or provider.');
    async function nextState() {
      const previous = await read();
      if (previous.revision !== revision) {
        throw new SettingsError('Settings changed in another tab. Reload before saving again.', 409);
      }
      return { ...previous, ...change(previous), revision: previous.revision + 1 };
    }
    const operation = queue.then(async () => {
      if (demo) {
        memory = await nextState();
        return memory;
      }
      await mkdir(home, { recursive: true, mode: 0o700 });
      let lock;
      try {
        lock = await open(lockFile, 'wx', 0o600);
      } catch (error) {
        if (error.code === 'EEXIST') {
          throw new SettingsError('Settings are locked by another monitor. Wait and retry.', 409);
        }
        throw error;
      }
      const temp = join(home, '.' + randomUUID() + '.tmp');
      try {
        const next = await nextState();
        await writeFile(temp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
        await rename(temp, file);
        return next;
      } finally {
        try {
          await rm(temp, { force: true });
        } finally {
          await lock.close();
          await rm(lockFile, { force: true });
        }
      }
    });
    queue = operation.catch(() => {});
    return operation;
  }

  function update(id, request) {
    object(request, ['revision', 'provider']);
    if (!providers.includes(id)) throw new SettingsError('Invalid settings revision or provider.');
    const provider = validateProvider(request.provider);
    return save(request.revision, previous => ({ providers: { ...previous.providers, [id]: provider } }));
  }

  function updatePreferences(request) {
    object(request, ['revision', 'preferences']);
    const preferences = validatePreferences(request.preferences);
    return save(request.revision, () => ({ preferences }));
  }

  return { read, update, updatePreferences };
}
