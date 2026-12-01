import { providers, windows } from './providers.js';
import { captureTranslations, setLanguage, t } from './i18n.js';

const form = document.getElementById('settings-form');
const selector = document.getElementById('provider');
const save = document.getElementById('save');
const status = document.getElementById('settings-status');
const error = document.getElementById('settings-error');
const windowFields = new Map();
const preferencesForm = document.getElementById('preferences-form');
const preferencesStatus = document.getElementById('preferences-status');
const thresholds = { lowPercent: 15, quotaLeadMinutes: 60, creditLeadDays: 7, staleHours: 24 };
const queryProvider = new URLSearchParams(location.search).get('provider');
let settings;
let current;
const draft = new Map();
let preferencesDirty = false;

function warnUnsaved(event) {
  event.preventDefault();
  event.returnValue = true;
}

function updateNavigationGuard() {
  if (preferencesDirty || draft.size) window.addEventListener('beforeunload', warnUnsaved);
  else window.removeEventListener('beforeunload', warnUnsaved);
}

function localDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function isoDate(value) {
  return value ? new Date(value).toISOString() : null;
}

function numeric(field) {
  return field.value === '' ? null : field.valueAsNumber;
}

function loadForm(value) {
  form.elements.plan.value = value?.plan ?? '';
  form.elements.cycle.value = value?.cycle ?? '';
  form.elements.renewsAt.value = localDate(value?.renewsAt);
  form.elements.monthlyCost.value = value?.monthlyCost ?? '';
  form.elements.currency.value = value?.currency ?? '';
  for (const [name, fields] of windowFields) {
    const window = value?.[name];
    for (const [key, field] of Object.entries(fields)) {
      field.value = ['resetsAt', 'resetExpiresAt'].includes(key) ? localDate(window?.[key])
        : window?.[key] ?? ({ unit: 'percent', origin: 'manual' }[key] ?? '');
    }
  }
}

function readForm() {
  const provider = {
    plan: form.elements.plan.value.trim() || null,
    cycle: form.elements.cycle.value || null,
    renewsAt: isoDate(form.elements.renewsAt.value),
    monthlyCost: numeric(form.elements.monthlyCost),
    currency: form.elements.currency.value.trim().toUpperCase() || null,
  };
  for (const [name, fields] of windowFields) {
    provider[name] = {
      unit: fields.unit.value,
      origin: fields.origin.value,
      allowance: numeric(fields.allowance),
      remaining: numeric(fields.remaining),
      resetsAt: isoDate(fields.resetsAt.value),
      resetCredits: numeric(fields.resetCredits),
      resetExpiresAt: isoDate(fields.resetExpiresAt.value),
    };
  }
  return provider;
}

function showError(message) {
  error.textContent = t(message);
  error.hidden = false;
}

for (const [id, name] of Object.entries(providers)) selector.add(new Option(name, id));

for (const [id, name] of Object.entries(windows)) {
  const fieldset = document.getElementById('window-template').content.firstElementChild.cloneNode(true);
  fieldset.querySelector('legend').textContent = name;
  windowFields.set(id, Object.fromEntries([...fieldset.querySelectorAll('[data-field]')].map(field => [field.dataset.field, field])));
  document.getElementById('window-fields').append(fieldset);
}

selector.addEventListener('change', () => {
  current = selector.value;
  loadForm(draft.get(current) ?? settings.providers[current]);
  status.textContent = draft.has(current) ? t('Unsaved changes') : '';
  error.hidden = true;
});
form.addEventListener('input', event => {
  if (event.target === selector) return;
  draft.set(current, readForm());
  status.textContent = t('Unsaved changes');
  updateNavigationGuard();
});

preferencesForm.addEventListener('input', () => {
  preferencesDirty = true;
  preferencesStatus.textContent = t('Unsaved changes');
  updateNavigationGuard();
});

async function saveDocument(path, payload) {
  const response = await fetch(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

preferencesForm.addEventListener('submit', async event => {
  event.preventDefault();
  const controls = [...preferencesForm.querySelectorAll('fieldset')];
  const preferences = { language: preferencesForm.elements.language.value,
    refreshSeconds: Number(preferencesForm.elements.refreshSeconds.value),
    alerts: { nativeEnabled: preferencesForm.elements.nativeEnabled.checked,
      ...Object.fromEntries(Object.keys(thresholds).map(key => [key, Number(preferencesForm.elements[key].value)])) } };
  controls.forEach(fieldset => { fieldset.disabled = true; });
  error.hidden = true;
  preferencesStatus.textContent = t('Saving…');
  try {
    settings = await saveDocument('/api/settings/preferences', { revision: settings.revision, preferences });
    preferencesDirty = false;
    updateNavigationGuard();
    setLanguage(settings.preferences.language);
    status.textContent = draft.has(current) ? t('Unsaved changes') : '';
    preferencesStatus.textContent = t('Preferences saved');
  } catch (failure) {
    preferencesStatus.textContent = t('Changes are unsaved');
    showError(failure.message || 'Settings could not be saved.');
  } finally {
    controls.forEach(fieldset => { fieldset.disabled = false; });
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const provider = current;
  const payload = { revision: settings.revision, provider: readForm() };
  save.disabled = true;
  selector.disabled = true;
  const controls = [...form.querySelectorAll('fieldset')];
  controls.forEach(fieldset => { fieldset.disabled = true; });
  error.hidden = true;
  status.textContent = t('Saving…');
  try {
    settings = await saveDocument('/api/settings/' + provider, payload);
    draft.delete(provider);
    updateNavigationGuard();
    loadForm(settings.providers[provider]);
    status.textContent = t('Settings saved');
  } catch (failure) {
    status.textContent = t('Changes are unsaved');
    showError(failure.message || 'Settings could not be saved.');
  } finally {
    save.disabled = false;
    selector.disabled = false;
    controls.forEach(fieldset => { fieldset.disabled = false; });
  }
});

captureTranslations();
try {
  const response = await fetch('/api/settings');
  if (!response.ok) throw new Error(await response.text());
  settings = await response.json();
  const preferences = settings.preferences;
  preferencesForm.elements.language.value = preferences?.language ?? 'en';
  preferencesForm.elements.refreshSeconds.value = preferences?.refreshSeconds ?? 0;
  preferencesForm.elements.nativeEnabled.checked = preferences?.alerts?.nativeEnabled ?? false;
  for (const [key, value] of Object.entries(thresholds)) {
    preferencesForm.elements[key].value = preferences?.alerts?.[key] ?? value;
  }
  setLanguage(preferences?.language);
  current = Object.hasOwn(providers, queryProvider) ? queryProvider : 'codex';
  selector.value = current;
  loadForm(settings.providers[current]);
  document.getElementById('demo').hidden = settings.mode !== 'demo';
  form.hidden = false;
  preferencesForm.hidden = false;
} catch (failure) {
  showError(failure.message || 'Settings could not be loaded.');
}
