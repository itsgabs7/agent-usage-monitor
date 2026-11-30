import { providers, windows } from './providers.js';

const form = document.getElementById('settings-form');
const selector = document.getElementById('provider');
const save = document.getElementById('save');
const status = document.getElementById('settings-status');
const error = document.getElementById('settings-error');
const windowFields = new Map();
const queryProvider = new URLSearchParams(location.search).get('provider');
let settings;
let current;
let draft = new Map();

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
  for (const [name, fields] of windowFields) {
    const window = value?.[name];
    for (const [key, field] of Object.entries(fields)) {
      field.value = key === 'resetsAt' ? localDate(window?.[key])
        : window?.[key] ?? ({ unit: 'percent', origin: 'manual' }[key] ?? '');
    }
  }
}

function readForm() {
  const provider = {
    plan: form.elements.plan.value.trim() || null,
    cycle: form.elements.cycle.value || null,
    renewsAt: isoDate(form.elements.renewsAt.value),
  };
  for (const [name, fields] of windowFields) {
    provider[name] = {
      unit: fields.unit.value,
      origin: fields.origin.value,
      allowance: numeric(fields.allowance),
      remaining: numeric(fields.remaining),
      resetsAt: isoDate(fields.resetsAt.value),
      resetCredits: numeric(fields.resetCredits),
    };
  }
  return provider;
}

function showError(message) {
  error.textContent = message;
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
  status.textContent = draft.has(current) ? 'Unsaved changes' : '';
  error.hidden = true;
});
form.addEventListener('input', event => {
  if (event.target === selector) return;
  draft.set(current, readForm());
  status.textContent = 'Unsaved changes';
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
  status.textContent = 'Saving…';
  try {
    const response = await fetch('/api/settings/' + provider, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error(await response.text());
    settings = await response.json();
    draft.delete(provider);
    loadForm(settings.providers[provider]);
    status.textContent = 'Settings saved';
  } catch (failure) {
    status.textContent = 'Changes are unsaved';
    showError(failure.message || 'Settings could not be saved.');
  } finally {
    save.disabled = false;
    selector.disabled = false;
    controls.forEach(fieldset => { fieldset.disabled = false; });
  }
});

try {
  const response = await fetch('/api/settings');
  if (!response.ok) throw new Error(await response.text());
  settings = await response.json();
  current = Object.hasOwn(providers, queryProvider) ? queryProvider : 'codex';
  selector.value = current;
  loadForm(settings.providers[current]);
  document.getElementById('demo').hidden = settings.mode !== 'demo';
  form.hidden = false;
} catch (failure) {
  showError(failure.message || 'Settings could not be loaded.');
}
