import { origins, providers, windows } from './providers.js';
import { captureTranslations, language, setLanguage, t } from './i18n.js';
import { compareUsage, selectUsage, summarize } from './usage.js';

const el = id => document.getElementById(id);
let numbers, compact, dateTime, dayLabel;
function configureFormatters() {
  const locale = language();
  numbers = new Intl.NumberFormat(locale);
  compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  dateTime = new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
  });
  dayLabel = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
const format = number => number == null ? t('Unavailable') : numbers.format(number);
const date = iso => dateTime.format(new Date(iso));
const projectLabel = label => label?.startsWith('Project ') && language() === 'pt-BR' ? 'Projeto ' + label.slice(8) : label;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const pageSize = 8;
let page = 0;
let snapshot;
let visibleSessions = [];
let preferences = {};
let refreshSeconds = 0;
let timer;
const filters = ['agent', 'model', 'period', 'project'].map(key => el('filter-' + key));

for (const [id, name] of Object.entries(providers)) el('quota-provider').add(new Option(name, id));

function node(name, text, className) {
  const element = document.createElement(name);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function svgNode(name, attributes, text) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (text) element.textContent = text;
  return element;
}

function animateUpdate(element, distance, duration) {
  element.getAnimations().forEach(animation => animation.cancel());
  if (!reducedMotion.matches) {
    element.animate([{ opacity: .5, transform: 'translateX(' + distance + 'px)' }, { opacity: 1, transform: 'none' }],
      { duration, easing: 'cubic-bezier(.2, 0, 0, 1)' });
  }
}

function renderChart({ scannedAt, sessions }) {
  const chart = el('chart');
  const days = new Map();
  const date = new Date(scannedAt);
  date.setUTCDate(date.getUTCDate() - 13);
  for (let index = 0; index < 14; index++) {
    days.set(date.toISOString().slice(0, 10), { label: dayLabel.format(date), total: 0, known: 0, missing: 0 });
    date.setUTCDate(date.getUTCDate() + 1);
  }
  for (const session of sessions) {
    const day = days.get(session.startedAt.slice(0, 10));
    if (!day) continue;
    if (session.usage?.total != null) {
      day.total += session.usage.total;
      day.known++;
    } else {
      day.missing++;
    }
  }

  const plotted = [...days.values()];
  const anyKnown = plotted.some(day => day.known);
  el('chart-note').hidden = !anyKnown;
  const inspector = el('chart-inspector');
  inspector.hidden = !anyKnown;
  if (!anyKnown) {
    chart.replaceChildren(node('p', t('No session token totals are available for this period.'), 'empty'));
    return;
  }
  const max = Math.max(1, ...plotted.map(day => day.total));
  const step = 10 ** Math.floor(Math.log10(max));
  const ceiling = Math.ceil(max / step) * step;
  const baseline = 147;
  const height = 125;
  const daySelect = el('chart-day');
  const detail = el('chart-detail');
  const dayMarks = [];
  const chartSvg = svgNode('svg', { viewBox: '0 0 560 180', role: 'img', 'aria-labelledby': 'plot-title plot-description' });
  chartSvg.append(
    svgNode('title', { id: 'plot-title' }, t('Recorded tokens by session start date')),
    svgNode('desc', { id: 'plot-description' }, plotted.map(day => {
      const value = day.known ? t('{count} tokens', { count: format(day.total) }) : t('No token totals');
      return day.label + ': ' + value;
    }).join('. ')),
  );
  for (const fraction of [0, 0.5, 1]) {
    const y = baseline - fraction * height;
    chartSvg.append(
      svgNode('line', { x1: 54, x2: 552, y1: y, y2: y, class: 'gridline' }),
      svgNode('text', { x: 0, y: y + 4, class: 'axis-label' }, compact.format(ceiling * fraction)),
    );
  }
  function selectDay(index) {
    const day = plotted[index];
    daySelect.selectedIndex = index;
    dayMarks.forEach((mark, position) => mark.classList.toggle('selected', index === position));
    const result = day.known ? t('{count} tokens', { count: format(day.total) }) : t('No token totals');
    const coverage = day.known + day.missing;
    detail.textContent = coverage ? t('{result} · {known}/{total} sessions with totals',
      { result, known: format(day.known), total: format(coverage) }) : t('No sessions recorded');
    animateUpdate(detail, 3, 160);
  }

  plotted.forEach((day, index) => {
    const x = 60 + index * 35.4;
    const mark = svgNode('g', { class: 'day-mark' });
    const hitArea = svgNode('rect', { x: x - 6, y: 17, width: 34, height: 136, rx: 2, class: 'day-hit' });
    mark.append(hitArea);
    mark.addEventListener('click', () => selectDay(index));
    if (day.known) {
      const barHeight = Math.max(2, day.total / ceiling * height);
      const bar = svgNode('rect', { x, y: baseline - barHeight, width: 22, height: barHeight, rx: 2, class: 'bar' });
      mark.append(bar);
    } else if (day.missing) {
      mark.append(svgNode('line', { x1: x + 5, x2: x + 17, y1: baseline - 1, y2: baseline - 1, class: 'missing-bar' }));
    }
    if ([0, 4, 8, 13].includes(index)) {
      mark.append(svgNode('text', { x: x + 11, y: 173, 'text-anchor': 'middle', class: 'axis-label' }, day.label));
    }
    chartSvg.append(mark);
    dayMarks.push(mark);
  });
  const previousDay = daySelect.value;
  daySelect.replaceChildren(...plotted.map(day => node('option', day.label)));
  daySelect.onchange = () => selectDay(daySelect.selectedIndex);
  chart.replaceChildren(chartSvg);
  const previousIndex = plotted.findIndex(day => day.label === previousDay);
  selectDay(previousIndex >= 0 ? previousIndex : plotted.findLastIndex(day => day.known));
}

function renderSources(agents, alerts) {
  const states = {
    ready: 'Totals available', partial: 'Partial totals', missing: 'No log folders', empty: 'No sessions', no_usage: 'No token totals',
    read_error: 'Read issue', unsupported: 'Unsupported source', schema_incompatible: 'Unsupported SQLite schema',
    runtime_unavailable: 'SQLite runtime unavailable', path_not_regular: 'Database path is not a regular file',
  };
  const stale = new Set(alerts.filter(alert => alert.kind === 'stale').map(alert => alert.agent));
  const rows = agents.map(agent => {
    const row = node('li', '', 'source');
    const text = node('div', '');
    const label = node('p', agent.name, 'source-name');
    const command = agent.detected === null ? 'Detection disabled in demo'
      : agent.detected ? 'Command detected on PATH' : 'Command not found on PATH';
    const data = agent.integration;
    const coverage = agent.sessions
      ? t('{found}/{total} with totals', { found: format(agent.withTotals), total: format(agent.sessions) }) : null;
    const issues = agent.diagnostics?.skipped ? t('{count} read issues', { count: format(agent.diagnostics.skipped) }) : null;
    const detail = [t(command), coverage, issues].filter(Boolean).join(' · ');
    const hasData = agent.withTotals > 0;
    const prompt = node('span', agent.integrated ? '>_' : '··', 'source-mark');
    prompt.setAttribute('aria-hidden', 'true');
    text.append(label, node('p', detail, 'source-detail'));
    if (data) {
      text.append(node('p', t('Source: {source}', { source: t(data.source) }), 'source-detail'),
        node('p', data.lastDataAt ? t('Last record {at} UTC', { at: date(data.lastDataAt) }) : t('No dated record found'), 'source-detail'));
    }
    if (stale.has(agent.id)) text.append(node('p', t('Usage records may be stale.'), 'source-detail stale'));
    row.append(prompt, text, node('span', t(states[data?.state] ?? 'Detection only'), hasData ? 'source-status has-data' : 'source-status'));
    return row;
  });
  el('sources').replaceChildren(...rows);
}

function changeOptions(select, entries) {
  const previous = select.value;
  select.replaceChildren(select.options[0], ...entries.map(([value, label]) => new Option(label, value)));
  if (entries.some(([value]) => value === previous)) select.value = previous;
}

function updateFilters() {
  changeOptions(el('filter-agent'), snapshot.agents.map(agent => [agent.id, agent.name]));
  const available = snapshot.sessions.filter(session => !el('filter-agent').value || session.agent === el('filter-agent').value);
  const models = [...new Set(available.flatMap(s => (s.modelUsage ?? []).map(entry => entry.model)).filter(Boolean))].sort();
  const projects = new Map(available.filter(s => s.project).map(s => [s.project.id, projectLabel(s.project.label)]));
  changeOptions(el('filter-model'), models.map(model => [model, model]));
  changeOptions(el('filter-project'), [...projects.entries()].sort((a, b) => a[1].localeCompare(b[1])));
}

function renderUsage(preservePage = false) {
  const [agent, model, days, project] = filters.map(select => select.value);
  visibleSessions = selectUsage(snapshot.sessions, snapshot.scannedAt, { agent, model, days, project });
  const summary = summarize(visibleSessions);
  el('total').textContent = format(summary.tokens);
  el('session-count').textContent = format(summary.sessions);
  el('coverage').textContent = t('{known} of {total} sessions with totals',
    { known: format(summary.withTotals), total: format(summary.sessions) });
  el('empty-sessions').textContent = t(filters.some(select => select.value)
    ? 'No sessions match these filters.' : 'No sessions found. Record a Codex, Claude Code, or Hermes session, then refresh.');
  el('chart-note').textContent = t(model
    ? 'Bars include only usage attributed to the selected model.'
    : 'Each bar shows recorded totals for sessions that started that day.');
  page = preservePage ? Math.min(page, Math.max(0, Math.ceil(summary.sessions / pageSize) - 1)) : 0;
  renderChart({ scannedAt: snapshot.scannedAt, sessions: visibleSessions });
  renderSessions();
  renderComparison();
}

function quotaAmount(value, unit) {
  if (value == null) return t('Unavailable');
  return format(value) + (unit === 'percent' ? '%' : ' ' + t(unit));
}

function renderQuotas() {
  const id = el('quota-provider').value;
  const saved = preferences[id];
  el('edit-provider').href = '/settings?provider=' + id;
  const renewal = saved?.renewsAt ? t('Renews {at} UTC', { at: date(saved.renewsAt) }) : null;
  const priced = saved?.monthlyCost != null && saved?.currency
    ? t('{cost}/month', { cost: new Intl.NumberFormat(language(), { style: 'currency', currency: saved.currency }).format(saved.monthlyCost) }) : null;
  const cycle = saved?.cycle ? t(saved.cycle.charAt(0).toUpperCase() + saved.cycle.slice(1)) : null;
  el('selected-plan').textContent = [saved?.plan, cycle, priced, renewal].filter(Boolean).join(' · ') || t('No subscription configured');

  el('quota-windows').replaceChildren(...Object.entries(windows).map(([key, label]) => {
    const recorded = snapshot.quotas?.[id]?.[key];
    const quota = saved?.[key] ?? recorded;
    const origin = quota?.origin ?? 'unavailable';
    const section = node('section', '', 'quota-window');
    const heading = node('div', '', 'quota-heading');
    const headingText = t(origin === 'real' && key === 'session' ? '5-hour window' : label);
    heading.append(node('h3', headingText),
      node('span', t(origin === 'real' && snapshot.mode === 'demo' ? 'Synthetic snapshot' : origins[origin]), 'origin ' + origin));
    section.append(heading);
    const maximum = quota?.allowance ?? (quota?.unit === 'percent' ? 100 : null);
    if (maximum > 0 && quota.remaining != null) {
      const meter = document.createElement('meter');
      meter.max = maximum;
      meter.value = quota.remaining;
      meter.className = 'quota-meter ' + origin;
      meter.setAttribute('aria-label', t('{window} remaining quota', { window: headingText }));
      section.append(meter);
    }

    const fields = node('dl', '', 'quota-fields');
    const values = {
      Allowance: quotaAmount(quota?.allowance, quota?.unit),
      Remaining: quotaAmount(quota?.remaining, quota?.unit),
      'Next reset': quota?.resetsAt ? date(quota.resetsAt) + ' UTC' : t('Unavailable'),
      'Reset credits': format(quota?.resetCredits),
      'Reset credits expire': quota?.resetExpiresAt ? date(quota.resetExpiresAt) + ' UTC' : t('Unavailable'),
    };
    for (const [name, value] of Object.entries(values)) {
      const row = node('div', '');
      row.append(node('dt', t(name)), node('dd', value, value === t('Unavailable') ? 'missing' : ''));
      fields.append(row);
    }
    section.append(fields);
    const expired = quota?.resetsAt && quota.resetsAt <= snapshot.scannedAt;
    if (origin === 'real') {
      const observed = t('Recorded {at} UTC', { at: date(quota.observedAt) });
      section.append(node('p', observed + (expired ? ' · ' + t('Reset has passed') : ''), 'quota-note'));
    } else if (expired) {
      section.append(node('p', t('Reset has passed. Update this quota in settings.'), 'quota-note'));
    }
    return section;
  }));
}

function renderSessions(direction = 0) {
  const { agents } = snapshot;
  const sessions = visibleSessions;
  const agentNames = new Map(agents.map(agent => [agent.id, agent.name]));
  const offset = page * pageSize;
  el('empty-sessions').hidden = sessions.length > 0;
  el('scroll-hint').hidden = sessions.length === 0;
  el('session-table').hidden = sessions.length === 0;
  el('pager').hidden = sessions.length === 0;
  el('sessions').replaceChildren(...sessions.slice(offset, offset + pageSize).map(session => {
    const row = document.createElement('tr');
    const identity = document.createElement('td');
    identity.append(node('strong', agentNames.get(session.agent) ?? session.agent), node('span', session.id.slice(0, 12), 'session-id'));
    row.append(identity, node('td', date(session.startedAt)));
    for (const field of ['total', 'input', 'output']) {
      const value = session.usage?.[field];
      row.append(node('td', format(value), value == null ? 'numeric missing' : 'numeric'));
    }
    const models = session.modelUsage?.map(entry => entry.model).filter(Boolean) ?? [];
    row.append(node('td', models.join(', ') || t('Unavailable'), 'model-cell'),
      node('td', projectLabel(session.project?.label) ?? t('Unavailable'), 'project-cell'));
    return row;
  }));
  el('page-status').textContent = sessions.length
    ? t('{start}–{end} of {total}', { start: format(offset + 1), end: format(Math.min(offset + pageSize, sessions.length)), total: format(sessions.length) }) : '';
  el('previous').disabled = page === 0;
  el('next').disabled = offset + pageSize >= sessions.length;
  if (direction) animateUpdate(el('sessions'), direction * 8, 200);
}

function renderComparison() {
  const kind = el('comparison-type').value;
  const groups = compareUsage(visibleSessions, kind);
  const list = el('comparison');
  if (!groups.length) {
    list.replaceChildren(node('li', t('No comparison data for these filters.'), 'empty'));
    return;
  }
  const max = groups[0].tokens;
  list.replaceChildren(...groups.map(group => {
    const label = (kind === 'agent' ? providers[group.id] : projectLabel(group.label)) ?? t('Unattributed');
    const row = node('li', '', 'comparison-row');
    const heading = node('div', '', 'comparison-heading');
    heading.append(node('span', label), node('strong', format(group.tokens)));
    row.append(heading);
    if (max > 0 && group.tokens != null) {
      const meter = document.createElement('meter');
      meter.className = 'quota-meter';
      meter.max = max;
      meter.value = group.tokens;
      meter.setAttribute('aria-label', label + ' · ' + t('Recorded tokens'));
      row.append(meter);
    }
    row.append(node('p', t('{known} of {total} sessions with totals',
      { known: format(group.withTotals), total: format(group.sessions) }), 'source-detail'));
    return row;
  }));
}

function renderAdvice(result) {
  const list = el('advice');
  if (result.status !== 'fulfilled' || !result.value.recommendations.length) {
    list.replaceChildren(node('li', t(result.status === 'fulfilled'
      ? 'No recommendations from the available data.' : 'Recommendations could not be loaded.'), 'empty'));
    return;
  }
  const labels = {
    check_source: ['Check {agent} source', 'Check Agent sources before relying on this usage history.'],
    review_renewal: ['Review {agent} renewal', 'The renewal you entered is {at} UTC. Review whether the plan still meets your needs.'],
    credits_expiring: ['{agent} reset credits expire soon', '{credits} credits are marked to expire on {at} UTC. Verify the date with the provider if you need them.'],
    low_quota: ['{agent} quota may be low', 'The recent snapshot recorded {remaining}% remaining. Check the provider before scheduling intensive work.'],
    review_headroom: ['Review unused {agent} quota', 'A recent weekly snapshot showed {remaining}% remaining near renewal. Review your plan based on actual needs.'],
  };
  list.replaceChildren(...result.value.recommendations.filter(item => labels[item.code]).map(item => {
    const row = node('li', '', 'advice-row ' + item.priority);
    const variables = { agent: providers[item.agent], at: item.at && date(item.at),
      credits: format(item.credits), remaining: format(item.remaining) };
    row.append(node('h3', t(labels[item.code][0], variables)), node('p', t(labels[item.code][1], variables)));
    if (origins[item.basis]) row.append(node('span', t(snapshot.mode === 'demo' && item.basis === 'real'
      ? 'Synthetic snapshot' : origins[item.basis]), 'origin ' + item.basis));
    return row;
  }));
}

function render(data, preservePage, alerts) {
  el('demo').hidden = data.mode !== 'demo';
  el('overlap').hidden = !data.possibleOverlap;
  el('onboarding').hidden = data.mode === 'demo' || data.sessions.length > 0;
  updateFilters();
  renderUsage(preservePage);
  renderSources(data.agents, alerts);
  renderQuotas();
  el('dashboard').hidden = false;
}

function scheduleRefresh() {
  clearTimeout(timer);
  if (refreshSeconds > 0 && !document.hidden && !el('refresh').disabled) {
    timer = setTimeout(() => refresh(true), refreshSeconds * 1000);
  }
}

async function refresh(automatic = false) {
  if (el('refresh').disabled || (automatic && document.hidden)) return;
  clearTimeout(timer);
  el('refresh').disabled = true;
  el('refresh-label').textContent = t('Reading logs…');
  el('error').hidden = true;
  el('scan-status').textContent = t('Reading data…');
  try {
    const read = async path => {
      const response = await fetch(path, { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not read local data');
      return response.json();
    };
    const [data, settings, advice, alerts] = await Promise.allSettled(
      [read('/api/dashboard'), read('/api/settings'), read('/api/recommendation'), read('/api/alerts')]);
    if (data.status !== 'fulfilled') throw data.reason;
    snapshot = data.value;
    preferences = settings.status === 'fulfilled' ? settings.value.providers : {};
    if (settings.status === 'fulfilled') {
      setLanguage(settings.value.preferences?.language);
      configureFormatters();
      refreshSeconds = settings.value.preferences?.refreshSeconds ?? 0;
    }
    el('quota-error').hidden = settings.status === 'fulfilled';
    render(snapshot, automatic, alerts.status === 'fulfilled' ? alerts.value.alerts : []);
    renderAdvice(advice);
    el('scan-status').textContent = t(snapshot.mode === 'demo' ? 'Demo generated {at} UTC' : 'Last scanned {at} UTC',
      { at: date(snapshot.scannedAt) });
  } catch {
    el('scan-status').textContent = t('Refresh failed');
    el('error').textContent = t('Unable to load usage data. Check that the local server is running and try again.')
      + (snapshot ? t(' The dashboard may still show previously loaded data.') : '');
    el('error').hidden = false;
  } finally {
    el('refresh').disabled = false;
    el('refresh-label').textContent = t('Refresh data');
    scheduleRefresh();
  }
}

el('refresh').addEventListener('click', () => refresh());
document.addEventListener('visibilitychange', scheduleRefresh);
el('comparison-type').addEventListener('change', renderComparison);
for (const filter of filters) {
  filter.addEventListener('change', () => {
    if (filter.id === 'filter-agent') updateFilters();
    renderUsage();
  });
}
el('clear-filters').addEventListener('click', () => {
  filters.forEach(filter => { filter.value = ''; });
  updateFilters();
  renderUsage();
});
el('quota-provider').addEventListener('change', renderQuotas);
el('previous').addEventListener('click', () => {
  page--;
  renderSessions(-1);
  if (el('previous').disabled) el('next').focus({ preventScroll: true });
});
el('next').addEventListener('click', () => {
  page++;
  renderSessions(1);
  if (el('next').disabled) el('previous').focus({ preventScroll: true });
});
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches) {
    for (const id of ['chart-detail', 'sessions']) {
      el(id).getAnimations().forEach(animation => animation.cancel());
    }
  }
});
captureTranslations();
configureFormatters();
refresh();
